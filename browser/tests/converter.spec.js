import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixture = (path) => fileURLToPath(new URL(path, import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.goto("./");
});

async function convertAndDownload(page, path, name) {
  const network = [];
  page.on("request", request => network.push([request.method(), request.url()]));
  const selecting = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Browse files/ }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  const downloading = page.waitForEvent("download");
  await (await selecting).setFiles(path);
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(name);
  expect(network.length).toBeGreaterThan(0);
  for (const [method, url] of network) {
    expect(method).toBe("GET");
    expect(url.startsWith(new URL("./", page.url()).href)).toBe(true);
  }
  return readFile(await download.path(), "utf8");
}

for (const extension of ["jpg", "jpeg", "png"]) {
  test(`reads English text from a ${extension.toUpperCase()} photo locally`, async ({ page }) => {
    const markdown = await convertAndDownload(
      page, fixture(`../../tests/fixtures/sample.${extension}`), "sample.md"
    );
    expect(markdown).toContain("## Text from photo");
    expect(markdown).toContain("Coffee Shop");
    expect(markdown).toContain("Total: $9.00");
  });
}

test("preserves page order across selectable text and scanned PDF pages", async ({ page }) => {
  const markdown = await convertAndDownload(page, fixture("./fixtures/mixed.pdf"), "mixed.md");
  expect(markdown).toContain("## Page 1\n\nSelectable cover page");
  expect(markdown).toContain("## Scanned page 2");
  expect(markdown).toContain("Coffee Shop");
  expect(markdown.indexOf("## Page 1")).toBeLessThan(markdown.indexOf("## Scanned page 2"));
});

test("extracts selectable PDF text without loading the OCR worker", async ({ page }) => {
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  const markdown = await convertAndDownload(page, fixture("../../tests/fixtures/sample.pdf"), "sample.md");
  expect(markdown).toContain("Large language models");
  expect(requests.some(url => url.includes("/engines/ocr/"))).toBe(false);
});
