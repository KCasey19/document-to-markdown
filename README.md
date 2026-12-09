# Document to Markdown

A small web app for converting documents with Microsoft MarkItDown.

[Document Converter Link](https://document-to-markdown.onrender.com/)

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

The app accepts PDF, DOCX, PPTX, XLSX, XLS, CSV, TXT, and HTML files up to 25 MB. Conversion runs on the app server. Image-only PDFs may require OCR before upload.
