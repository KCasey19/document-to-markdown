import { markdownTable } from "./format-helpers.js";

const bullet = /^[•●⚫◦▪‣⁃○◆\uf0b7]\s*/u;
const numbered = /^\d+[.)]\s+/;
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

// PDF.js exposes reading structure separately from the positioned text. Associate
// each marked-content ID with its enclosing paragraph, list item or table cell.
function indexStructure(tree) {
  const index = new Map();
  function visit(node, block, row, cell) {
    if (node.type === "content") {
      if (block) index.set(node.id, { block, cell });
      return;
    }
    const role = node.role;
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
      block = { role };
    }
    for (const child of node.children ?? []) visit(child, block, row, cell);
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
  if (left.endsWith("-") || (eastAsian.test(left.at(-1)) && eastAsian.test(right[0]))) return "";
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
      line = { text, x, y, size };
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

function renderListItem(text) {
  if (numbered.test(text) || /^[-*+]\s/.test(text)) return text;
  return "- " + text.replace(bullet, "");
}

function textBlocks(group, page, nextRole) {
  const lines = linesOf(group.items);
  const role = group.block?.role;
  if (role === "LI") return [{ list: true, text: renderListItem(joinLines(lines)) }];
  if (role === "Title" || /^H[1-6]?$/.test(role)) {
    const level = Number(role[1]) || (role === "Title" ? 1 : 2);
    return [{ text: "#".repeat(level) + " " + joinLines(lines) }];
  }
  if (nextRole === "LI" && lines.length === 1 && /[:：]$/.test(lines[0].text)) {
    return [{ text: "### " + lines[0].text.slice(0, -1) }];
  }
  if (role === "P" && !lines.some(line => bullet.test(line.text))) {
    return [{ text: joinLines(lines) }];
  }

  const blocks = [];
  let previous;
  for (const line of lines) {
    const { x, y, size, text } = line;
    const centered = Math.abs((x + line.right) / 2 - page.center) < page.width * 0.04;
    const inHeader = y > page.headerStart && centered && text.length <= 120 && line.right - x < page.width * 0.7;
    if (inHeader) {
      blocks.push({ header: true, text });
    } else if (bullet.test(text) || numbered.test(text)) {
      blocks.push({ list: true, wrap: true, text: renderListItem(text) });
    } else if (lines.length > 1 && size > page.bodySize * 1.2 && text.length <= 120) {
      blocks.push({ text: (page.first && !blocks.length ? "# " : "## ") + text });
    } else if (previous && blocks.at(-1).wrap && previous.y > y &&
               previous.y - y < size * 1.65 && Math.abs(x - previous.x) < size * 3) {
      const last = blocks.at(-1);
      last.text += wrapSpace(last.text, text) + text;
    } else {
      blocks.push({ text, wrap: true });
    }
    previous = line;
  }
  return blocks;
}

export async function readPdfPage(page) {
  const { items } = await page.getTextContent({ includeMarkedContent: true });
  if (!items.some(item => item.str?.trim())) return [];
  // Malformed or missing accessibility tags still leave the visible text usable.
  const index = await page.getStructTree().then(indexStructure).catch(() => new Map());
  const groups = groupContent(items, index);
  const sizes = new Map();
  for (const item of items) {
    if (item.str) sizes.set(item.height, (sizes.get(item.height) ?? 0) + item.str.length);
  }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  const [left, bottom, right, top] = page.view;
  const layout = {
    center: (left + right) / 2,
    width: right - left,
    headerStart: top - (top - bottom) * 0.12,
    bodySize,
    first: page.pageNumber === 1,
  };
  return groups.flatMap((group, i) => {
    if (group.block?.role === "Table") {
      const table = renderTable(group);
      if (table) return [table];
    }
    return textBlocks(group, layout, groups[i + 1]?.block?.role);
  });
}

export function formatPdfPages(pages) {
  const firstHeader = [];
  for (const block of pages[0].blocks) {
    if (!block.header) break;
    firstHeader.push(block.text);
  }
  const mixed = pages.some(page => page.scanned);
  const sections = [];
  for (const { blocks, number, scanned } of pages) {
    const repeated = sections.length && firstHeader.length && blocks.length > firstHeader.length
      && firstHeader.every((text, i) => blocks[i].header && blocks[i].text === text);
    const content = repeated ? blocks.slice(firstHeader.length) : blocks;
    let text = "";
    let list = false;
    for (const [i, block] of content.entries()) {
      if (text) text += list && block.list ? "\n" : "\n\n";
      if (block.header && number === 1 && i < firstHeader.length) {
        if (i === 0) text += "# " + block.text;
        else if (/^\(.+\)$/.test(block.text)) text += "**" + block.text + "**";
        else text += "## " + block.text;
      } else {
        if (block.label && i === 0 && block.label.length <= 60) text += "### " + block.label + "\n\n";
        text += block.text;
      }
      list = block.list;
    }
    if (mixed) text = "## " + (scanned ? "Scanned page " : "Page ") + number + "\n\n" + text;
    sections.push(text);
  }
  return sections.join(mixed ? "\n\n" : "\n\n---\n\n") + "\n";
}
