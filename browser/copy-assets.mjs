import { copyFile, cp, mkdir } from "node:fs/promises";

const modules = new URL("./node_modules/", import.meta.url);
const output = new URL("./dist/engines/", import.meta.url);
const ocr = new URL("ocr/", output);
const pdf = new URL("pdf/", output);

await Promise.all([mkdir(ocr, { recursive: true }), mkdir(pdf, { recursive: true })]);

const assets = {
  "tesseract.js/LICENSE.md": "ocr/Tesseract.js-LICENSE.md",
  "tesseract.js/dist/worker.min.js": "ocr/worker.min.js",
  "tesseract.js/dist/worker.min.js.LICENSE.txt": "ocr/worker.min.js.LICENSE.txt",
  "tesseract.js-core/LICENSE": "ocr/LICENSE",
  "tesseract.js-core/tesseract-core-lstm.wasm.js": "ocr/tesseract-core-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js": "ocr/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js": "ocr/tesseract-core-relaxedsimd-lstm.wasm.js",
  "pdfjs-dist/LICENSE": "pdf/LICENSE",
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs": "pdf/pdf.worker.min.mjs",
};

for (const language of ["eng", "chi_tra", "chi_sim", "jpn"]) {
  const source = `@tesseract.js-data/${language}`;
  assets[`${source}/4.0.0_best_int/${language}.traineddata.gz`] = `ocr/${language}.traineddata.gz`;
  assets[`${source}/README.md`] = `ocr/${language}-language-data-README.md`;
}

await Promise.all([
  ...Object.entries(assets).map(([source, target]) => copyFile(
    new URL(source, modules), new URL(target, output)
  )),
  ...["cmaps", "standard_fonts", "wasm"].map(directory => cp(
    new URL(`pdfjs-dist/${directory}`, modules), new URL(directory, pdf), { recursive: true }
  )),
]);
