import { elements, htmlToMarkdown, markdownTable, readText, readXml } from "./format-helpers.js";

export async function convertCsv(file) {
  const { default: Papa } = await import("papaparse");
  const text = await readText(file);
  const { data } = Papa.parse(text, { delimiter: ",", skipEmptyLines: true });
  return markdownTable(data);
}

export async function convertHtml(file) {
  return htmlToMarkdown(await readText(file));
}

export async function convertFeedOrXml(file, extension) {
  const source = await readText(file);
  let root;
  try {
    root = readXml(source).documentElement;
  } catch (error) {
    if (extension === ".xml") return source;
    throw error;
  }

  const atom = root.localName === "feed";
  if (!atom && !["rss", "RDF"].includes(root.localName)) return source;
  const title = elements(root, "title")[0]?.textContent.trim();
  const sections = title ? [`# ${title}`] : [];
  for (const entry of elements(root, atom ? "entry" : "item")) {
    const title = elements(entry, "title")[0]?.textContent.trim();
    const summary = elements(entry, atom ? "summary" : "description")[0]?.textContent
      || elements(entry, "content")[0]?.textContent;
    const body = summary ? await htmlToMarkdown(summary) : "";
    sections.push([title && `## ${title}`, body].filter(Boolean).join("\n\n"));
  }
  return sections.join("\n\n");
}

export async function convertNotebook(file) {
  const notebook = JSON.parse(await readText(file));
  const language = String(notebook.metadata?.language_info?.name || notebook.metadata?.kernelspec?.language || "")
    .replace(/[^\w+#.-]/g, "");
  return notebook.cells.map((cell) => {
    const source = Array.isArray(cell.source) ? cell.source.join("") : String(cell.source ?? "");
    if (!source.trim() || cell.cell_type !== "code") return source.trim();
    const runs = source.match(/`+/g) || [];
    const fence = "`".repeat(Math.max(2, ...runs.map(run => run.length)) + 1);
    return `${fence}${language}\n${source.trimEnd()}\n${fence}`;
  }).filter(Boolean).join("\n\n");
}
