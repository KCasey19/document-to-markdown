"""Read text from photos and image-only PDF pages with Tesseract."""

from contextlib import closing
from io import BytesIO
from os import environ
from subprocess import CalledProcessError, TimeoutExpired, run
from threading import Lock
from time import monotonic

import pypdfium2 as pdfium
from PIL import Image, ImageOps

MAX_SCAN_PAGES = 10
PDF_OCR_TIMEOUT = 45
PHOTO_OCR_TIMEOUT = 30
MAX_PHOTO_PIXELS = 32_000_000
PHOTO_SIZE = (2400, 2400)
# Serialize image processing and Tesseract on the small server.
# PDFium also requires serial access across Python threads.
_ocr_lock = Lock()


class OcrError(Exception):
    pass


def _read_image_text(image, timeout, timeout_message):
    with BytesIO() as png:
        image.save(png, format="PNG")
        image_bytes = png.getvalue()

    try:
        result = run(
            ["tesseract", "stdin", "stdout", "-l", "eng"],
            input=image_bytes,
            capture_output=True,
            check=True,
            timeout=timeout,
            env={**environ, "OMP_THREAD_LIMIT": "1"},
        )
    except TimeoutExpired as error:
        raise OcrError(timeout_message) from error
    except (FileNotFoundError, CalledProcessError) as error:
        raise OcrError("OCR is unavailable. Check that Tesseract and its English language data are installed.") from error

    return result.stdout.decode("utf-8", errors="replace").strip()


def read_photo(data):
    with _ocr_lock, Image.open(BytesIO(data), formats=("JPEG", "PNG")) as photo:
        if photo.width * photo.height > MAX_PHOTO_PIXELS:
            raise OcrError("This photo is too large for OCR. Resize it to 32 megapixels or less and try again.")

        photo.draft("RGB", PHOTO_SIZE)
        photo.thumbnail(PHOTO_SIZE)
        ImageOps.exif_transpose(photo, in_place=True)

        # Composite transparent PNG pixels over white so they read like paper.
        with photo.convert("RGBA") as foreground, Image.new("RGB", photo.size, "white") as background:
            background.paste(foreground, mask=foreground.getchannel("A"))
            return _read_image_text(
                background,
                PHOTO_OCR_TIMEOUT,
                "Photo OCR timed out. Crop or resize the photo and try again.",
            )


def read_scanned_pages(data):
    sections = []
    scanned_pages = 0
    deadline = monotonic() + PDF_OCR_TIMEOUT
    timeout_message = "OCR timed out. Split the PDF into smaller files and try again."

    with _ocr_lock, closing(pdfium.PdfDocument(data)) as document:
        for index in range(len(document)):
            with closing(document[index]) as page:
                with closing(page.get_textpage()) as text_page:
                    if text_page.get_text_range().strip():
                        continue

                scanned_pages += 1
                if scanned_pages > MAX_SCAN_PAGES:
                    raise OcrError("OCR supports up to 10 scanned pages per PDF. Split the PDF and try again.")
                if monotonic() >= deadline:
                    raise OcrError(timeout_message)

                width, height = page.get_size()
                scale = min(200 / 72, 2200 / max(width, height))
                with closing(page.render(scale=scale, grayscale=True)) as bitmap:
                    with bitmap.to_pil() as image:
                        text = _read_image_text(
                            image, max(0.1, deadline - monotonic()), timeout_message
                        )
            if text:
                sections.append(f"## Scanned page {index + 1}\n\n{text}")

    return "\n\n".join(sections)
