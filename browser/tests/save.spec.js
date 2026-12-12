import { expect, test } from "@playwright/test";

async function upload(page) {
  const selecting = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Browse files/ }).click();
  await (await selecting).setFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Save these notes."),
  });
}

test("retries a blocked save picker from a direct click without downloading", async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    window.showSaveFilePicker = async ({ suggestedName }) => {
      document.body.dataset.suggestedName = suggestedName;
      document.body.dataset.pickerAttempts = ++attempts;
      if (attempts === 1) throw new DOMException("Activation required", "SecurityError");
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
    HTMLAnchorElement.prototype.click = () => {
      document.body.dataset.downloaded = "true";
    };
  });
  await page.goto("./");
  await upload(page);
  const save = page.getByRole("button", { name: "Choose where to save" });
  await expect(save).toBeVisible();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-picker-attempts", "1");
  await expect(body).not.toHaveAttribute("data-downloaded");
  await save.click();
  await expect(body).toHaveAttribute("data-picker-attempts", "2");
  await expect(body).toHaveAttribute("data-suggested-name", "notes.md");
  await expect(body).toHaveAttribute("data-saved-markdown", "Save these notes.");
  await expect(page.locator("#output-name")).toHaveText("chosen.md");
  await expect(page.locator("#status")).toHaveText("Markdown saved.");
  await expect(body).not.toHaveAttribute("data-downloaded");
});

test("offers the system share sheet when a file picker is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    window.showSaveFilePicker = undefined;
    Object.defineProperties(navigator, {
      canShare: { value: ({ files }) => files[0].name === "notes.md" },
      share: {
        value: async ({ files }) => {
          document.body.dataset.sharedMarkdown = await files[0].text();
        },
      },
    });
    HTMLAnchorElement.prototype.click = () => {
      document.body.dataset.downloaded = "true";
    };
  });
  await page.goto("./");
  await upload(page);
  const body = page.locator("body");
  await expect(body).not.toHaveAttribute("data-shared-markdown");
  await page.getByRole("button", { name: "Choose where to save" }).click();
  await expect(body).toHaveAttribute("data-shared-markdown", "Save these notes.");
  await expect(body).not.toHaveAttribute("data-downloaded");
});
