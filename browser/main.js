import "../static/style.css";
import { initializeConverter } from "../static/converter-ui.js";
import { convertDocument } from "./convert.js";
import { conversionError } from "./format-helpers.js";

async function convertMarkdownToPdf(markdown, onStatus) {
  onStatus("Creating your PDF…");
  const worker = new Worker(new URL("./markdown-pdf.worker.js", import.meta.url), { type: "module" });
  try {
    return await new Promise((resolve, reject) => {
      const failed = () => reject(conversionError("Could not create the PDF. Check the Markdown or try a smaller file."));
      worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : failed();
      worker.onerror = failed;
      worker.postMessage({ markdown, fonts: new URL("./engines/pdf/", document.baseURI).href });
    });
  } finally {
    worker.terminate();
  }
}

function showPdfCheck(check) {
  const panel = document.querySelector("#pdf-check");
  panel.hidden = !check;
  if (!check) return;

  const pageLabel = n => n === 1 ? "page" : "pages";
  const summary = [`Text on ${check.withText} of ${check.total} ${pageLabel(check.total)}`];
  if (check.scanned) summary.push(`OCR on ${check.scanned} ${pageLabel(check.scanned)}`);
  if (check.removed) summary.push(`${check.removed} repeated margin ${check.removed === 1 ? "line" : "lines"} removed`);
  document.querySelector("#check-summary").textContent = summary.join(" · ");

  const warnings = [];
  if (check.empty.length) warnings.push(`No body text found on ${pageLabel(check.empty.length)} ${check.empty.join(", ")}.`);
  if (check.review.length) warnings.push(`Check ${pageLabel(check.review.length)} ${check.review.join(", ")} for missing or unreadable text.`);
  const warning = document.querySelector("#check-warning");
  warning.hidden = warnings.length === 0;
  warning.textContent = warnings.join(" ");
}

initializeConverter(async (...args) => {
  const result = await convertDocument(...args);
  showPdfCheck(result.pdfCheck);
  return result;
}, convertMarkdownToPdf);
