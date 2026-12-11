# Document to Markdown

A small web app for converting documents with Microsoft MarkItDown.

[Markdown Converter Link](https://document-to-markdown.onrender.com/)

## Browser edition

The [browser edition](browser/) converts PDFs and JPEG or PNG photos to Markdown on the device. It uses PDF.js and Tesseract.js and is packaged for GitHub Pages. The MarkItDown server edition below supports all 28 upload extensions.

## Run locally

Requires Python 3.10 or newer.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
waitress-serve --listen=127.0.0.1:3000 app:app
```

On Windows, activate the environment with `.venv\Scripts\activate`.

Open http://localhost:3000 and choose or drop a document. The page converts and saves the Markdown automatically. Dark mode is the default. Use the theme button to switch modes.

When the browser allows a native save dialog from the upload interaction, choose a folder there. To get a folder prompt for regular downloads too, enable the option to ask where to save each download in your browser settings.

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
