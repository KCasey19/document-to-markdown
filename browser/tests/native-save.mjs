// Run in an isolated Linux desktop with xvfb-run. Leave the browser's native
// picker in control and inspect the desktop as well as its requested filename.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const server = await preview({
  base: "/document-to-markdown/",
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
// Chrome on Linux uses a privacy warning as the GTK Save As window title.
const saveWindow = /"(?:Save[^"]*|Warning: this site can see edits you make)"/i;
const windows = () => execFileSync("xwininfo", ["-root", "-tree"], { encoding: "utf8" });

async function dropAndCheckWindow(page, name) {
  expect(windows()).not.toMatch(saveWindow);
  const session = await page.context().newCDPSession(page);
  const file = fileURLToPath(new URL("../../tests/fixtures/" + name, import.meta.url));
  const box = await page.locator("#browse-files").boundingBox();
  for (const type of ["dragEnter", "dragOver", "drop"]) {
    await session.send("Input.dispatchDragEvent", {
      type, x: box.x + 10, y: box.y + 10,
      data: { items: [], files: [file], dragOperationsMask: 1 },
    });
  }
  await expect.poll(windows, { timeout: 10000 }).toMatch(saveWindow);
}

let browser;
const profile = await mkdtemp(join(tmpdir(), "save-test-"));
try {
  for (const [name, output] of [["sample.md", "sample.pdf"], ["sample.txt", "sample.md"]]) {
    browser = await chromium.launch({ headless: false });
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:4173/document-to-markdown/");
    await page.evaluate(() => {
      const openPicker = window.showSaveFilePicker.bind(window);
      window.showSaveFilePicker = options => {
        window.requestedFilename = options.suggestedName;
        return openPicker(options);
      };
    });
    await dropAndCheckWindow(page, name);
    expect(await page.evaluate(() => window.requestedFilename)).toBe(output);
    await expect(page.locator("dialog")).toHaveCount(0);
    console.log("Native Save As opened for", name, "with suggested filename", output);
    await browser.close();
    await expect.poll(windows).not.toMatch(saveWindow);
  }

  // Leave download handling to Chromium so we test the actual OS dialog.
  await mkdir(join(profile, "Default"));
  await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
    download: { prompt_for_download: true, default_directory: profile },
  }));
  browser = await chromium.launchPersistentContext(profile, {
    headless: false,
  });
  const page = await browser.newPage();
  // The Playwright client configures allowAndName even in persistent contexts.
  // Reset the default context to Chrome's own handling before dropping a file.
  const session = await browser.newCDPSession(page);
  await session.send("Browser.setDownloadBehavior", { behavior: "default" });
  await page.goto("chrome://settings/downloads");
  const prompt = await page.evaluate(() => new Promise(resolve => {
    chrome.settingsPrivate.getPref("download.prompt_for_download", pref => resolve(pref.value));
  }));
  expect(prompt).toBe(true);
  await page.goto("http://127.0.0.1:4173/document-to-markdown/?save=browser");
  await dropAndCheckWindow(page, "sample.md");
  await expect(page.locator("#output-name a")).toHaveAttribute("download", "sample.pdf");
  console.log("Chrome download preference opened the native save window for sample.pdf");
} finally {
  await browser?.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
