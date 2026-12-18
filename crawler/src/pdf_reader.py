"""Bounded native PDF text extraction, executed inside the file worker in production."""
import logging
import pdfplumber
from src import ocr

logger = logging.getLogger(__name__)


def extract_text_from_pdf(pdf_path: str) -> tuple[str, bool]:
    """Return complete bounded text and whether this document needs OCR."""
    try:
        parts = []
        with pdfplumber.open(pdf_path) as pdf:
            if len(pdf.pages) > ocr.MAX_TEXT_PAGES:
                raise ocr.ProcessingLimitError("PAGE_LIMIT")
            total_chars = 0
            for page in pdf.pages:
                try:
                    text = page.extract_text() or ""
                    total_chars += len(text) + 2
                    if total_chars > ocr.MAX_TEXT_CHARS:
                        raise ocr.ProcessingLimitError("TEXT_LIMIT")
                    parts.append(text)
                finally:
                    page.close()
        text = "\n\n".join(parts).strip()
        return text, len(text) / max(len(parts), 1) < 50
    except ocr.ProcessingLimitError:
        raise
    except Exception:
        logger.warning("PDF text extraction failed")
        return "", True
