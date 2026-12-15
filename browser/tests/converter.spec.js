import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixture = (path) => fileURLToPath(new URL(path, import.meta.url));
const expectedMarkdown = JSON.parse(await readFile(fixture("../../tests/fixtures/expected-markdown.json"), "utf8"));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName, types }) => ({
      name: suggestedName,
      async createWritable() {
        let output;
        return {
          async write(blob) { output = blob; },
          async close() {
            window.savedFile = output;
            window.pickerTypes = types;
          },
        };
      },
    });
  });
  await page.goto("./");
});

async function convertAndSave(page, path, name) {
  const pdf = name.endsWith(".pdf");
  const network = [];
  page.on("request", request => network.push([request.method(), request.url()]));
  const failures = [];
  page.on("console", message => {
    if (message.type() === "error") failures.push(message.text());
  });
  const selecting = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Browse files/ }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await (await selecting).setFiles(path);
  await Promise.race([
    page.getByText(pdf ? "PDF saved." : "Markdown saved.", { exact: true }).waitFor({ timeout: 30_000 }),
    page.locator("#status.error").waitFor({ timeout: 30_000 }).then(async () => {
      throw new Error([await page.locator("#status").textContent(), ...failures].join("\n"));
    }),
  ]);
  await expect(page.locator("#output-name")).toHaveText(name);
  for (const [method, url] of network) {
    expect(method).toBe("GET");
    expect(url.startsWith(new URL("./", page.url()).href)).toBe(true);
  }
  if (pdf) {
    expect(await page.evaluate(() => window.pickerTypes[0].accept)).toEqual({ "application/pdf": [".pdf"] });
    expect(await page.evaluate(() => window.savedFile.type)).toBe("application/pdf");
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.savedFile.arrayBuffer())));
    return { data: Uint8Array.from(bytes), network };
  }
  return { markdown: await page.evaluate(() => window.savedFile.text()), network };
}

for (const [extension, snippets] of Object.entries(expectedMarkdown)) {
  if (extension === ".md" || extension === ".markdown") continue;
  test(`converts ${extension} to Markdown locally`, async ({ page }) => {
    const { markdown, network } = await convertAndSave(
      page, fixture(`../../tests/fixtures/sample${extension}`), "sample.md"
    );
    for (const snippet of snippets) expect(markdown).toContain(snippet);
    if (extension === ".pdf") expect(network.some(([, url]) => url.includes("/engines/ocr/"))).toBe(false);
  });
}

test("lists all supported extensions on the upload page", async ({ page }) => {
  const section = page.getByRole("region", { name: "Supported file types" });
  await expect(section).toBeVisible();
  const displayed = (await section.locator("code").allTextContents()).join(" ").split(/\s+/);
  expect(displayed.sort()).toEqual(Object.keys(expectedMarkdown).sort());
  const response = await page.request.get(page.url());
  const accepted = (await response.text()).match(/id="file"[^>]*accept="([^"]+)"/)[1].split(",");
  expect(accepted.sort()).toEqual(displayed.sort());
});

test("preserves page order across selectable text and scanned PDF pages", async ({ page }) => {
  const { markdown } = await convertAndSave(page, fixture("./fixtures/mixed.pdf"), "mixed.md");
  expect(markdown).toContain("## Page 1\n\nSelectable cover page");
  expect(markdown).toContain("## Scanned page 2");
  expect(markdown).toContain("Coffee Shop");
  expect(markdown.indexOf("## Page 1")).toBeLessThan(markdown.indexOf("## Scanned page 2"));
});

test("converts HTML with external resources without loading them", async ({ page }) => {
  const { markdown } = await convertAndSave(page, {
    name: "external.html",
    mimeType: "text/html",
    buffer: Buffer.from('<h1>Local document</h1><img src="https://example.com/pixel.png" alt="Photo description"><iframe src="https://example.com/frame"></iframe>'),
  }, "external.md");
  expect(markdown).toContain("# Local document");
  expect(markdown).toContain("Photo description");
  expect(markdown).not.toContain("https://example.com");
});

for (const [language, expected] of [
  ["chi_tra", "繁體中文測試"],
  ["chi_sim", "简体中文测试"],
  ["jpn", "日本語の読み取り"],
]) {
  for (const extension of ["jpg", "pdf"]) {
    test(`recognizes ${language} in a ${extension} locally`, async ({ page }) => {
      const { markdown, network } = await convertAndSave(
        page, fixture(`./fixtures/${language}.${extension}`), `${language}.md`
      );
      expect(markdown.replace(/\s/g, "")).toContain(expected);
      const models = network.filter(([, url]) => url.endsWith(".traineddata.gz"));
      expect(models.map(([, url]) => new URL(url).pathname.split("/").at(-1)).sort())
        .toEqual(["chi_sim", "chi_tra", "eng", "jpn"].map(model => `${model}.traineddata.gz`));
    });
  }
}

for (const extension of ["jpg", "pdf"]) {
  test(`recognizes mixed English and Traditional Chinese in a ${extension}`, async ({ page }) => {
    await expect(page.getByRole("combobox", { name: "OCR language" })).toHaveCount(0);
    const { markdown } = await convertAndSave(
      page, fixture(`./fixtures/bilingual.${extension}`), "bilingual.md"
    );
    expect(markdown).toContain("Coffee Shop");
    expect(markdown.replace(/\s/g, "")).toContain("繁體中文測試");
  });
}

test("reconstructs headings, wrapped bullets and table cells from a tagged PDF", async ({ page }) => {
  const { markdown } = await convertAndSave(page, fixture("./fixtures/structured.pdf"), "structured.md");
  expect(markdown).toBe(String.raw`# Garden plan

### Tasks

- Plant herbs on the 15th of April.
- Water the trees before sunrise.

## Supplies

| Item | In stock | Order |
|---|---:|---:|
| Planting pots and trays | 3 | 7 |
| Seeds \| bulbs | 5 | 1 |
| **Total** | **8** | **8** |

Check again next week.
`);
});

async function extractPdf(data) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(items.map(item => item.str).join("").replace(/\s+/g, ""));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

for (const extension of [".md", ".markdown"]) {
  test(`converts ${extension} into a one-page PDF with selectable text`, async ({ page }) => {
    const { data } = await convertAndSave(page, fixture(`../../tests/fixtures/sample${extension}`), "sample.pdf");
    const pages = await extractPdf(data);
    expect(pages).toHaveLength(1);
    const heading = expectedMarkdown[extension][0].replace(/^# /, "").replace(/\s/g, "");
    expect(pages[0].startsWith(heading)).toBe(true);
    await expect(page.getByRole("heading", { name: "PDF ready" })).toBeVisible();
  });
}

test("paginates multilingual Markdown and uses alt text without fetching images", async ({ page }) => {
  const source = [
    "# Notes", "**繁體中文** 简体中文 日本語", "- One\n- Two",
    "| Product | Qty |\n|---|---:|\n| Tea | 11 |",
    "~~~js\nconst value = 42;\n~~~", "![Photo label](https://example.org/photo.jpg)",
    "More notes.\n\n".repeat(55), "End of notes.",
  ].join("\n\n");
  const { data } = await convertAndSave(page, {
    name: "report.v1.MD", mimeType: "text/markdown", buffer: Buffer.from(source),
  }, "report.v1.pdf");
  const pages = await extractPdf(data);
  expect(pages.length).toBeGreaterThan(1);
  for (const snippet of ["繁體中文简体中文日本語", "OneTwo", "ProductQty", "Tea11", "constvalue=42;", "Photolabel"]) {
    expect(pages[0]).toContain(snippet);
  }
  expect(pages.at(-1)).toContain("Endofnotes.");
});
