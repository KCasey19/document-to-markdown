import { decodeHTML } from "entities";
import { marked } from "marked";
import pdfMake from "pdfmake/build/pdfmake.min.js";
import roboto from "pdfmake/build/vfs_fonts.js";

const green = "#20563f";
const cjk = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uffef]+)/u;
const usedFonts = new Set();
const codeStyle = { font: "Mono", fontSize: 9, background: "#edf2f0" };

// Only the local font assets are fetched. Never hand a Markdown URL to the PDF image loader.
function registerFont(name, url) {
  pdfMake.addFonts({ [name]: { normal: url, bold: url, italics: url, bolditalics: url } });
}

function runs(text, style) {
  return text.split(cjk).filter(Boolean).map(part => {
    const run = { text: part, ...style };
    if (cjk.test(part)) run.font = "CJK";
    if (run.font) usedFonts.add(run.font);
    return run;
  });
}

function inline(tokens, style = {}) {
  return tokens.flatMap(token => {
    switch (token.type) {
      case "strong": return inline(token.tokens, { ...style, bold: true });
      case "em": return inline(token.tokens, { ...style, italics: true });
      case "del": return inline(token.tokens, { ...style, decoration: "lineThrough" });
      case "br": return [{ text: "\n" }];
      case "codespan": return runs(token.text, { ...style, ...codeStyle });
      case "link": {
        const link = /^(https?:\/\/|mailto:)/i.test(token.href)
          ? { link: token.href, color: green, decoration: "underline" } : {};
        return inline(token.tokens, { ...style, ...link });
      }
      case "image": return runs(token.text || "[Image]", { ...style, italics: true });
      case "html": return /^<br\s*\/?>$/i.test(token.raw) ? [{ text: "\n" }] : runs(token.raw, style);
      default: return runs(decodeHTML(token.text ?? token.raw).replace(/\n/g, " "), style);
    }
  });
}

function table(token) {
  // Split very wide tables into readable groups with a shared first column.
  if (token.header.length > 8) {
    const stack = [];
    for (let start = 1; start < token.header.length; start += 7) {
      const select = row => [row[0], ...row.slice(start, start + 7)];
      stack.push(table({ header: select(token.header), rows: token.rows.map(select) }));
    }
    return { stack };
  }
  const rows = [token.header, ...token.rows];
  // Give descriptions more space than short numeric columns.
  const weights = token.header.map((_, column) => {
    const length = rows.reduce((max, row) => Math.max(max, row[column].text.length), 0);
    return Math.sqrt(Math.max(8, Math.min(length, 120)));
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map(weight => (100 * weight / sum) + "%");
  const body = rows.map((row, i) => row.map(cell => ({
    text: inline(cell.tokens),
    alignment: cell.align || "left",
    bold: i === 0,
    color: i === 0 ? "#ffffff" : "#202c28",
    fillColor: i === 0 ? green : i % 2 ? "#eff5f2" : "#ffffff",
    margin: [3, 4],
  })));
  return {
    table: { headerRows: 1, widths, body },
    layout: "noBorders", fontSize: 9.5, margin: [0, 4, 0, 12],
  };
}

function blocks(tokens, inList = false) {
  const content = [];
  for (const token of tokens) {
    switch (token.type) {
      case "space":
      case "def":
      case "checkbox":
        break;
      case "heading":
        content.push({
          text: inline(token.tokens), bold: true, color: green,
          fontSize: [23, 17, 14, 12, 11, 10][token.depth - 1],
          margin: [0, content.length ? 8 : 0, 0, 6], headlineLevel: token.depth,
        });
        break;
      case "list": {
        const items = token.items.map(item => {
          const stack = blocks(item.tokens, true);
          if (item.task) {
            const marker = { text: item.checked ? "[x] " : "[ ] " };
            if (Array.isArray(stack[0]?.text)) stack[0].text.unshift(marker);
            else stack.unshift(marker);
          }
          return { stack, margin: [0, 0, 0, 4] };
        });
        const list = token.ordered ? { ol: items, start: token.start } : { ul: items };
        content.push({ ...list, margin: [0, 2, 0, inList ? 0 : 5] });
        break;
      }
      case "table":
        content.push(table(token));
        break;
      case "blockquote":
        content.push({ stack: blocks(token.tokens), color: green, margin: [16, 4, 8, 4] });
        break;
      case "code":
        content.push({
          text: runs(token.text, codeStyle), preserveLeadingSpaces: true,
          margin: [8, 4, 8, 10],
        });
        break;
      case "hr":
        content.push({
          canvas: [{ type: "line", x1: 0, y1: 0, x2: 90, y2: 0, lineWidth: 1, lineColor: "#91ac9e" }],
          margin: [0, 8, 0, 8],
        });
        break;
      default:
        content.push({
          text: token.tokens ? inline(token.tokens) : runs(token.text ?? token.raw),
          margin: [0, 0, 0, inList ? 0 : 8],
        });
    }
  }
  return content;
}

self.onmessage = async ({ data: { markdown, fonts } }) => {
  try {
    pdfMake.addVirtualFileSystem(roboto);
    pdfMake.setUrlAccessPolicy(url => url.startsWith(fonts));
    const content = blocks(marked.lexer(markdown));
    if (!content.length) content.push({ text: runs(markdown) });
    if (usedFonts.has("CJK")) registerFont("CJK", fonts + "DroidSansFallback.ttf");
    if (usedFonts.has("Mono")) registerFont("Mono", fonts + "LiberationMono-Regular.ttf");
    const pdf = pdfMake.createPdf({
      pageSize: "A4",
      pageMargins: [48, 48, 48, 54],
      defaultStyle: { fontSize: 11, lineHeight: 1.24, color: "#202c28" },
      content,
      pageBreakBefore(node, context) {
        if (!node.headlineLevel || !node.startPosition.verticalRatio) return false;
        const [next] = context.getFollowingNodesOnPage();
        if (!next) return context.getNodesOnNextPage().length > 0;
        // Move a short table with its heading if it would straddle two pages.
        return next.table && next.table.body.length <= 12 && next.pageNumbers.length > 1;
      },
      footer: (page, count) => ({
        text: page + " / " + count, alignment: "right", margin: [0, 16, 48, 0], fontSize: 9, color: "#60776d",
      }),
    });
    self.postMessage(await pdf.getBlob());
  } catch (error) {
    console.error("PDF generation failed", error);
    self.postMessage(null);
  }
};
