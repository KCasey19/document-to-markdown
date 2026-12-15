// Run in an isolated Linux desktop with xvfb-run. Leave the browser's native
// showSaveFilePicker intact, and inspect the desktop rather than the page DOM.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const server = await preview({
  base: "/document-to-markdown/",
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
let browser;
try {
  for (const name of ["sample.md", "sample.txt"]) {
    browser = await chromium.launch({ headless: false });
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:4173/document-to-markdown/");
    const session = await page.context().newCDPSession(page);
    const file = fileURLToPath(new URL("../../tests/fixtures/" + name, import.meta.url));
    const box = await page.locator("#browse-files").boundingBox();
    for (const type of ["dragEnter", "dragOver", "drop"]) {
      await session.send("Input.dispatchDragEvent", {
        type, x: box.x + 10, y: box.y + 10,
        data: { items: [], files: [file], dragOperationsMask: 1 },
      });
    }
    await expect.poll(() => execFileSync("xwininfo", ["-root", "-tree"], { encoding: "utf8" }),
      { timeout: 10000 }).toMatch(/"Save[^"]*"/i);
    await expect(page.locator("dialog")).toHaveCount(0);
    console.log("Native Save window opened for", name);
    await browser.close();
    await expect.poll(() => execFileSync("xwininfo", ["-root", "-tree"], { encoding: "utf8" }))
      .not.toMatch(/"Save[^"]*"/i);
  }
} finally {
  await browser?.close();
  await server.close();
}
