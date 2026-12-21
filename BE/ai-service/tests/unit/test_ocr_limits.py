"""Synthetic metadata and tiny document tests; OCR and providers are mocked."""
import gc
import struct
from unittest.mock import MagicMock, patch

import pymupdf
import pytest

from app.core import document_extractor as de
from app.modules.cv_screening.extractor import CvExtractor


def extract(data=b"%PDF-fixture", **kwargs):
    return de.extract_document_text(data, max_pages=10, ocr_max_pages=5,
                                    min_text_chars=1, **kwargs)


def fake_doc(sizes, texts=None):
    doc = MagicMock()
    doc.page_count = len(sizes)
    doc.__enter__.return_value = doc
    pages = []
    for i, (width, height) in enumerate(sizes):
        page = MagicMock()
        page.rect.width, page.rect.height = width, height
        page.get_text.return_value = texts[i] if texts else ""
        pages.append(page)
    doc.__getitem__.side_effect = pages.__getitem__
    return doc, pages


@pytest.mark.parametrize("size", [(0, 1), (-1, 1), (float("inf"), 1), (float("nan"), 1), (12000001, 1)])
def test_invalid_dimensions(size):
    with pytest.raises(de.ProcessingLimitError, match="PIXEL_LIMIT"):
        de._pixel_count(*size)


@pytest.mark.parametrize("fmt", ["png", "jpeg"])
def test_large_header_rejected_before_pixmap(fmt):
    if fmt == "png":
        data = de._PNG_MAGIC + b"\x00\x00\x00\x0dIHDR" + struct.pack(">II", 20000, 20000) + bytes(9)
    else:
        data = b"\xff\xd8\xff\xc0" + struct.pack(">HBHHB", 8, 8, 20000, 20000, 0)
    with patch.object(de.pymupdf, "Pixmap") as pix:
        result = extract(data)
    assert result.unreadable_reason == "PIXEL_LIMIT"
    pix.assert_not_called()


@pytest.mark.parametrize("data", [de._PNG_MAGIC, b"\xff\xd8\xff", b"\xff\xd8\xff\xc0\x00\x01"])
def test_bad_headers_never_decode(data):
    with patch.object(de.pymupdf, "Pixmap") as pix:
        assert extract(data).unreadable_reason == "CORRUPT_IMAGE"
    pix.assert_not_called()


@pytest.mark.parametrize("sizes,reason", [([(10000, 10000)], "PIXEL_LIMIT"),
    ([(100, 100)] * 6, "OCR_PAGE_LIMIT"), ([(100, 100)] * 11, "PAGE_LIMIT")])
def test_pdf_guard_before_render(sizes, reason):
    doc, pages = fake_doc(sizes)
    with patch.object(de.pymupdf, "open", return_value=doc):
        assert extract().unreadable_reason == reason
    for page in pages:
        page.get_pixmap.assert_not_called()


def test_total_pixels_rejected_before_first_render():
    doc, pages = fake_doc([(100, 100)] * 3)
    with patch.object(de.pymupdf, "open", return_value=doc), patch.object(de, "_MAX_TOTAL_PIXELS", 200000):
        assert extract().unreadable_reason == "PIXEL_TOTAL_LIMIT"
    for page in pages:
        page.get_pixmap.assert_not_called()


def test_pixmaps_are_consumed_one_at_a_time():
    doc, pages = fake_doc([(100, 100)] * 3)
    live = []
    class Pix:
        width = height = 100
        def __init__(self):
            assert not live
            live.append(1)
        def __del__(self):
            live.pop()
    for page in pages:
        page.get_pixmap.side_effect = lambda **kwargs: Pix()
    def ocr(pixmaps):
        assert not isinstance(pixmaps, list)
        return de.ocr_pixmaps(pixmaps, min_text_chars=1,
            resolve_tessdata_fn=lambda: "fixture", select_language_fn=lambda *_: "eng",
            ocr_pixmap_fn=lambda *_: "text")
    with patch.object(de.pymupdf, "open", return_value=doc), patch.object(de.settings, "OCR_ENABLED", True):
        result = extract(ocr_pixmaps_fn=ocr)
    gc.collect()
    assert result.ok and result.text == "text\ntext\ntext"
    assert not live


def test_text_budget_stops_before_next_page():
    doc, pages = fake_doc([(100, 100)] * 2, ["abcd", "unused"])
    with patch.object(de.pymupdf, "open", return_value=doc), patch.object(de, "_MAX_EXTRACTED_CHARS", 3):
        assert extract().unreadable_reason == "TEXT_LIMIT"
    pages[1].get_text.assert_not_called()


def test_ocr_text_budget_stops_generator():
    consumed = []
    def pages():
        for i in range(3):
            consumed.append(i)
            yield object()
    with patch.object(de, "_MAX_EXTRACTED_CHARS", 3), patch.object(de.settings, "OCR_ENABLED", True):
        text, reason = de.ocr_pixmaps(pages(), resolve_tessdata_fn=lambda: "fixture",
            select_language_fn=lambda *_: "eng", ocr_pixmap_fn=lambda *_: "abcd")
    assert text is None and reason == "TEXT_LIMIT" and consumed == [0]


def test_small_pdf_real_render_mock_ocr():
    with pymupdf.open() as doc:
        doc.new_page(width=72, height=72)
        data = doc.tobytes()
    def ocr(pages):
        return " ".join("fixture" for _ in pages), None
    result = extract(data, ocr_pixmaps_fn=ocr)
    assert result.ok and result.is_ocr and result.text == "fixture"


def test_cv_rejects_partial_extraction_before_provider():
    partial = de.ExtractedDocumentText(ok=True, kind="pdf", text="partial", truncated=True)
    with patch("app.modules.cv_screening.extractor.extract_document_text", return_value=partial), \
         patch.object(CvExtractor, "_extract_from_text") as provider:
        result = CvExtractor.extract(b"fixture", "CV")
    assert result.unreadable_reason == "TEXT_LIMIT"
    provider.assert_not_called()


def test_chat_rejects_partial_pdf_before_generation():
    import base64
    from types import SimpleNamespace
    from fastapi import HTTPException
    from app.modules.rag.query import attachment_processor as processor
    item = SimpleNamespace(content_base64=base64.b64encode(b"fixture").decode(), file_name="fixture.pdf")
    partial = de.ExtractedDocumentText(ok=True, kind="pdf", text="partial", truncated=True)
    with patch.object(processor, "extract_document_text", return_value=partial), pytest.raises(HTTPException) as error:
        processor.process_chat_attachments([item])
    assert error.value.status_code == 422


def test_png_small_real_decode_mock_ocr():
    with pymupdf.open() as doc:
        page = doc.new_page(width=72, height=72)
        data = page.get_pixmap().tobytes("png")
    result = extract(data, ocr_pixmaps_fn=lambda _: ("fixture", None))
    assert result.ok and result.is_image


def test_duplicate_jpeg_frame_headers_rejected_before_decode():
    frame = b"\xff\xc0" + struct.pack(">HBHHB", 8, 8, 10, 10, 0)
    data = b"\xff\xd8" + frame + frame + b"\xff\xda"
    with patch.object(de.pymupdf, "Pixmap") as pix:
        assert extract(data).unreadable_reason == "CORRUPT_IMAGE"
    pix.assert_not_called()


def test_pixel_scaling_overflow_is_fixed_error():
    with pytest.raises(de.ProcessingLimitError, match="PIXEL_LIMIT"):
        de._pixel_count(1e308, 1, 10)
