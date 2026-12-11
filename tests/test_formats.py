import json
import re
import unittest
from pathlib import Path

from app import SUPPORTED, app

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
