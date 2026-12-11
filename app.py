from io import BytesIO
from pathlib import Path

from flask import Flask, jsonify, request
from markitdown import ArchiveLimits, MarkItDown, StreamInfo
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.utils import secure_filename

from ocr import OcrError, read_photo, read_scanned_pages

app = Flask(__name__, static_url_path="/static")
MAX_FILE_SIZE = 25 * 1024 * 1024
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE + 64 * 1024
SUPPORTED = (
    ".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".msg", ".epub", ".zip",
    ".html", ".htm", ".csv", ".txt", ".text", ".md", ".markdown",
    ".json", ".jsonl", ".xml", ".rss", ".atom", ".ipynb",
    ".jpg", ".jpeg", ".png", ".wav", ".mp3", ".m4a", ".mp4",
)
ARCHIVE_LIMITS = ArchiveLimits(
    max_member_bytes=25 * 1024 * 1024,
    max_total_bytes=32 * 1024 * 1024,
    max_entries=1000,
    max_depth=4,
)


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.errorhandler(RequestEntityTooLarge)
def too_large(_error):
    return jsonify(error="Choose a file that is 25 MB or smaller."), 413


@app.post("/convert")
def convert():
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify(error="Choose a file to convert."), 400

    filename = uploaded.filename.replace("\\", "/").rsplit("/", 1)[-1]
    extension = Path(filename).suffix.lower()
    if extension not in SUPPORTED:
        return jsonify(error="Choose a supported file type."), 415

    size = uploaded.stream.seek(0, 2)
    if size > MAX_FILE_SIZE:
        return too_large(None)
    if size == 0:
        return jsonify(error="This file is empty. Choose another file."), 400
    uploaded.stream.seek(0)

    data = uploaded.read()
    try:
        result = MarkItDown(
            enable_plugins=False, archive_limits=ARCHIVE_LIMITS
        ).convert_stream(
            BytesIO(data),
            stream_info=StreamInfo(
                extension=extension,
                filename=filename,
                mimetype="text/xml" if extension in {".xml", ".rss", ".atom"} else None,
            ),
        )
    except Exception:
        app.logger.exception("MarkItDown conversion failed for %s", extension)
        return jsonify(error="Could not read this file. Check that it opens and is not password protected."), 422

    markdown = result.markdown
    if extension == ".pdf" or extension in {".jpg", ".jpeg", ".png"}:
        try:
            if extension == ".pdf":
                scanned_text = read_scanned_pages(data)
            else:
                photo_text = read_photo(data)
                scanned_text = f"## Text from photo\n\n{photo_text}" if photo_text else ""
        except OcrError as error:
            return jsonify(error=str(error)), 422
        except Exception:
            app.logger.exception("Could not process %s for OCR", extension)
            return jsonify(error="Could not read this file for OCR. Check that it opens and try again."), 422
        if scanned_text:
            markdown = "\n\n".join(part for part in (markdown.strip(), scanned_text) if part)

    if not markdown.strip():
        return jsonify(error="No text or supported metadata could be extracted."), 422

    output = secure_filename(Path(filename).stem) or "document"
    response = jsonify(markdown=markdown, filename=f"{output}.md")
    response.headers["Cache-Control"] = "no-store"
    return response
