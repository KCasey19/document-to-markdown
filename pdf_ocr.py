"""Read image-only PDF pages with the server's Tesseract installation."""

from contextlib import closing
from io import BytesIO
from subprocess import CalledProcessError, TimeoutExpired, run
from threading import Lock
from time import monotonic

import pypdfium2 as pdfium

MAX_SCAN_PAGES = 10
OCR_TIMEOUT = 45
# PDFium does not support concurrent calls from Python threads.
_pdfium_lock = Lock()


class PdfOcrError(Exception):
    pass


def read_scanned_pages(data):
    sections = []
    scanned_pages = 0
    deadline = monotonic() + OCR_TIMEOUT

    with _pdfium_lock, closing(pdfium.PdfDocument(data)) as document:
        for index in range(len(document)):
            with closing(document[index]) as page:
                with closing(page.get_textpage()) as text_page:
                    if text_page.get_text_range().strip():
                        continue

                scanned_pages += 1
                if scanned_pages > MAX_SCAN_PAGES:
                    raise PdfOcrError("OCR supports up to 10 scanned pages per PDF. Split the PDF and try again.")
                if monotonic() >= deadline:
                    raise PdfOcrError("OCR timed out. Split the PDF into smaller files and try again.")

                width, height = page.get_size()
                scale = min(200 / 72, 2200 / max(width, height))
                with closing(page.render(scale=scale, grayscale=True)) as bitmap:
                    with bitmap.to_pil() as image, BytesIO() as png:
                        image.save(png, format="PNG")
                        image_bytes = png.getvalue()

            try:
                result = run(
                    ["tesseract", "stdin", "stdout", "-l", "eng"],
                    input=image_bytes,
                    capture_output=True,
                    check=True,
                    timeout=max(0.1, deadline - monotonic()),
                    env={"OMP_THREAD_LIMIT": "1"},
                )
            except TimeoutExpired as error:
                raise PdfOcrError("OCR timed out. Split the PDF into smaller files and try again.") from error
            except (FileNotFoundError, CalledProcessError) as error:
                raise PdfOcrError("PDF OCR is unavailable. Check that Tesseract and its English language data are installed.") from error

            text = result.stdout.decode("utf-8", errors="replace").strip()
            if text:
                sections.append(f"## Scanned page {index + 1}\n\n{text}")

    return "\n\n".join(sections)
