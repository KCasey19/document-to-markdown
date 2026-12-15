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

initializeConverter(convertDocument, convertMarkdownToPdf);
