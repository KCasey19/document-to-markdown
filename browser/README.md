# Browser converter

This edition runs on GitHub Pages. It converts PDF, JPG, JPEG, and PNG files
on the device with PDF.js and Tesseract.js. It downloads English OCR results
as Markdown and reads selectable PDF text directly. Mixed PDFs keep their
page order and label scanned pages.

The first OCR conversion may take longer while the browser downloads the
English recognition model and WebAssembly engine. GitHub Pages serves those
assets from the same origin. Conversion does not upload files. The app
accepts files up to 25 MB, photos up to 32 megapixels, and up to 10 scanned
pages per PDF.

## Develop and test

Use Node.js 24 or newer.

```sh
npm ci
npm run build
npm run preview
```

Run `npx playwright install chromium webkit` once, then `npm test` after building.
The browser tests use a GitHub Pages-style URL and check local OCR, PDF
extraction, project-relative assets, and Markdown downloads.

## Publish

Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
The **Browser converter and GitHub Pages** workflow builds, tests, and
publishes the static site from `main`. It can also be run manually from the
Actions tab after Pages is enabled.
