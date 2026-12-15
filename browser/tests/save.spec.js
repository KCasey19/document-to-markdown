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

for (const [scenario, error, message] of [
  ["blocked", "SecurityError", /Could not open the save dialog/],
  ["unavailable", null, /Could not open the save dialog/],
  ["canceled", "AbortError", /Save canceled/],
]) {
  test(`dropping a file skips download when the save dialog is ${scenario}`, async ({ page }) => {
    await page.addInitScript(error => {
      HTMLAnchorElement.prototype.click = () => { document.body.dataset.downloaded = "true"; };
      window.showSaveFilePicker = error
        ? async () => { throw new DOMException("Save dialog failed", error); }
        : undefined;
    }, error);
    await page.goto("./");
    await dropFile(page);
    await expect(page.locator("#status")).toHaveText(message);
    await expect(page.locator("#result")).toBeHidden();
    await expect(page.getByRole("button", { name: /save|download/i })).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveAttribute("data-downloaded");
  });
}

test("dropping Markdown requests a PDF destination and respects cancellation", async ({ page }) => {
  await page.addInitScript(() => {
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
});
