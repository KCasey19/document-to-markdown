import json
import re
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from app import MAX_FILE_SIZE, SUPPORTED, app

FIXTURES = Path(__file__).parent / "fixtures"
EXPECTED_MARKDOWN = json.loads((FIXTURES / "expected-markdown.json").read_text(encoding="utf-8"))


class FormatTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_fixtures_and_upload_page_match_supported_formats(self):
        self.assertCountEqual(SUPPORTED, EXPECTED_MARKDOWN)
        self.assertCountEqual(
            (fixture.suffix for fixture in FIXTURES.glob("sample.*")), SUPPORTED
        )
        with self.client.get("/") as response:
            self.assertEqual(response.status_code, 200)
            html = response.get_data(as_text=True)
        picker_extensions = re.search(r'accept="([^"]+)"', html).group(1).split(",")
        self.assertCountEqual(picker_extensions, SUPPORTED)

    def test_each_supported_upload_returns_expected_markdown(self):
        for extension, expected in EXPECTED_MARKDOWN.items():
            with self.subTest(extension=extension):
                fixture = FIXTURES / f"sample{extension}"
                with fixture.open("rb") as source:
                    response = self.client.post(
                        "/convert", data={"file": (source, fixture.name)}
                    )

                self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
                result = response.get_json()
                self.assertEqual(result["filename"], "sample.md")
                for snippet in expected:
                    self.assertIn(snippet, result["markdown"])


class UploadErrorTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def assert_upload_error(self, filename, content, status, message):
        response = self.client.post("/convert", data={"file": (BytesIO(content), filename)})
        with response, response.request.input_stream:
            self.assertEqual(response.status_code, status)
            self.assertEqual(response.get_json(), {"error": message})

    def test_empty_file(self):
        self.assert_upload_error("empty.txt", b"", 400, "This file is empty. Choose another file.")

    def test_file_one_byte_over_limit(self):
        # The multipart request still fits under Flask's separate request limit.
        self.assert_upload_error(
            "large.txt", b"x" * (MAX_FILE_SIZE + 1), 413, "Choose a file that is 25 MB or smaller."
        )

    @patch.dict(app.config, MAX_CONTENT_LENGTH=1024)
    def test_request_over_limit(self):
        # Only the multipart request exceeds its limit. The file itself is valid.
        self.assert_upload_error(
            "small.txt", b"x" * 1024, 413,
            "Choose a file that is 25 MB or smaller.",
        )

    def test_unsupported_extension(self):
        self.assert_upload_error("data.bin", b"example", 415, "Choose a supported file type.")

    def test_password_protected_pdf(self):
        with self.assertLogs(app.logger, level="ERROR"):
            self.assert_upload_error(
                "encrypted.pdf", (FIXTURES / "encrypted.pdf").read_bytes(), 422,
                "Could not read this file. Check that it opens and is not password protected.",
            )
