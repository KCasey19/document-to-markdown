# Document to Markdown

[Open the browser converter](https://kcasey19.github.io/document-to-markdown/)

The [browser edition](browser/) accepts 28 file extensions. Upload a Markdown file (`.md` or `.markdown`) to create a PDF. Other files convert to Markdown. Both conversions run on your device. PDF.js and Tesseract.js provide PDF extraction and automatic OCR in English, Traditional Chinese, Simplified Chinese, and Japanese.

For PDF uploads, the browser reconstructs headings, paragraphs and nested lists, filters repeated page headers and footers, and [flags pages to review](browser/README.md#pdf-layout-and-text-checks). The downloaded Markdown stays free of diagnostic messages.

The [MarkItDown server edition](https://document-to-markdown.onrender.com/) is also available.

## Run the server edition locally

Requires Python 3.10 or newer.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
waitress-serve --listen=127.0.0.1:3000 app:app
```

On Windows, activate the environment with `.venv\Scripts\activate`.

Open http://localhost:3000 and choose or drop a document. The page converts and saves the Markdown after you choose a save location. Dark mode is the default. Use the theme button to switch modes.

Saving requires the native save dialog. If the browser blocks the dialog or you cancel it, the app skips the download.

## Supported uploads

Uploads are limited to 25 MB.

| Format | Extensions |
| --- | --- |
| PDF and Office | `.pdf`, `.docx`, `.pptx`, `.xlsx`, `.xls` |
| Outlook and ebooks | `.msg`, `.epub` |
| Archives | `.zip` |
| Web pages and feeds | `.html`, `.htm`, `.xml`, `.rss`, `.atom` |
| Text and data | `.csv`, `.txt`, `.text`, `.md`, `.markdown`, `.json`, `.jsonl` |
| Jupyter notebooks | `.ipynb` |
| Image OCR and metadata | `.jpg`, `.jpeg`, `.png` |
| Audio and MP4 metadata | `.wav`, `.mp3`, `.m4a`, `.mp4` |

Install ExifTool for image and audio metadata when running locally. The Docker image includes it. Conversion runs on the app server. This upload tool extracts embedded metadata from media. Image captioning, speech transcription, YouTube links, and Azure integrations require separate setup. Install Tesseract with English language data for scanned PDFs and photos when running locally. The Docker image includes it. OCR runs on the server for pages without selectable text, up to 10 scanned pages per PDF. In mixed PDFs, text recovered by OCR appears after the regular text, labeled by page.

JPEG and PNG uploads, including photos taken with the phone's camera, automatically include any recognized English text under **Text from photo**. The app also keeps the image metadata. Photo OCR supports images up to 32 megapixels.

## Format tests

GitHub Actions runs the format suite on pull requests and pushes to `main`.
The suite checks that each accepted extension has a fixture and that uploads
return the expected Markdown content and filename.

Run the same suite locally with Docker:

```sh
docker build --tag document-to-markdown:test .
docker run --rm \
  --mount "type=bind,src=${PWD}/tests,dst=/app/tests,readonly" \
  document-to-markdown:test python -m unittest discover -s tests -v
```
