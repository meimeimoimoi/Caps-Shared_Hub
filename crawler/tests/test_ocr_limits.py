"""Bounded OCR tests using fake metadata, raster handles and local text fixtures."""
from unittest.mock import MagicMock, patch
import sys
import types
import pytest

from src import ocr, pdf_reader as storage


def run_pdf(sizes, *, text="fixture", **kwargs):
    pdf = MagicMock()
    pdf.__len__.return_value = len(sizes)
    pages = []
    images = []
    bitmaps = []
    for width, height in sizes:
        page = MagicMock()
        page.get_size.return_value = (width, height)
        bitmap = MagicMock()
        image = MagicMock()
        image.width = image.height = 100
        bitmap.to_pil.return_value = image
        page.render.return_value = bitmap
        pages.append(page); images.append(image); bitmaps.append(bitmap)
    pdf.__getitem__.side_effect = pages.__getitem__
    tess = types.SimpleNamespace(pytesseract=types.SimpleNamespace(tesseract_cmd=None),
                                 image_to_string=MagicMock(return_value=text))
    return pdf, pages, images, bitmaps, tess


def invoke(fixture, **kwargs):
    pdf, _, _, _, tess = fixture
    with patch.dict(sys.modules, {"pypdfium2": types.SimpleNamespace(PdfDocument=lambda _: pdf),
                                  "pytesseract": tess}), patch.object(ocr, "_tesseract_cmd", return_value="fixture"):
        return ocr.ocr_pdf("synthetic.pdf", **kwargs)


@pytest.mark.parametrize("size", [(0, 1), (-1, 1), (float("inf"), 1), (float("nan"), 1), (10000, 10000)])
def test_page_dimensions(size):
    with pytest.raises(ocr.ProcessingLimitError, match="PIXEL_LIMIT"):
        ocr.page_pixels(*size, 1)


def test_boundary_pixels():
    assert ocr.page_pixels(4000, 3000, 1) == 12000000
    with pytest.raises(ocr.ProcessingLimitError):
        ocr.page_pixels(4000.1, 3000, 1)


@pytest.mark.parametrize("count,limit", [(3, 2), (1, 0)])
def test_page_limit_no_render(count, limit):
    fixture = run_pdf([(100, 100)] * count)
    with pytest.raises(ocr.ProcessingLimitError, match="OCR_PAGE_LIMIT"):
        invoke(fixture, max_pages=limit)
    for page in fixture[1]:
        page.render.assert_not_called()
    fixture[0].close.assert_called_once()


def test_pixel_preflight_all_pages_before_any_render():
    fixture = run_pdf([(100, 100), (10000, 10000)])
    with pytest.raises(ocr.ProcessingLimitError, match="PIXEL_LIMIT"):
        invoke(fixture)
    for page in fixture[1]:
        page.render.assert_not_called()
    fixture[0].close.assert_called_once()


def test_total_budget_before_any_render():
    fixture = run_pdf([(100, 100)] * 2)
    with patch.object(ocr, "MAX_TOTAL_PIXELS", 200000), pytest.raises(ocr.ProcessingLimitError, match="PIXEL_TOTAL_LIMIT"):
        invoke(fixture)
    for page in fixture[1]:
        page.render.assert_not_called()


def test_pages_released_before_next_render():
    fixture = run_pdf([(100, 100)] * 2)
    pdf, pages, images, bitmaps, tess = fixture
    def second_render(**kwargs):
        images[0].close.assert_called_once()
        bitmaps[0].close.assert_called_once()
        return bitmaps[1]
    pages[1].render.side_effect = second_render
    assert invoke(fixture) == "fixture\nfixture"
    for image, bitmap in zip(images, bitmaps):
        image.close.assert_called_once(); bitmap.close.assert_called_once()
    pdf.close.assert_called_once()


@pytest.mark.parametrize("failure", ["text", "ocr", "image"])
def test_cleanup_on_errors(failure):
    fixture = run_pdf([(100, 100)])
    if failure == "ocr":
        fixture[4].image_to_string.side_effect = RuntimeError("fixture")
    if failure == "image":
        fixture[3][0].to_pil.side_effect = RuntimeError("fixture")
    with patch.object(ocr, "MAX_TEXT_CHARS", 1), pytest.raises((ocr.ProcessingLimitError, RuntimeError)):
        invoke(fixture)
    fixture[0].close.assert_called_once()
    fixture[3][0].close.assert_called_once()
    if failure != "image":
        fixture[2][0].close.assert_called_once()


@pytest.mark.parametrize("kind", ["pages", "text"])
def test_pdf_text_limit_not_swallowed_as_ocr_fallback(kind):
    pdf = MagicMock()
    pdf.__enter__.return_value = pdf
    page = MagicMock()
    page.extract_text.return_value = "too much text"
    pdf.pages = [page]
    with patch.object(storage.pdfplumber, "open", return_value=pdf), \
         patch.object(ocr, "MAX_TEXT_PAGES", 0 if kind == "pages" else 10), \
         patch.object(ocr, "MAX_TEXT_CHARS", 1), pytest.raises(ocr.ProcessingLimitError):
        storage.extract_text_from_pdf("synthetic.pdf")
    if kind == "text":
        page.close.assert_called_once()


def test_pixel_scaling_overflow_is_fixed_error():
    with pytest.raises(ocr.ProcessingLimitError, match="PIXEL_LIMIT"):
        ocr.page_pixels(1e308, 1, 10)


def test_existing_legal_sixty_page_budget_remains_supported():
    fixture = run_pdf([(595, 842)] * 60)
    assert len(invoke(fixture).splitlines()) == 60


def test_real_tiny_pdf_render_and_text_reader(tmp_path):
    import pypdfium2 as pdfium
    import pytesseract
    path = tmp_path / "synthetic.pdf"
    doc = pdfium.PdfDocument.new()
    try:
        page = doc.new_page(72, 72)
        page.close()
        doc.save(path)
    finally:
        doc.close()
    assert storage.extract_text_from_pdf(str(path)) == ("", True)
    with patch.object(ocr, "_tesseract_cmd", return_value="fixture"), \
         patch.object(pytesseract, "image_to_string", return_value="fixture") as recognize:
        assert ocr.ocr_pdf(str(path)) == "fixture"
    recognize.assert_called_once()
