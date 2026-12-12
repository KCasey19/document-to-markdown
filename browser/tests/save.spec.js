import { expect, test } from "@playwright/test";

async function dropFile(page) {
  await page.locator("#browse-files").evaluate(element => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["Save these notes."], "notes.txt", { type: "text/plain" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  });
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

test("dropping a file uses the browser download when the picker is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    window.showSaveFilePicker = async () => { throw new DOMException("Activation required", "SecurityError"); };
  });
  await page.goto("./");
  const downloading = page.waitForEvent("download");
  await dropFile(page);
  expect((await downloading).suggestedFilename()).toBe("notes.md");
  await expect(page.getByRole("button", { name: /save|download/i })).toHaveCount(0);
});
