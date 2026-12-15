import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

async function dropFile(page, name = "notes.txt") {
  await page.locator("#browse-files").evaluate((element, filename) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["Save these notes."], filename, { type: "text/plain" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }, name);
}

for (const [input, output, mime] of [
  ["notes.txt", "notes.md", "text/markdown"],
  ["notes.md", "notes.pdf", "application/pdf"],
  ["notes.markdown", "notes.pdf", "application/pdf"],
]) {
  test(`dropping ${input} immediately asks for ${output} before reading the file`, async ({ page }) => {
    const downloads = [];
    page.on("download", download => downloads.push(download));
    await page.addInitScript(() => {
      // Returning users may have enabled the old automatic download preference.
      localStorage.setItem("browserSave", "true");
      window.requests = [];
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        window.readStarted = true;
        return read.call(this);
      };
      window.showSaveFilePicker = options => {
        window.requests.push(options);
        return new Promise(resolve => {
          window.confirmLocation = () => resolve({
            name: "chosen-" + options.suggestedName,
            async createWritable() {
              return {
                async write(blob) { window.savedBlob = blob; },
                async close() { window.closedWriter = true; },
              };
            },
          });
        });
      };
    });
    await page.goto("./");
    await dropFile(page, input);
    expect(await page.evaluate(() => window.requests)).toMatchObject([{
      suggestedName: output,
      types: [{ accept: { [mime]: [output.slice(output.lastIndexOf("."))] } }],
    }]);
    expect(await page.evaluate(() => Boolean(window.readStarted || window.savedBlob))).toBe(false);
    await expect(page.locator("dialog, #browser-save")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /save|download/i })).toHaveCount(0);
    await page.evaluate(() => window.confirmLocation());
    await expect(page.locator("#status")).toHaveText(/saved\.$/);
    await expect(page.locator("#output-name")).toHaveText("chosen-" + output);
    expect(await page.evaluate(() => window.closedWriter)).toBe(true);
    expect(await page.evaluate(() => window.savedBlob.type.split(";")[0])).toBe(mime);
    const prefix = await page.evaluate(() => window.savedBlob.slice(0, 5).text());
    expect(prefix).toBe(output.endsWith(".pdf") ? "%PDF-" : "Save ");
    expect(downloads).toHaveLength(0);
  });
}

for (const error of ["SecurityError", "NotAllowedError", "AbortError", null, "WriteError"]) {
  test(`drop handles Save As without a popup or download when Save As is ${error || "unavailable"}`, async ({ page }) => {
    const downloads = [];
    page.on("download", download => downloads.push(download));
    await page.addInitScript(error => {
      if (error === "WriteError") {
        window.showSaveFilePicker = async () => ({
          async createWritable() { throw new DOMException("Read-only", "NotAllowedError"); },
        });
        return;
      }
      window.showSaveFilePicker = error
        ? async () => { throw new DOMException("Save failed", error); }
        : undefined;
    }, error);
    await page.goto("./");
    await dropFile(page, "notes.md");
    await expect(page.locator("dialog, #browser-save")).toHaveCount(0);
    if (error === "AbortError") {
      await expect(page.locator("#status")).toContainText("Save canceled");
      await expect(page.locator("#result")).toBeHidden();
    } else {
      const link = page.getByRole("link", { name: "notes.pdf" });
      await expect(link).toHaveAttribute("download", "notes.pdf");
      await expect(page.locator("#status")).toContainText("Save Link As");
      expect(await link.evaluate(async a => (await (await fetch(a.href)).blob()).slice(0, 5).text())).toBe("%PDF-");
      if (error) await link.click();
      await expect(link).toBeVisible();
    }
    await expect(page.locator("#browse-files")).toBeEnabled();
    expect(downloads).toHaveLength(0);
  });
}

test("a fresh click can save the converted Markdown after a blocked drop and a canceled retry", async ({ page }) => {
  const downloads = [];
  page.on("download", download => downloads.push(download));
  await page.addInitScript(() => {
    let attempts = 0;
    window.showSaveFilePicker = async options => {
      if (++attempts === 1) throw new DOMException("Blocked", "SecurityError");
      if (attempts === 2) throw new DOMException("Canceled", "AbortError");
      window.activeRetry = navigator.userActivation.isActive;
      return {
        name: options.suggestedName,
        async createWritable() {
          return {
            async write(blob) { window.written = await blob.text(); },
            async close() {},
          };
        },
      };
    };
  });
  await page.goto("./");
  await dropFile(page);
  const link = page.getByRole("link", { name: "notes.md" });
  await expect(link).toHaveAttribute("download", "notes.md");
  const url = await link.getAttribute("href");
  await link.click();
  await expect(page.locator("#status")).toContainText("Save canceled");
  await expect(link).toHaveAttribute("href", url);
  await link.click();
  await expect(page.locator("#status")).toHaveText("Markdown saved.");
  expect(await page.evaluate(() => window.activeRetry)).toBe(true);
  expect(await page.evaluate(() => window.written.trim())).toBe("Save these notes.");
  await expect(link).toHaveCount(0);
  expect(downloads).toHaveLength(0);
});

test("invalid picker filters retry immediately with just the filename", async ({ page }) => {
  await page.addInitScript(() => {
    window.requests = [];
    window.showSaveFilePicker = async options => {
      window.requests.push(options);
      if (options.types) throw new TypeError("Invalid filter");
      throw new DOMException("Canceled", "AbortError");
    };
  });
  await page.goto("./");
  await dropFile(page);
  await expect(page.locator("#status")).toContainText("Save canceled");
  expect(await page.evaluate(() => window.requests[1])).toEqual({ suggestedName: "notes.md" });
});

test("canceling a Markdown save after browsing stops the download", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLAnchorElement.prototype.click = () => { document.body.dataset.downloaded = "true"; };
    window.showSaveFilePicker = async () => { throw new DOMException("Canceled", "AbortError"); };
  });
  await page.goto("./");
  const selecting = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Browse files/ }).click();
  await (await selecting).setFiles({
    name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Save these notes."),
  });
  await expect(page.locator("#status")).toContainText("Save canceled");
  await expect(page.locator("body")).not.toHaveAttribute("data-downloaded");
  await expect(page.locator("#browse-files")).toBeEnabled();
});

test("a trusted desktop drop invokes the native picker during the user gesture", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Trusted drag events require Chromium's debugging protocol.");
  const page = await browser.newPage({ isMobile: false, hasTouch: false });
  try {
    await page.addInitScript(() => {
      document.addEventListener("drop", event => { window.trustedDrop = event.isTrusted; }, true);
      window.showSaveFilePicker = async options => {
        window.saveRequest = {
          name: options.suggestedName,
          active: navigator.userActivation.isActive,
          trusted: window.trustedDrop,
        };
        throw new DOMException("Canceled", "AbortError");
      };
    });
    await page.goto("./");
    const box = await page.locator("#browse-files").boundingBox();
    const session = await page.context().newCDPSession(page);
    const file = fileURLToPath(new URL("../../tests/fixtures/sample.md", import.meta.url));
    for (const type of ["dragEnter", "dragOver", "drop"]) {
      await session.send("Input.dispatchDragEvent", {
        type, x: box.x + 10, y: box.y + 10,
        data: { items: [], files: [file], dragOperationsMask: 1 },
      });
    }
    await expect(page.locator("#status")).toContainText("Save canceled");
    expect(await page.evaluate(() => window.saveRequest)).toEqual({
      name: "sample.pdf", active: true, trusted: true,
    });
    await expect(page.locator("dialog")).toHaveCount(0);
  } finally {
    await page.close();
  }
});

for (const [input, output] of [["notes.md", "notes.pdf"], ["notes.txt", "notes.md"]]) {
  test(`browser settings link triggers one automatic download of ${output} on drop`, async ({ page }) => {
    const downloads = [];
    page.on("download", download => downloads.push(download));
    await page.addInitScript(() => {
      window.showSaveFilePicker = () => { window.pickerCalled = true; };
    });
    await page.goto("./?save=browser");
    await expect(page.locator("#save-help")).toContainText("Ask where to save");
    const pending = page.waitForEvent("download");
    await dropFile(page, input);
    const download = await pending;
    expect(download.suggestedFilename()).toBe(output);
    expect(await download.failure()).toBeNull();
    expect(await page.evaluate(() => window.pickerCalled)).toBeUndefined();
    await expect(page.locator("dialog, #browser-save")).toHaveCount(0);
    await expect(page.locator("#output-name a")).toHaveAttribute("download", output);
    expect(downloads).toHaveLength(1);
  });
}
