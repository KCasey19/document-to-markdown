import "../static/style.css";
import { initializeConverter } from "../static/converter-ui.js";
import { convertDocument } from "./convert.js";

const ocrLanguage = document.querySelector("#ocr-language");
initializeConverter((file, extension, onStatus) =>
  convertDocument(file, extension, onStatus, ocrLanguage.value)
);
