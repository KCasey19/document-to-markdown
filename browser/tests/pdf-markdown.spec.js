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
    const blocks = await readPdfPage({
      pageNumber: number,
      view: [0, 0, 600, 800],
      getTextContent: async () => ({ items }),
      getStructTree: async () => null,
    });
    pages.push({ number, blocks });
  }

  const markdown = formatPdfPages(pages);
  expect(markdown).toContain("# Plant care\n\n**(Garden club)**\n\n## Spring");
  expect(markdown).toContain("Tip 1\n\n---\n\nTip 2");
  expect(markdown).toContain("Summer\n\nTip 3");
});
