import re
import unittest
from pathlib import Path

from app import SUPPORTED, app

FIXTURES = Path(__file__).parent / "fixtures"
EXPECTED_MARKDOWN = {
    ".atom": ("# Fixture Atom Feed", "## Fixture Atom Entry"),
    ".csv": ("| Item | Quantity |", "| Apples | 4 |"),
    ".docx": ("AutoGen: Enabling Next-Gen LLM Applications",),
    ".epub": ("**Title:** Test EPUB Document", "**Authors:** Test Author"),
    ".htm": ("# Fixture HTM Heading",),
    ".html": ("# Fixture HTML Heading", "Fixture HTML Body"),
    ".ipynb": ("# Fixture Notebook Heading",),
    ".jpeg": ("ImageSize: 800x220", "## Text from photo", "Coffee Shop", "Total: $9.00"),
    ".jpg": ("ImageSize: 800x220", "## Text from photo", "Coffee Shop", "Total: $9.00"),
    ".json": ('"fixture": "Fixture JSON Value"',),
    ".jsonl": ('"fixture": "Fixture JSON Lines Value"', '"fixture": "Second line"'),
    ".m4a": ("Title: Fixture m4a",),
    ".markdown": ("# Fixture Long Markdown Heading",),
    ".md": ("# Fixture Markdown Heading",),
    ".mp3": ("Title: Fixture mp3",),
    ".mp4": ("Title: Fixture mp4",),
    ".msg": ("# Email Message", "**From:** test.sender@example.com"),
    ".pdf": ("Introduction", "Large language models"),
    ".png": ("ImageSize: 800x220", "## Text from photo", "Coffee Shop", "Total: $9.00"),
    ".pptx": ("# Fixture Slide Heading",),
    ".rss": ("# Fixture RSS Feed", "## Fixture RSS Entry"),
    ".text": ("Fixture .text content",),
    ".txt": ("Fixture plain text",),
    ".wav": ("NumChannels: 1", "SampleRate: 16000"),
    ".xls": ("## Sheet1", "| Alpha | Beta | Gamma | Delta |"),
    ".xlsx": ("## Fixture Sheet", "| Oranges | 8 |"),
    ".xml": ("<root>Fixture XML Value</root>",),
    ".zip": ("## File: inside.txt", "Fixture text inside ZIP"),
}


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
