import {
  conversionError, freshArchiveBudget, maxArchiveDepth, openZip, readText,
} from "./format-helpers.js";
import { convertPdf, convertPhoto } from "./ocr-formats.js";
import {
  convertEpub, convertOutlook, convertSlides, convertSpreadsheet, convertWord,
} from "./document-formats.js";
import { convertCsv, convertFeedOrXml, convertHtml, convertNotebook } from "./text-formats.js";
import { convertMedia } from "./media-formats.js";

const converters = {
  ".pdf": (file, options) => convertPdf(file, options.onStatus),
  ".docx": (file, options) => convertWord(file, options.budget),
  ".pptx": (file, options) => convertSlides(file, options.budget),
  ".xlsx": (file, options) => convertSpreadsheet(file, ".xlsx", options.budget),
  ".xls": (file, options) => convertSpreadsheet(file, ".xls", options.budget),
  ".msg": convertOutlook,
  ".epub": (file, options) => convertEpub(file, options.budget),
  ".zip": convertArchive,
  ".html": convertHtml,
  ".htm": convertHtml,
  ".xml": (file) => convertFeedOrXml(file, ".xml"),
  ".rss": (file) => convertFeedOrXml(file, ".rss"),
  ".atom": (file) => convertFeedOrXml(file, ".atom"),
  ".csv": convertCsv,
  ".txt": readText,
  ".text": readText,
  ".md": readText,
  ".markdown": readText,
  ".json": readText,
  ".jsonl": readText,
  ".ipynb": convertNotebook,
  ".jpg": (file, options) => convertPhoto(file, options.onStatus),
  ".jpeg": (file, options) => convertPhoto(file, options.onStatus),
  ".png": (file, options) => convertPhoto(file, options.onStatus),
  ".wav": convertMedia,
  ".mp3": convertMedia,
  ".m4a": convertMedia,
  ".mp4": convertMedia,
};

const supportedMember = (path) => {
  const name = path.split("/").at(-1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? converters[name.slice(dot).toLowerCase()] : undefined;
};

async function convertArchive(file, { budget, depth, onStatus }) {
  if (depth >= maxArchiveDepth) {
    throw conversionError("This ZIP contains too many levels of nested archives. Unzip it and try the files separately.");
  }
  const entries = await openZip(file, budget, name => Boolean(supportedMember(name)));
  const sections = [];
  for (const [name, data] of Object.entries(entries)) {
    onStatus(`Converting ${name} from the ZIP…`);
    const member = new File([data], name.split("/").at(-1));
    const result = await supportedMember(name)(member, { budget, depth: depth + 1, onStatus });
    const markdown = result.markdown ?? result;
    if (markdown.trim()) sections.push(`## File: ${name}\n\n${markdown}`);
  }
  if (!sections.length) throw conversionError("This ZIP contains no readable files in supported formats.");
  return sections.join("\n\n");
}

export async function convertDocument(file, extension, onStatus) {
  const converter = converters[extension];
  if (!converter) throw conversionError("Choose a supported file type.");
  const result = await converter(file, { budget: freshArchiveBudget(), depth: 0, onStatus });
  const converted = typeof result === "string" ? { markdown: result } : result;
  if (!converted.markdown.trim()) throw conversionError("No text or metadata could be extracted from this file.");
  return converted;
}
