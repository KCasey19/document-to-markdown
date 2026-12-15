import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

async function dropFile(page, name = "notes.txt") {
  await page.locator("#browse-files").evaluate((element, filename) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["Save these notes."], filename, { type: "text/plain" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }, name);
}

test("dropping a file opens the save picker without a separate button", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLAnchorElement.prototype.click = () => { document.body.dataset.downloaded = "true"; };
    window.showSaveFilePicker = async ({ suggestedName }) => {
      document.body.dataset.suggestedName = suggestedName;
      return {
        name: "chosen.md",
        async createWritable() {
          return {
            async write(file) { document.body.dataset.savedMarkdown = await file.text(); },
            async close() {},
          };
        },
      };
    };
  });
  await page.goto("./");
  await dropFile(page);
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-suggested-name", "notes.md");
  await expect(body).toHaveAttribute("data-saved-markdown", "Save these notes.");
  await expect(page.locator("#output-name")).toHaveText("chosen.md");
  await expect(page.locator("#status")).toHaveText("Markdown saved.");
  await expect(page.getByRole("button", { name: /save|download/i })).toHaveCount(0);
  await expect(body).not.toHaveAttribute("data-downloaded");
});

for (const [source, output, mime] of [
  ["notes.txt", "notes.md", "text/markdown"],
  ["notes.md", "notes.pdf", "application/pdf"],
]) {
  test(`dropping ${source} waits for a destination when the first picker is blocked`, async ({ page }) => {
    const downloads = [];
    page.on("download", download => downloads.push(download));
    await page.addInitScript(() => {
      window.requests = [];
      window.showSaveFilePicker = async options => {
        window.requests.push(options);
        if (window.requests.length === 1) throw new DOMException("Click required", "SecurityError");
        return new Promise(resolve => {
          window.confirmLocation = () => resolve({
            name: "chosen-" + options.suggestedName,
            async createWritable() {
              return {
                async write(blob) { window.savedBlob = blob; },
                async close() {},
              };
            },
          });
        });
      };
    });
    await page.goto("./");
    await dropFile(page, source);
    const prompt = page.getByRole("dialog", { name: /Where would you like to save/ });
    await expect(prompt).toBeVisible();
    expect(await page.evaluate(() => window.requests)).toHaveLength(1);
    await prompt.getByRole("link", { name: output }).click();
    expect(await page.evaluate(() => window.requests)).toEqual([
      expect.objectContaining({ suggestedName: output }),
      expect.objectContaining({ suggestedName: output }),
    ]);
    expect(await page.evaluate(() => Boolean(window.savedBlob))).toBe(false);
    await page.evaluate(() => window.confirmLocation());
    await expect(prompt).toHaveCount(0);
    await expect(page.locator("#status")).toHaveText(/saved\.$/);
    await expect(page.locator("#output-name")).toHaveText("chosen-" + output);
    expect(await page.evaluate(() => window.savedBlob.type.split(";")[0])).toBe(mime);
    const prefix = await page.evaluate(() => window.savedBlob.slice(0, 5).text());
    expect(prefix).toBe(output.endsWith(".pdf") ? "%PDF-" : "Save ");
    expect(downloads).toHaveLength(0);
  });

  test(`dropping ${source} asks where to save even without a native picker`, async ({ page }) => {
    const downloads = [];
    page.on("download", download => downloads.push(download));
    await page.addInitScript(() => {
      window.showSaveFilePicker = undefined;
      Object.defineProperty(navigator, "canShare", { value: () => false });
    });
    await page.goto("./");
    await dropFile(page, source);
    const prompt = page.getByRole("dialog");
    await expect(prompt).toContainText("Save link as");
    const link = prompt.getByRole("link", { name: output });
    await expect(link).toHaveAttribute("download", output);
    await link.click();
    await prompt.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#browse-files")).toBeEnabled();
    expect(downloads).toHaveLength(0);
  });
}

test("a phone can open Save to Files from the prompt after choosing the filename", async ({ page }) => {
  await page.addInitScript(() => {
    window.showSaveFilePicker = undefined;
    Object.defineProperties(navigator, {
      canShare: { value: () => true },
      share: { value: async ({ files }) => { window.sharedFile = files[0]; } },
    });
  });
  await page.goto("./");
  await dropFile(page);
  const prompt = page.getByRole("dialog");
  await expect(prompt).toContainText("Save to Files");
  expect(await page.evaluate(() => Boolean(window.sharedFile))).toBe(false);
  await prompt.getByRole("link", { name: "notes.md" }).click();
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(() => window.sharedFile.text())).toBe("Save these notes.");
});

test("dropping Markdown requests a PDF destination and respects cancellation", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLAnchorElement.prototype.click = () => { document.body.dataset.downloaded = "true"; };
    window.showSaveFilePicker = async options => {
      window.pickerOptions = options;
      throw new DOMException("Canceled", "AbortError");
    };
  });
  await page.goto("./");
  await dropFile(page, "notes.md");
  await expect(page.locator("#status")).toContainText("Save canceled");
  expect(await page.evaluate(() => window.pickerOptions)).toMatchObject({
    suggestedName: "notes.pdf",
    types: [{ accept: { "application/pdf": [".pdf"] } }],
  });
  await expect(page.locator("#result")).toBeHidden();
  await expect(page.locator("body")).not.toHaveAttribute("data-downloaded");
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

for (const [input, output] of [["notes.md", "notes.pdf"], ["notes.txt", "notes.md"]]) {
  test(`browser-managed saving sends ${output} directly to the browser on drop`, async ({ page }) => {
    await page.addInitScript(() => {
      window.showSaveFilePicker = () => { window.pickerCalled = true; };
    });
    await page.goto("./");
    const setting = page.getByRole("checkbox", { name: "Use my browser’s download settings" });
    await expect(setting).not.toBeChecked();
    await setting.check();
    await page.reload();
    await expect(setting).toBeChecked();
    const downloading = page.waitForEvent("download", { timeout: 30_000 });
    await dropFile(page, input);
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(output);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 5).toString()).toBe(output.endsWith(".pdf") ? "%PDF-" : "Save ");
    await expect(page.locator("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => window.pickerCalled)).toBeUndefined();
    await setting.uncheck();
    await page.reload();
    await expect(setting).not.toBeChecked();
  });
}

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
