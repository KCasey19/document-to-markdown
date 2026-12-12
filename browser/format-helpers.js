export const maxFileBytes = 25 * 1024 * 1024;
export const maxArchiveDepth = 4;

export function conversionError(userMessage) {
  return Object.assign(new Error(userMessage), { userMessage });
}

export const freshArchiveBudget = () => ({ bytes: 32 * 1024 * 1024, entries: 1000 });

export async function openZip(file, budget, filter = () => true) {
  const { unzipSync } = await import("fflate");
  return unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter(entry) {
      if (--budget.entries < 0 || (budget.bytes -= entry.originalSize) < 0
          || entry.originalSize > maxFileBytes) {
        throw conversionError("This archive expands beyond the conversion limit. Split it and try again.");
      }
      return filter(entry.name);
    },
  });
}

export function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export async function readText(file) {
  return decode(new Uint8Array(await file.arrayBuffer()));
}

export function elements(parent, name) {
  return Array.from(parent.getElementsByTagNameNS("*", name));
}

export function readXml(source) {
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (elements(document, "parsererror").length) throw new Error("Invalid XML.");
  return document;
}

export function archivePath(base, reference) {
  const origin = "https://archive.invalid";
  const path = new URL(reference, `${origin}/${base}`);
  if (path.origin !== origin) throw new Error("External archive reference.");
  return decodeURIComponent(path.pathname.slice(1));
}

export function markdownTable(rows, rightAligned) {
  if (!rows.length) return "";
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (!width) return "";
  if (rows.length * width > 250_000) {
    throw conversionError("This table is too large to convert in the browser. Split it and try again.");
  }
  const line = (row) => "| " + Array.from({ length: width }, (_, index) => String(row[index] ?? "")
    .replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, "<br>")).join(" | ") + " |";
  const divider = rightAligned
    ? "|" + Array.from({ length: width }, (_, i) => rightAligned[i] ? "---:" : "---").join("|") + "|"
    : line(Array(width).fill("---"));
  return [line(rows[0]), divider, ...rows.slice(1).map(line)].join("\n");
}

export async function htmlToMarkdown(html) {
  const [{ default: Turndown }, { gfm }] = await Promise.all([
    import("turndown"), import("turndown-plugin-gfm"),
  ]);
  // Template contents are inert, so uploaded HTML cannot run or fetch images.
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll("script,style,title,iframe,object,embed")) {
    element.remove();
  }
  for (const image of template.content.querySelectorAll("img")) {
    image.replaceWith(image.getAttribute("alt") || "");
  }
  return new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced" }).use(gfm).turndown(template.content);
}
