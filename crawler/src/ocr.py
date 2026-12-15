"""
src/ocr.py
==========
OCR tiếng Việt cho PDF scan (không có text layer).

Văn bản trên vbpq.mof.gov.vn từ 2021 chỉ có PDF chụp ảnh bản ký, pdfplumber
trích được 0 ký tự -> render từng trang bằng pypdfium2 rồi đưa qua Tesseract.

Yêu cầu cài đặt (ngoài pip):
    Tesseract cho Windows (bản UB-Mannheim) + gói ngôn ngữ "vie".
    Đường dẫn tesseract.exe lấy từ config.TESSERACT_CMD (env TESSERACT_CMD).
"""

import shutil
import math
import subprocess
from functools import lru_cache
from pathlib import Path
from typing import Optional

import config
from src.logger_setup import setup_logger

logger = setup_logger(__name__, config.LOG_DIR)


def _tesseract_cmd() -> Optional[str]:
    cmd = config.TESSERACT_CMD
    if cmd and Path(cmd).is_file():
        return cmd
    return shutil.which("tesseract")


@lru_cache(maxsize=1)
def availability_problem() -> Optional[str]:
    """None nếu OCR dùng được, ngược lại là lý do (để log hướng dẫn cài)."""
    try:
        import pypdfium2  # noqa: F401
        import pytesseract  # noqa: F401
    except ImportError as e:
        return f"thiếu thư viện Python ({e.name}) - chạy `pip install -r requirements.txt`"

    cmd = _tesseract_cmd()
    if not cmd:
        return (
            "chưa cài Tesseract - cài bản Windows của UB-Mannheim (kèm gói 'vie') "
            "hoặc đặt biến môi trường TESSERACT_CMD trỏ tới tesseract.exe"
        )
    try:
        langs = subprocess.run(
            [cmd, "--list-langs"], capture_output=True, text=True, timeout=30
        ).stdout.split()
    except Exception as e:
        return f"không chạy được Tesseract ({e})"
    if config.OCR_LANG not in langs:
        return f"Tesseract chưa có gói ngôn ngữ '{config.OCR_LANG}' (vie.traineddata)"
    return None


MAX_PAGE_PIXELS = 12_000_000
# Legal documents retain the existing 60-page OCR allowance at 300 DPI.
MAX_TOTAL_PIXELS = 600_000_000
MAX_TEXT_CHARS = 2_000_000
MAX_TEXT_PAGES = 1_000


class ProcessingLimitError(ValueError):
    """Reject excessive document work without returning partial content."""


def page_pixels(width: float, height: float, scale: float) -> int:
    if not all(math.isfinite(v) and v > 0 for v in (width, height, scale)):
        raise ProcessingLimitError("PIXEL_LIMIT")
    scaled_width, scaled_height = width * scale, height * scale
    if not math.isfinite(scaled_width) or not math.isfinite(scaled_height):
        raise ProcessingLimitError("PIXEL_LIMIT")
    pixels = math.ceil(scaled_width) * math.ceil(scaled_height)
    if pixels > MAX_PAGE_PIXELS:
        raise ProcessingLimitError("PIXEL_LIMIT")
    return pixels


def ocr_pdf(pdf_path: str, max_pages: Optional[int] = None) -> str:
    """OCR complete documents within page, pixel and text budgets, one page at a time."""
    import pypdfium2 as pdfium
    import pytesseract

    pytesseract.pytesseract.tesseract_cmd = _tesseract_cmd()
    page_limit = config.OCR_MAX_PAGES if max_pages is None else max_pages
    scale = config.OCR_DPI / 72

    pdf = pdfium.PdfDocument(pdf_path)
    try:
        n_pages = len(pdf)
        if page_limit <= 0 or n_pages > page_limit:
            raise ProcessingLimitError("OCR_PAGE_LIMIT")
        total_pixels = 0
        for i in range(n_pages):
            page = pdf[i]
            try:
                total_pixels += page_pixels(*page.get_size(), scale)
                if total_pixels > MAX_TOTAL_PIXELS:
                    raise ProcessingLimitError("PIXEL_TOTAL_LIMIT")
            finally:
                page.close()
        parts = []
        total_chars = 0
        for i in range(n_pages):
            page = pdf[i]
            bitmap = image = None
            try:
                bitmap = page.render(scale=scale)
                image = bitmap.to_pil()
                page_pixels(image.width, image.height, 1)
                text = pytesseract.image_to_string(image, lang=config.OCR_LANG, config="--psm 6")
                total_chars += len(text) + 1
                if total_chars > MAX_TEXT_CHARS:
                    raise ProcessingLimitError("TEXT_LIMIT")
                parts.append(text)
                logger.debug("OCR page %s/%s", i + 1, n_pages)
            finally:
                if image is not None:
                    image.close()
                if bitmap is not None:
                    bitmap.close()
                page.close()
    finally:
        pdf.close()
    return "\n".join(parts).strip()
