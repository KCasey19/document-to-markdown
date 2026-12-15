import { readFile } from "node:fs/promises";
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

for (const [scenario, error] of [["blocked", "SecurityError"], ["unavailable", null]]) {
  for (const [source, output] of [["notes.txt", "notes.md"], ["notes.md", "notes.pdf"]]) {
    test(`dropping ${source} downloads ${output} when the picker is ${scenario}`, async ({ page }) => {
      await page.addInitScript(error => {
        window.showSaveFilePicker = error
          ? async () => { throw new DOMException("Activation required", error); }
          : undefined;
      }, error);
      await page.goto("./");
      const downloading = page.waitForEvent("download", { timeout: 30_000 });
      await dropFile(page, source);
      const download = await downloading;
      expect(download.suggestedFilename()).toBe(output);
      const bytes = await readFile(await download.path());
      if (output.endsWith(".pdf")) {
        expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      } else {
        expect(bytes.toString()).toBe("Save these notes.");
      }
      await expect(page.locator("#output-name")).toHaveText(output);
      await expect(page.getByRole("button", { name: /save|download/i })).toHaveCount(0);
    });
  }
}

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
