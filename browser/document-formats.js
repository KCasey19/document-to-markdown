import {
  archivePath, conversionError, decode, elements, htmlToMarkdown, markdownTable, openZip, readXml,
} from "./format-helpers.js";

const withPrefix = (prefix) => (path) => path.startsWith(prefix);
const readArchiveXml = (entries, path) => {
  if (!Object.hasOwn(entries, path)) throw new Error(`Missing archive entry ${path}.`);
  return readXml(decode(entries[path]));
};

export async function convertWord(file, budget) {
  // Check expanded sizes before handing the same archive to Mammoth.
  await openZip(file, budget, () => false);
  const { default: mammoth } = await import("mammoth/mammoth.browser.js");
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
    externalFileAccess: false,
    convertImage: mammoth.images.imgElement(async () => ({})),
  });
  return htmlToMarkdown(value);
}

export async function convertSpreadsheet(file, extension, budget) {
  if (extension === ".xlsx") await openZip(file, budget, () => false);
  const { read, utils } = await import("xlsx");
  const book = read(await file.arrayBuffer(), { cellHTML: false, cellFormula: false });
  return book.SheetNames.map(name => {
    const sheet = book.Sheets[name];
    if (!sheet["!ref"]) return "";
    const { s, e } = utils.decode_range(sheet["!ref"]);
    if ((e.r - s.r + 1) * (e.c - s.c + 1) > 250_000) {
      throw conversionError("This worksheet is too large to convert in the browser. Split it and try again.");
    }
    const table = markdownTable(utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false }));
    return table ? `## ${name}\n\n${table}` : "";
  }).filter(Boolean).join("\n\n");
}

const officeRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function slideMarkdown(document) {
  const shapeTree = elements(document, "spTree")[0];
  if (!shapeTree) return "";
  return Array.from(shapeTree.children).map(shape => {
    const table = elements(shape, "tbl")[0];
    const paragraphText = (paragraph) => elements(paragraph, "t").map(node => node.textContent).join("");
    if (table) {
      return markdownTable(elements(table, "tr").map(row =>
        elements(row, "tc").map(cell => elements(cell, "p").map(paragraphText).join("\n"))
      ));
    }

    const lines = elements(shape, "p").map(paragraphText).filter(Boolean);
    const placeholder = elements(shape, "ph")[0]?.getAttribute("type");
    const description = elements(shape, "cNvPr")[0]?.getAttribute("descr");
    if (!lines.length) return description || "";
    if (["title", "ctrTitle"].includes(placeholder)) lines[0] = `# ${lines[0]}`;
    return lines.join("\n\n");
  }).filter(Boolean).join("\n\n");
}

export async function convertSlides(file, budget) {
  const entries = await openZip(file, budget, withPrefix("ppt/"));
  const main = "ppt/presentation.xml";
  const presentation = readArchiveXml(entries, main);
  const relationships = readArchiveXml(entries, "ppt/_rels/presentation.xml.rels");
  const targets = new Map(elements(relationships, "Relationship")
    .map(item => [item.getAttribute("Id"), item.getAttribute("Target")]));
  return elements(presentation, "sldId").map((slide, index) => {
    const id = slide.getAttributeNS(officeRelationships, "id") || slide.getAttribute("r:id");
    const path = archivePath(main, targets.get(id));
    const markdown = slideMarkdown(readArchiveXml(entries, path));
    return markdown ? `<!-- Slide number: ${index + 1} -->\n${markdown}` : "";
  }).filter(Boolean).join("\n\n");
}

export async function convertEpub(file, budget) {
  const entries = await openZip(file, budget);
  const container = readArchiveXml(entries, "META-INF/container.xml");
  const packagePath = elements(container, "rootfile")[0]?.getAttribute("full-path");
  const book = readArchiveXml(entries, packagePath);
  const metadata = elements(book, "metadata")[0];
  const title = (metadata && elements(metadata, "title")[0]?.textContent.trim());
  const authors = metadata ? elements(metadata, "creator").map(node => node.textContent.trim()) : [];
  const manifest = new Map(elements(book, "item").map(item =>
    [item.getAttribute("id"), item.getAttribute("href")]
  ));
  const header = [title && `**Title:** ${title}`, authors.length && `**Authors:** ${authors.join(", ")}`]
    .filter(Boolean).join("\n");
  const sections = [header];
  for (const item of elements(book, "itemref")) {
    const href = manifest.get(item.getAttribute("idref"));
    if (!href) continue;
    const path = archivePath(packagePath, href);
    if (Object.hasOwn(entries, path)) sections.push(await htmlToMarkdown(decode(entries[path])));
  }
  if (sections.length < 2) throw conversionError("No readable EPUB chapters were found.");
  return sections.filter(Boolean).join("\n\n");
}

export async function convertOutlook(file) {
  const { default: imported } = await import("@kenjiuno/msgreader");
  const MsgReader = imported.default ?? imported;
  const message = new MsgReader(await file.arrayBuffer()).getFileData();
  if (message.error) throw conversionError("Could not read this Outlook message.");
  const to = (message.recipients || []).map(person => person.email || person.name).filter(Boolean).join(", ");
  const headers = [
    ["From", message.senderEmail || message.senderName], ["To", to], ["Subject", message.subject],
  ].filter(([, value]) => value).map(([key, value]) => `**${key}:** ${value}`);
  const body = message.body?.trim() || (message.bodyHtml ? await htmlToMarkdown(message.bodyHtml) : "");
  const attachments = (message.attachments || []).map(item => item.fileName || item.name).filter(Boolean);
  const attachmentList = attachments.length ? "## Attachments\n\n" + attachments.map(name => `- ${name}`).join("\n") : "";
  return ["# Email Message", headers.join("\n"), body, attachmentList].filter(Boolean).join("\n\n");
}
