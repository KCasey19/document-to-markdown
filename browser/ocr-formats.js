import { readPdfPage, formatPdfPages } from "./pdf-markdown.js";
import { conversionError } from "./format-helpers.js";
import { readPhotoMetadata } from "./media-formats.js";

const engines = new URL("./engines/", document.baseURI);
const maxScannedPages = 10;
const maxImageSide = 2400;
const maxImagePixels = 32_000_000;

function createCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

async function startOcr() {
  const { createWorker } = await import("tesseract.js");
  const assets = new URL("ocr/", engines).href;
  return new Promise((resolve, reject) => {
    createWorker("eng", 1, {
      workerPath: `${assets}worker.min.js`,
      corePath: assets,
      langPath: assets,
      workerBlobURL: false,
      errorHandler: reject,
    }).then(resolve, reject);
  });
}

async function recognize(worker, canvas) {
  const results = [];
  for (const languages of ["eng", "chi_tra+eng", "chi_sim+eng", "jpn+eng"]) {
    await worker.reinitialize(languages);
    const { data } = await worker.recognize(canvas);
    const text = data.text.trim();
    results.push({ text, confidence: text ? data.confidence : -Infinity });
  }

  const [english, traditionalChinese, simplifiedChinese, japanese] = results;
  // The Simplified model can substitute simplified forms for traditional glyphs.
  // Prefer the Traditional model when it finds Han text and the two scores are close.
  const traditionalMargin = /\p{Script=Han}/u.test(traditionalChinese.text) ? 7 : 0;
  const chinese = traditionalChinese.confidence + traditionalMargin >= simplifiedChinese.confidence
    ? traditionalChinese
    : simplifiedChinese;
  return [english, chinese, japanese].sort((a, b) => b.confidence - a.confidence)[0].text;
}

export async function convertPhoto(file, onStatus) {
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw conversionError("Could not open this photo. Choose a readable JPEG or PNG image.");
  }

  let canvas;
  let metadata;
  try {
    if (image.width * image.height > maxImagePixels) {
      throw conversionError("Resize this photo to 32 megapixels or less and try again.");
    }
    metadata = await readPhotoMetadata(file, image.width, image.height);
    const scale = Math.min(1, maxImageSide / Math.max(image.width, image.height));
    canvas = createCanvas(image.width * scale, image.height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }

  let worker;
  try {
    onStatus("Loading multilingual OCR…");
    worker = await startOcr();
    onStatus("Reading text from your photo…");
    const text = await recognize(worker, canvas);
    return text ? `${metadata}\n\n## Text from photo\n\n${text}` : metadata;
  } finally {
    canvas.width = 0;
    await worker?.terminate();
  }
}

export async function convertPdf(file, onStatus) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfAssets = new URL("pdf/", engines).href;
  pdfjs.GlobalWorkerOptions.workerSrc = `${pdfAssets}pdf.worker.min.mjs`;
  const loadingTask = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: `${pdfAssets}cmaps/`,
    standardFontDataUrl: `${pdfAssets}standard_fonts/`,
    wasmUrl: `${pdfAssets}wasm/`,
    isEvalSupported: false,
    stopAtErrors: true,
    maxImageSize: maxImagePixels,
  });

  let worker;
  try {
    const pdf = await loadingTask.promise;
    const sections = [];
    let scannedCount = 0;

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      onStatus(`Reading PDF page ${pageNumber} of ${pdf.numPages}…`);
      const page = await pdf.getPage(pageNumber);
      try {
        const section = await readPdfPage(page);
        if (section.blocks.length) {
          sections.push(section);
          continue;
        }
        scannedCount++;
        if (scannedCount > maxScannedPages) {
          throw conversionError("Split this PDF into files with up to 10 scanned pages each.");
        }
        if (!worker) {
          onStatus("Loading multilingual OCR…");
          worker = await startOcr();
        }
        onStatus(`Reading scanned page ${pageNumber} of ${pdf.numPages}…`);
        const size = page.getViewport({ scale: 1 });
        const scale = Math.min(200 / 72, maxImageSide / Math.max(size.width, size.height));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(viewport.width, viewport.height);
        try {
          await page.render({ canvas, viewport, background: "#fff" }).promise;
          const scannedText = await recognize(worker, canvas);
          sections.push({
            number: pageNumber, scanned: true, source: scannedText,
            blocks: scannedText ? [{ text: scannedText }] : [],
          });
        } finally {
          canvas.width = 0;
        }
      } finally {
        page.cleanup();
      }
    }

    const result = formatPdfPages(sections);
    if (!result.markdown.trim()) {
      throw conversionError("No text was found in this PDF. Try a clearer scan.");
    }
    return result;
  } catch (error) {
    if (error.name === "PasswordException") {
      throw conversionError("This PDF is password protected. Open it, save an unlocked copy, and try again.");
    }
    throw error;
  } finally {
    try {
      await worker?.terminate();
    } finally {
      await loadingTask.destroy();
    }
  }
}
