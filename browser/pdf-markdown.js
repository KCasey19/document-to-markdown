import { markdownTable } from "./format-helpers.js";

const bullet = /^[•●⚫◦▪‣⁃○◆\uf0b7]\s*/u;
const markdownBullet = /^[-*+]\s+/;
const numbered = /^\d+[.)]\s+/;
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

// PDF.js exposes reading structure separately from the positioned text. Associate
// each marked-content ID with its enclosing paragraph, list item or table cell.
function indexStructure(tree) {
  const index = new Map();
  function visit(node, block, row, cell, depth = 0) {
    if (node.type === "content") {
      if (block) index.set(node.id, { block, cell });
      return;
    }
    const role = node.role;
    if (role === "L") depth++;
    if (role === "Table") {
      block = { role, rows: [] };
    } else if (block?.role === "Table") {
      if (role === "TR") {
        row = [];
        block.rows.push(row);
      } else if (row && (role === "TH" || role === "TD")) {
        cell = {};
        row.push(cell);
      }
    } else if (role === "LI" || (block?.role !== "LI" && /^(P|H[1-6]?|Title)$/.test(role))) {
      block = { role, depth: Math.max(0, depth - 1) };
    }
    for (const child of node.children ?? []) visit(child, block, row, cell, depth);
  }
  if (tree) visit(tree);
  return index;
}

function groupContent(items, index) {
  const groups = [];
  const stack = [];
  let group;
  let previous;
  for (const item of items) {
    if (item.type === "beginMarkedContent" || item.type === "beginMarkedContentProps") {
      stack.push(index.get(item.id) ?? stack.at(-1));
    } else if (item.type === "endMarkedContent") {
      stack.pop();
    } else if (!item.str?.trim()) {
      if (previous && item.hasEOL) previous.hasEOL = true;
      if (previous && item.str) previous.spaceAfter = true;
    } else {
      const { block, cell } = stack.at(-1) ?? {};
      if (!group || group.block !== block) {
        group = { block, items: [], cells: new Map() };
        groups.push(group);
      }
      group.items.push(item);
      previous = item;
      if (cell) {
        if (!group.cells.has(cell)) group.cells.set(cell, []);
        group.cells.get(cell).push(item);
      }
    }
  }
  return groups;
}

function wrapSpace(left, right) {
  if (/[-‐\u00ad]$/.test(left) || (eastAsian.test(left.at(-1)) && eastAsian.test(right[0]))) return "";
  return " ";
}

function linesOf(items) {
  const lines = [];
  let line;
  for (const item of items) {
    const [, , , , x, y] = item.transform;
    const size = item.height || 1;
    const text = item.str.trim().replace(/\s+/g, " ");
    // Keep raised ordinals and other small inline fragments on the baseline.
    if (!line || line.end || Math.abs(line.y - y) > Math.max(size, line.size) * 0.45) {
      line = { text, x, y, size, font: item.fontName };
      lines.push(line);
    } else {
      const gap = item.dir === "rtl" ? line.left - x - item.width : x - line.right;
      const space = line.trailingSpace || /^\s/.test(item.str) || gap > size * 0.1;
      line.text += (space ? " " : "") + text;
    }
    line.left = x;
    line.right = x + item.width;
    line.trailingSpace = item.spaceAfter || /\s$/.test(item.str);
    line.end = item.hasEOL;
  }
  return lines;
}

function joinLines(lines) {
  return lines.reduce((text, line) => text ? text + wrapSpace(text, line.text) + line.text : line.text, "");
}

function renderTable(group) {
  const { cells, block, items } = group;
  // Incomplete tags must never swallow unassigned text.
  let assigned = 0;
  for (const parts of cells.values()) assigned += parts.length;
  if (assigned !== items.length) return null;
  const rows = block.rows.filter(row => row.some(cell => cells.has(cell)))
    .map(row => row.map(cell => joinLines(linesOf(cells.get(cell) ?? []))));
  if (rows.length < 2 || rows[0].length < 2) return null;

  const [header, ...body] = rows;
  if (body.some(row => row.length !== header.length)) return null;
  const numeric = header.map((_, column) => {
    const values = body.map(row => row[column]).filter(Boolean);
    return values.length > 0 && values.every(value => /^[+−-]?[$€£¥]?\d[\d,.%]*(?:\s*\([^)]*\))?$/.test(value));
  });
  const last = rows.at(-1);
  if (/^(?:grand\s+)?total\b/i.test(last[0])) {
    rows[rows.length - 1] = last.map(value => value ? "**" + value + "**" : "");
  }
  return { text: markdownTable(rows, numeric), label: header[0] };
}

// Keep geometry until the document's repeating margins have been identified.
// Tables, explicit headings and list items remain indivisible.
function textBlocks(group, nextRole) {
  const lines = linesOf(group.items);
  const role = group.block?.role;
  const first = lines[0];
  if (role === "LI") {
    return [{ ...first, text: joinLines(lines), list: true, depth: group.block.depth }];
  }
  if (role === "Title" || /^H[1-6]?$/.test(role)) {
    return [{ ...first, text: joinLines(lines), heading: Number(role[1]) || (role === "Title" ? 1 : 2) }];
  }
  if (nextRole === "LI" && lines.length === 1 && /[:：]$/.test(first.text)) {
    return [{ ...first, heading: 3, text: first.text.slice(0, -1) }];
  }
  for (const line of lines) {
    line.list = bullet.test(line.text) || numbered.test(line.text) || markdownBullet.test(line.text);
  }
  if (role === "P" && !lines.some(line => line.list)) {
    return [{ ...first, text: joinLines(lines), bottom: lines.at(-1).y, paragraph: true }];
  }
  return lines;
}

function dominant(items, property) {
  const weights = new Map();
  for (const item of items) {
    if (item.str?.trim()) {
      const key = item[property];
      weights.set(key, (weights.get(key) ?? 0) + item.str.trim().length);
    }
  }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export async function readPdfPage(page) {
  const { items, styles } = await page.getTextContent({ includeMarkedContent: true });
  const number = page.pageNumber;
  const source = items.map(item => item.str ?? "").join("");
  if (!source.trim()) return { number, source, blocks: [] };
  const index = await page.getStructTree().then(indexStructure).catch(() => new Map());
  const groups = groupContent(items, index);
  const [left, bottom, right, top] = page.view;
  const width = right - left;
  const height = top - bottom;
  const blocks = groups.flatMap((group, i) => {
    if (group.block?.role === "Table") {
      const table = renderTable(group);
      if (table) return [{ ...table, table: true }];
    }
    return textBlocks(group, groups[i + 1]?.block?.role);
  });
  for (const block of blocks) {
    if (block.table) continue;
    block.fromTop = (top - block.y) / height;
    block.fromBottom = ((block.bottom ?? block.y) - bottom) / height;
    block.centered = Math.abs((block.x + block.right - left - right) / 2) < width * 0.04
      && block.right - block.x < width * 0.7;
    const style = styles?.[block.font];
    block.bold = /bold|black|heavy/i.test([block.font, style?.fontFamily, style?.fontSubstitution].join(" "));
  }
  return { number, source, blocks, bodySize: dominant(items, "height"), bodyFont: dominant(items, "fontName") };
}

// Only compare short, isolated lines in the same edge band. Never generalize
// arbitrary digits here: "Module 8" and "Module 9" must remain distinct.
function marginKey(block, page) {
  if (block.table || block.list || (block.bottom !== undefined && block.bottom !== block.y) ||
      block.text.length > 120) return;
  const top = block.fromTop < 0.12;
  if (!top && !(block.fromBottom < 0.09)) return;
  // A label and a page counter can share one baseline in PDF.js.
  const folio = block.text.match(/^(.*?\bpage\s*|)(\d+)(\s*(?:of|\/)\s*\d+)?$/i);
  if (folio && Number(folio[2]) === page.number) {
    return "counter:" + folio[1] + "#" + (folio[3] ?? "");
  }
  return (top ? "top:" : "bottom:") + block.text;
}

function findMargins(pages) {
  const matches = new Map();
  for (const page of pages) {
    for (const [i, block] of page.blocks.entries()) {
      const key = marginKey(block, page);
      if (!key) continue;
      // Avoid removing an identical first/last line of a wrapped paragraph.
      const neighbor = page.blocks[i + (block.fromTop < 0.12 ? 1 : -1)];
      if (!block.centered && !block.heading && !block.paragraph && !key.startsWith("counter:") &&
          neighbor?.size === block.size && Math.abs(block.x - neighbor.x) < block.size &&
          Math.abs(block.y - neighbor.y) < block.size * 1.65) continue;
      if (!matches.has(key)) matches.set(key, []);
      matches.get(key).push({ page, block });
    }
  }
  const removed = new Set();
  for (const [key, entries] of matches) {
    entries.sort((a, b) => a.block.fromTop - b.block.fromTop);
    for (let start = 0; start < entries.length;) {
      let end = start + 1;
      while (end < entries.length && entries[end].block.fromTop - entries[start].block.fromTop < 0.008) end++;
      const band = entries.slice(start, end);
      start = end;
      if (new Set(band.map(entry => entry.page)).size < 2) continue;
      for (const { page, block } of band) {
        // Preserve the original title and subtitles, even when repeated as running heads.
        if (page.number === 1 && key.startsWith("top:") &&
            (block.centered || block.heading || block.size > page.bodySize)) continue;
        removed.add(block);
      }
    }
  }
  // Never discard a whole page of text on the strength of position alone.
  for (const page of pages) {
    if (page.blocks.length && page.blocks.every(block => removed.has(block))) {
      for (const block of page.blocks) removed.delete(block);
    }
  }
  return removed;
}

function headingLevel(line, page, first, previous) {
  if (line.heading) return line.heading;
  if (line.table || page.scanned || line.depth !== undefined || line.text.length > 110 || /[.!?。！？]$/.test(line.text)) return;
  const ratio = line.size / page.bodySize;
  const separated = !previous || previous.y - line.y > line.size * 1.7;
  const distinct = line.bold || (line.font && line.font !== page.bodyFont);
  if (first && page.number === 1 && ratio >= 1.45 && !line.list) return 1;
  if (/^(?:chapter|part|unit|module)\s+(?:\d+|[IVX]+)\b/i.test(line.text) ||
      /^第[一二三四五六七八九十百\d]+章/u.test(line.text)) return 2;
  const section = line.text.match(/^(\d+(?:\.\d+)+)\s+\p{L}/u);
  if (section && (distinct || ratio > 1.1 || (separated && !/\p{Ll}$/u.test(section[0])))) {
    return Math.min(6, section[1].split(".").length + 1);
  }
  if (distinct && separated && /^\d+\s+\p{Lu}/u.test(line.text)) return 2;
  if (line.list && !(numbered.test(line.text) && ratio >= 1.25)) return;
  if (ratio >= 1.3) return 2;
  if (ratio > 1.12 || (separated && distinct && ratio >= 0.95 && line.text.length < 70)) return 3;
}

function paragraphs(page, content) {
  const blocks = [];
  let previous;
  let titles = page.number === 1;
  for (const line of content) {
    const last = blocks.at(-1);
    titles = titles && line.centered && line.fromTop < 0.12 && !line.list && line.text.length <= 120;
    const level = headingLevel(line, page, !last, previous);
    if (line.table || page.scanned) {
      blocks.push(line);
    } else if (titles && !line.heading) {
      const text = !last ? "# " + line.text : /^\(.+\)$/.test(line.text) ? "**" + line.text + "**" : "## " + line.text;
      blocks.push({ text, heading: true });
    } else if (level) {
      blocks.push({ text: "#".repeat(level) + " " + line.text, heading: true });
    } else if (line.list) {
      const text = numbered.test(line.text) || markdownBullet.test(line.text)
        ? line.text : "- " + line.text.replace(bullet, "");
      blocks.push({ ...line, text, wrap: line.depth === undefined });
    } else if (last?.wrap && !line.paragraph && previous.y > line.y &&
               previous.y - line.y < line.size * 1.65 && Math.abs(line.x - previous.x) < line.size * 3 &&
               Math.abs(line.size - previous.size) < line.size * 0.15) {
      last.text += wrapSpace(last.text, line.text) + line.text;
      last.fromBottom = line.fromBottom;
    } else {
      blocks.push({ ...line, wrap: !line.paragraph });
    }
    previous = line;
  }
  return blocks;
}

// Prefer PDF list nesting. Untagged lists use a stack of marker positions,
// allowing small alignment differences between e.g. 9. and 10.
function renderBlocks(blocks) {
  const indents = [];
  let text = "";
  for (const block of blocks) {
    if (text) text += block.list && indents.length ? "\n" : "\n\n";
    if (block.list) {
      const tolerance = block.size * 0.75;
      while (indents.length && block.x < indents.at(-1) - tolerance) indents.pop();
      if (!indents.length || block.x > indents.at(-1) + tolerance) indents.push(block.x);
      const depth = block.depth ?? indents.length - 1;
      text += "    ".repeat(Math.min(depth, 16));
    } else {
      indents.length = 0;
    }
    if (!text && block.label && block.label.length <= 60) text += "### " + block.label + "\n\n";
    text += block.text;
  }
  return text.replaceAll("\u00ad", "");
}

function continues(left, right) {
  if (!left || !right || left.heading || left.table || right.heading || right.table || right.list) return false;
  if (!(left.fromBottom < 0.22 && right.fromTop < 0.24) || Math.abs(left.size - right.size) > left.size * 0.15) return false;
  if (/[.!?。！？:：;；]["'”’）)]*$/u.test(left.text)) return false;
  return /^\p{Ll}/u.test(right.text) || (eastAsian.test(left.text.at(-1)) && eastAsian.test(right.text[0]));
}

// Compare each page separately so one page cannot hide omissions on another.
// Ignore layout, punctuation and Markdown markers. Tables may reorder text runs.
function missingCharacters(source, rendered) {
  const counts = new Map();
  for (const char of rendered.normalize("NFKC")) {
    if (/[\p{L}\p{N}]/u.test(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  for (const char of source.normalize("NFKC")) {
    if (!/[\p{L}\p{N}]/u.test(char)) continue;
    if (!counts.get(char)) return true;
    counts.set(char, counts.get(char) - 1);
  }
  return false;
}

export function formatPdfPages(pages) {
  const removed = findMargins(pages);
  const mixed = pages.some(page => page.scanned);
  const pdfCheck = { total: pages.length, withText: 0, scanned: 0, removed: 0, empty: [], review: [] };
  let markdown = "";
  let previous;
  for (const page of pages) {
    if (page.scanned) pdfCheck.scanned++;
    const content = page.blocks.filter(block => !removed.has(block));
    pdfCheck.removed += page.blocks.length - content.length;
    if (!content.length) {
      pdfCheck.empty.push(page.number);
      previous = undefined;
      continue;
    }
    const omitted = page.blocks.filter(block => removed.has(block));
    const blocks = paragraphs(page, content);
    const text = renderBlocks(blocks);
    pdfCheck.withText++;
    if (page.source.includes("\ufffd") || missingCharacters(page.source, text + omitted.map(b => b.text).join(""))) {
      pdfCheck.review.push(page.number);
    }
    if (mixed) {
      if (markdown) markdown += "\n\n";
      markdown += "## " + (page.scanned ? "Scanned page " : "Page ") + page.number + "\n\n";
    } else if (markdown) {
      markdown += continues(previous, blocks[0]) ? wrapSpace(previous.text, text) : "\n\n---\n\n";
    }
    markdown += text;
    previous = blocks.at(-1);
  }
  return { markdown: markdown + "\n", pdfCheck };
}
