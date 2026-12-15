# Browser converter

The GitHub Pages edition processes [28 supported file types](../README.md#supported-uploads)
on the device. Select or drop a `.md` or `.markdown` file to create a PDF.
To use your browser’s own Save As window for each drop, enable “Ask where to save each file” in browser download settings, then check **Use my browser’s download settings** on the converter. The site remembers this choice. With browser prompts off, this mode downloads directly to the default folder.

By default, choose a destination when prompted. If a drop cannot open the native save
dialog, select the filename in the prompt to retry. Browsers without a
save picker offer system sharing or the link’s “Save link as…” menu.
Other uploads produce Markdown, including ZIP archives containing Markdown files.

PDF export uses Marked and pdfmake to lay out selectable text, headings,
lists, links, quotes, code and tables on A4 pages. Image references use
their alt text so conversion works without fetching external content.
Raw HTML is treated as text.

Audio and MP4 conversion extracts metadata. Photo conversion extracts text and
metadata, and mixed PDFs keep their page order and label scanned pages.
Document layout can differ from the Python MarkItDown edition.

The first OCR conversion may take longer while the browser downloads the
multilingual recognition models and WebAssembly engine. GitHub Pages serves those
assets from the same origin. Conversion does not upload files. The app
accepts files up to 25 MB, photos up to 32 megapixels, and up to 10 scanned
pages per PDF. OCR automatically chooses a recognition model for each photo
or scanned page. It supports English alongside Traditional Chinese, Simplified
Chinese, or Japanese on the same page. For selectable PDFs, the converter uses accessibility tags to recover headings,
lists and table cells, then uses text positions to join wrapped lines and
identify repeated centered titles. Complex layouts and missing tags can
affect the result. Scanned pages use OCR and retain page labels.

## Develop and test

Use Node.js 24 or newer.

```sh
npm ci
npm run build
npm run preview
```

Run `npx playwright install chromium webkit` once, then `npm test` after building.
The browser tests use a GitHub Pages-style URL and check one fixture per
supported extension, project-relative assets, and local PDF and Markdown saves with explicit destination selection.

## Publish

Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
The **Browser converter and GitHub Pages** workflow builds, tests, and
publishes the static site from `main`. It can also be run manually from the
Actions tab after Pages is enabled.
