const engines = new URL("./engines/", document.baseURI);
const maxScannedPages = 10;
const maxImageSide = 2400;
const maxImagePixels = 32_000_000;

function conversionError(userMessage) {
  return Object.assign(new Error(userMessage), { userMessage });
}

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
  return (await worker.recognize(canvas)).data.text.trim();
}

async function convertPhoto(file, onStatus) {
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw conversionError("Could not open this photo. Choose a readable JPEG or PNG image.");
  }

  let canvas;
  try {
    if (image.width * image.height > maxImagePixels) {
      throw conversionError("Resize this photo to 32 megapixels or less and try again.");
    }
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
    onStatus("Loading English OCR…");
    worker = await startOcr();
    onStatus("Reading text from your photo…");
    const text = await recognize(worker, canvas);
    if (!text) throw conversionError("No text was recognized. Try a clearer photo of English text.");
    return `## Text from photo\n\n${text}`;
  } finally {
    canvas.width = 0;
    await worker?.terminate();
  }
}

async function convertPdf(file, onStatus) {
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
        const { items } = await page.getTextContent();
        const text = items.map(item => item.str ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        if (text) {
          sections.push(`## Page ${pageNumber}\n\n${text}`);
          continue;
        }
        scannedCount++;
        if (scannedCount > maxScannedPages) {
          throw conversionError("Split this PDF into files with up to 10 scanned pages each.");
        }
        if (!worker) {
          onStatus("Loading English OCR…");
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
          if (scannedText) sections.push(`## Scanned page ${pageNumber}\n\n${scannedText}`);
        } finally {
          canvas.width = 0;
        }
      } finally {
        page.cleanup();
      }
    }

    if (!sections.length) {
      throw conversionError("No text was found in this PDF. Try a clearer scan of English text.");
    }
    return sections.join("\n\n");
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

export async function convertDocument(file, extension, onStatus) {
  const markdown = extension === ".pdf"
    ? await convertPdf(file, onStatus)
    : await convertPhoto(file, onStatus);
  return { markdown };
}
