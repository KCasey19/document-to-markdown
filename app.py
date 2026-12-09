from io import BytesIO
from pathlib import Path

from flask import Flask, jsonify, request
from markitdown import MarkItDown, StreamInfo
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.utils import secure_filename

app = Flask(__name__, static_url_path="/static")
MAX_FILE_SIZE = 25 * 1024 * 1024
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE + 64 * 1024
SUPPORTED = (".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".csv", ".txt", ".html", ".htm")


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

    try:
        result = MarkItDown(enable_plugins=False).convert_stream(
            BytesIO(uploaded.read()), stream_info=StreamInfo(extension=extension)
        )
    except Exception:
        app.logger.exception("MarkItDown conversion failed for %s", extension)
        return jsonify(error="Could not read this file. Check that it opens and is not password protected."), 422

    if not result.markdown.strip():
        return jsonify(error="No text could be extracted. A scanned PDF may need OCR first."), 422

    output = secure_filename(Path(filename).stem) or "document"
    response = jsonify(markdown=result.markdown, filename=f"{output}.md")
    response.headers["Cache-Control"] = "no-store"
    return response
