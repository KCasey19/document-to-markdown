import { expect, test } from "@playwright/test";
import { formatPdfPages, readPdfPage } from "../pdf-markdown.js";

test("keeps the first centered title block and preserves distinct text on each page", async () => {
  function line(str, y, x = 250) {
    return { str, width: 100, height: 12, transform: [12, 0, 0, 12, x, y], hasEOL: true };
  }

  const pages = [];
  for (const number of [1, 2, 3]) {
    const items = [
      line("Plant care", 770),
      line("(Garden club)", 755),
      line(number === 3 ? "Summer" : "Spring", 740),
      line("Tip " + number, 650, 60),
    ];
    pages.push(await readPdfPage({
      pageNumber: number,
      view: [0, 0, 600, 800],
      getTextContent: async () => ({ items }),
      getStructTree: async () => null,
    }));
  }

  const { markdown } = formatPdfPages(pages);
  expect(markdown).toContain("# Plant care\n\n**(Garden club)**\n\n## Spring");
  expect(markdown).toContain("Tip 1\n\n---\n\nTip 2");
  expect(markdown).toContain("Summer\n\nTip 3");
});

function line(str, y, x = 50, size = 12, fontName = "Regular") {
  return { str, width: 160, height: size, fontName, transform: [size, 0, 0, size, x, y], hasEOL: true };
}

function read(number, items, tree = null) {
  return readPdfPage({
    pageNumber: number, view: [0, 0, 600, 800],
    getTextContent: async () => ({ items }),
    getStructTree: async () => tree,
  });
}

test("infers heading hierarchy from size, outline, font and spacing without promoting inline emphasis", async () => {
  const page = await read(1, [
    line("Exam revision", 700, 50, 24),
    line("Chapter 1 Overview", 650),
    line("1.1.2 Examples", 600, 50, 14),
    line("Key definitions", 555, 50, 12, "Bold"),
    line("A random variable can have many", 525),
    line("possible values", 510, 50, 12, "Bold"),
    line("including all of the following.", 495),
    line("1.5 million people", 455),
  ]);
  const { markdown } = formatPdfPages([page]);
  expect(markdown).toContain("# Exam revision\n\n## Chapter 1 Overview\n\n#### 1.1.2 Examples\n\n### Key definitions");
  expect(markdown).toContain("many possible values including all");
  expect(markdown).not.toContain("# 1.5 million");
});

test("keeps different chapter names, unique footnotes and repeated body text", async () => {
  const pages = await Promise.all([1, 2].map(n => read(n, [
    line("Module " + n, 745), line("Read this before the exam.", 600),
    line("Note " + n, 65), line("Page " + n + " of 2", 30),
  ])));
  const { markdown, pdfCheck } = formatPdfPages(pages);
  expect(markdown.match(/Read this before the exam/g)).toHaveLength(2);
  for (const n of [1, 2]) {
    expect(markdown).toContain("Module " + n);
    expect(markdown).toContain("Note " + n);
  }
  expect(markdown).not.toContain("Page ");
  expect(pdfCheck.removed).toBe(2);
  expect(pdfCheck.review).toEqual([]);
});

test("keeps words intact across soft hyphens, genuine hyphens and CJK page breaks", async () => {
  const pages = [
    await read(1, [line("A proba\u00ad", 600), line("bility-based real-", 585), line("world example.", 570), line("系統自動", 95)]),
    await read(2, [line("整理筆記。", 690), line("The conclusion.", 100)]),
    await read(3, [line("another example", 685)]),
  ];
  const { markdown } = formatPdfPages(pages);
  expect(markdown).toContain("A probability-based real-world example.");
  expect(markdown).toContain("系統自動整理筆記。");
  expect(markdown).toContain("The conclusion.\n\n---\n\nanother example");
});

test("tagged nested items with identical left edges keep their levels and numbering", async () => {
  const items = ["1. First", "Child", "2. Last"].flatMap((str, id) => [
    { type: "beginMarkedContentProps", id }, line(str, 600 - id * 20), { type: "endMarkedContent" },
  ]);
  const item = (id, ...children) => ({ role: "LI", children: [{ type: "content", id }, ...children] });
  const tree = { role: "L", children: [item(0, { role: "L", children: [item(1)] }), item(2)] };
  const { markdown } = formatPdfPages([await read(1, items, tree)]);
  expect(markdown).toBe("1. First\n    - Child\n2. Last\n");
});

test("page checks catch lost digits, unreadable glyphs and empty scans independently", async () => {
  const page = await read(1, [line("One score is 99", 650)]);
  page.blocks[0].text = "One score is 9";
  const { markdown, pdfCheck } = formatPdfPages([
    page, { number: 2, source: "", scanned: true, blocks: [] },
    await read(3, [line("Another 99", 650)]),
    await read(4, [line("Missing \ufffd glyph", 600)]),
  ]);
  expect(pdfCheck).toEqual({ total: 4, withText: 3, removed: 0, scanned: 1, empty: [2], review: [1, 4] });
  expect(markdown).toContain("## Page 3");
  expect(markdown).not.toContain("PDF text check");
});

test("identical paragraph starts and pages with only a title survive margin cleanup", async () => {
  const pages = await Promise.all([1, 2].map(n => read(n, [
    line("The cost of this class is", 730), line(n + " dollars.", 715),
  ])));
  expect(formatPdfPages(pages).markdown.match(/The cost of this class is/g)).toHaveLength(2);
  const titles = await Promise.all([1, 2].map(n => read(n, [line("Practice", 750)])));
  expect(formatPdfPages(titles).pdfCheck.withText).toBe(2);
});
