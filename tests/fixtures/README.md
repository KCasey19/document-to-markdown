# Conversion fixtures

Each `sample.*` file exercises one accepted extension. The fixtures contain
public test material or synthetic data.

`encrypted.pdf` is a synthetic one-page PDF with the opening password
`fixture-only`. The upload test submits it without the password.

`sample.docx`, `sample.epub`, `sample.pdf`, and `sample.xls` come from
the corresponding `test.*` files in Microsoft's
[MarkItDown test fixtures](https://github.com/microsoft/markitdown/tree/main/packages/markitdown/tests/test_files).
`sample.msg` comes from `test_outlook_msg.msg` in the same directory.
See [Microsoft's MIT license](LICENSE-MarkItDown.txt) for these fixtures.

The remaining fixtures were generated for this suite. The audio clips
contain a short sine tone, the MP4 contains a solid-color video, and the
images contain a short receipt. The media checks assert metadata output
and verify the recognized receipt text for each image extension.
