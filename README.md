# Document to Markdown

A small web app for converting documents with Microsoft MarkItDown.

[Markdown Converter Link](https://document-to-markdown.onrender.com/)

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
| Image metadata | `.jpg`, `.jpeg`, `.png` |
| Audio and MP4 metadata | `.wav`, `.mp3`, `.m4a`, `.mp4` |

Install ExifTool for image and audio metadata when running locally. The Docker image includes it. Conversion runs on the app server. This upload tool extracts embedded metadata from media. Image captioning, speech transcription, YouTube links, and Azure integrations require separate setup. Install Tesseract with English language data for scanned PDFs when running locally. The Docker image includes it. OCR runs on the server for pages without selectable text, up to 10 scanned pages per PDF. In mixed PDFs, text recovered by OCR appears after the regular text, labeled by page.
