"""Shared document text extraction and Tesseract OCR utilities for PDF, DOCX, and image files."""

from collections.abc import Callable
from dataclasses import dataclass
import io
import logging
import os
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

import pymupdf

from app.config import settings

logger = logging.getLogger(__name__)

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"
_PDF_MAGIC = b"%PDF-"
_ZIP_MAGIC = b"PK\x03\x04"

_DOCX_MAX_ENTRIES = 256
_DOCX_MAX_ENTRY_BYTES = 2 * 1024 * 1024
_DOCX_MAX_TOTAL_XML_BYTES = 10 * 1024 * 1024
_DOCX_MAX_COMPRESSION_RATIO = 100
_DOCX_INSPECTED_ENTRY_RE = re.compile(r"^word/(?:document|header\d*|footer\d*)\.xml$")
_UNSAFE_XML_DECL_RE = re.compile(rb"<!(?:doctype|entity)\b", re.IGNORECASE)


@dataclass(frozen=True)
class ExtractedDocumentText:
    """Result of extracting plain text from an uploaded PDF, DOCX, or image file."""

    ok: bool
    kind: str | None = None
    text: str = ""
    page_count: int = 0
    is_image: bool = False
    is_scanned: bool = False
    is_ocr: bool = False
    truncated: bool = False
    unreadable_reason: str | None = None


def detect_file_kind(data: bytes) -> str | None:
    """Detect supported document kind from magic bytes (and ZIP structure for DOCX)."""
    if not data:
        return None
    if data.startswith(_PDF_MAGIC):
        return "pdf"
    if data.startswith(_JPEG_MAGIC) or data.startswith(_PNG_MAGIC):
        return "image"
    if data.startswith(_ZIP_MAGIC):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "word/document.xml" in zf.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            return None
        except Exception:
            return None
    return None


def resolve_tessdata() -> str | None:
    """Locate the Tesseract tessdata directory for OCR."""
    configured = settings.OCR_TESSDATA_DIR.strip()
    if configured and Path(configured).is_dir():
        return configured

    env_prefix = os.getenv("TESSDATA_PREFIX", "").strip()
    if env_prefix and Path(env_prefix).is_dir():
        return env_prefix

    try:
        detected = pymupdf.get_tessdata()
        if detected and Path(detected).is_dir():
            return detected
    except Exception:
        pass

    if sys.platform == "win32":
        for fallback in (
            r"C:\Program Files\Tesseract-OCR\tessdata",
            r"C:\Program Files (x86)\Tesseract-OCR\tessdata",
        ):
            if Path(fallback).is_dir():
                return fallback
    else:
        for fallback in (
            "/usr/share/tesseract-ocr/5/tessdata",
            "/usr/share/tesseract-ocr/4.00/tessdata",
            "/usr/share/tesseract-ocr/tessdata",
        ):
            if Path(fallback).is_dir():
                return fallback

    return None


def select_ocr_language(tessdata: str, requested: str) -> str | None:
    """Return available traineddata languages matching the requested '+' list."""
    tess_dir = Path(tessdata)
    requested_langs = [part.strip() for part in requested.split("+") if part.strip()]
    available = [
        lang for lang in requested_langs if (tess_dir / f"{lang}.traineddata").is_file()
    ]
    missing = [lang for lang in requested_langs if lang not in available]
    if missing:
        logger.warning(
            "Missing Tesseract traineddata for %s in %s",
            ", ".join(missing),
            tessdata,
        )
    if available:
        return "+".join(available)
    if (tess_dir / "eng.traineddata").is_file():
        return "eng"
    return None


def ocr_pixmap(pix: pymupdf.Pixmap, language: str, tessdata: str) -> str:
    """Run PyMuPDF Tesseract OCR on a single pixmap and return its text."""
    normalized = pymupdf.Pixmap(pix, 0) if pix.alpha else pix
    if normalized.colorspace is None or normalized.colorspace.n != 3:
        normalized = pymupdf.Pixmap(pymupdf.csRGB, normalized)

    ocr_pdf_bytes = normalized.pdfocr_tobytes(
        compress=False,
        language=language,
        tessdata=tessdata,
    )
    ocr_doc = pymupdf.open(stream=ocr_pdf_bytes, filetype="pdf")
    with ocr_doc:
        if ocr_doc.page_count == 0:
            return ""
        return ocr_doc[0].get_text("text") or ""


def ocr_pixmaps(
    pixmaps: list[pymupdf.Pixmap],
    *,
    min_text_chars: int | None = None,
    resolve_tessdata_fn: Callable[[], str | None] = resolve_tessdata,
    select_language_fn: Callable[[str, str], str | None] = select_ocr_language,
    ocr_pixmap_fn: Callable[[pymupdf.Pixmap, str, str], str] = ocr_pixmap,
) -> tuple[str | None, str | None]:
    """OCR rendered pages or images into text; returns (text, unreadable_reason)."""
    if not settings.OCR_ENABLED:
        return None, "OCR_DISABLED"

    tessdata = resolve_tessdata_fn()
    if not tessdata:
        logger.warning("Tesseract OCR is unavailable: tessdata directory not found.")
        return None, "OCR_UNAVAILABLE"

    language = select_language_fn(tessdata, settings.OCR_LANGUAGE)
    if not language:
        logger.warning("Tesseract OCR has no usable traineddata in %s.", tessdata)
        return None, "OCR_UNAVAILABLE"

    try:
        ocr_parts = [ocr_pixmap_fn(pix, language, tessdata) for pix in pixmaps]
    except Exception:
        logger.warning("Tesseract OCR failed while parsing document.", exc_info=True)
        return None, "OCR_UNAVAILABLE"

    combined = "\n".join(ocr_parts).strip()
    threshold = settings.CV_MIN_TEXT_CHARS if min_text_chars is None else min_text_chars
    if len(combined) < threshold:
        return None, "OCR_NO_TEXT"
    return combined, None


def _truncate_text(text: str, max_chars: int | None, *, truncated: bool = False) -> tuple[str, bool]:
    if max_chars is not None and len(text) > max_chars:
        return text[:max_chars], True
    return text, truncated


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def _extract_paragraph_text(p_elem: ET.Element) -> str:
    parts: list[str] = []
    for elem in p_elem.iter():
        name = _local_name(elem.tag)
        if name == "t" and elem.text:
            parts.append(elem.text)
        elif name == "tab":
            parts.append("\t")
        elif name in ("br", "cr"):
            parts.append("\n")
    return "".join(parts).strip()


def _extract_cell_text(tc_elem: ET.Element) -> str:
    cell_lines = _extract_container_lines(tc_elem)
    return " ".join(line for line in cell_lines if line).strip()


def _extract_table_lines(tbl_elem: ET.Element) -> list[str]:
    rows: list[str] = []
    for child in tbl_elem:
        if _local_name(child.tag) != "tr":
            continue
        cells = [
            _extract_cell_text(cell)
            for cell in child
            if _local_name(cell.tag) == "tc"
        ]
        if any(cells):
            rows.append(" | ".join(cells).strip())
    return rows


def _extract_container_lines(container: ET.Element) -> list[str]:
    lines: list[str] = []
    for child in container:
        name = _local_name(child.tag)
        if name == "p":
            para = _extract_paragraph_text(child)
            if para:
                lines.append(para)
        elif name == "tbl":
            lines.extend(_extract_table_lines(child))
        else:
            lines.extend(_extract_container_lines(child))
    return lines


def _docx_entry_sort_key(filename: str) -> tuple[int, str]:
    if filename == "word/document.xml":
        return (0, filename)
    if filename.startswith("word/header"):
        return (1, filename)
    return (2, filename)


def _extract_docx(
    data: bytes,
    *,
    min_text_chars: int,
    max_chars: int | None,
) -> ExtractedDocumentText:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return ExtractedDocumentText(ok=False, kind="docx", unreadable_reason="CORRUPT_DOCX")
    except Exception:
        return ExtractedDocumentText(ok=False, kind="docx", unreadable_reason="CORRUPT_DOCX")

    with zf:
        infos = zf.infolist()
        if len(infos) > _DOCX_MAX_ENTRIES:
            return ExtractedDocumentText(
                ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
            )

        inspected_infos = [
            info for info in infos if _DOCX_INSPECTED_ENTRY_RE.fullmatch(info.filename)
        ]
        if not any(info.filename == "word/document.xml" for info in inspected_infos):
            return ExtractedDocumentText(
                ok=False, kind="docx", unreadable_reason="CORRUPT_DOCX"
            )

        inspected_infos.sort(key=lambda info: _docx_entry_sort_key(info.filename))

        total_xml_bytes = 0
        all_lines: list[str] = []
        for info in inspected_infos:
            if info.file_size > _DOCX_MAX_ENTRY_BYTES:
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
                )
            ratio = info.file_size / max(info.compress_size, 1)
            if ratio > _DOCX_MAX_COMPRESSION_RATIO:
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
                )
            total_xml_bytes += info.file_size
            if total_xml_bytes > _DOCX_MAX_TOTAL_XML_BYTES:
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
                )

            try:
                with zf.open(info, "r") as stream:
                    raw_xml = stream.read(_DOCX_MAX_ENTRY_BYTES + 1)
            except (zipfile.BadZipFile, RuntimeError, KeyError):
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="CORRUPT_DOCX"
                )

            if len(raw_xml) > _DOCX_MAX_ENTRY_BYTES:
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
                )

            if _UNSAFE_XML_DECL_RE.search(raw_xml):
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="UNSAFE_DOCX_XML"
                )

            try:
                root = ET.fromstring(raw_xml)
            except ET.ParseError:
                return ExtractedDocumentText(
                    ok=False, kind="docx", unreadable_reason="CORRUPT_DOCX"
                )

            all_lines.extend(_extract_container_lines(root))

    combined = "\n".join(all_lines).strip()
    if len(combined) < min_text_chars:
        return ExtractedDocumentText(
            ok=False, kind="docx", page_count=1, unreadable_reason="DOCX_NO_TEXT"
        )

    final_text, truncated = _truncate_text(combined, max_chars)
    return ExtractedDocumentText(
        ok=True,
        kind="docx",
        text=final_text,
        page_count=1,
        truncated=truncated,
    )


def extract_document_text(
    data: bytes,
    *,
    max_pages: int,
    ocr_max_pages: int,
    min_text_chars: int,
    max_chars: int | None = None,
    allow_docx: bool = True,
    detect_kind_fn: Callable[[bytes], str | None] | None = None,
    ocr_pixmaps_fn: Callable[[list[pymupdf.Pixmap]], tuple[str | None, str | None]] | None = None,
) -> ExtractedDocumentText:
    """Extract text from a PDF, DOCX, or image buffer using magic-byte detection and OCR fallback."""
    detector = detect_kind_fn or detect_file_kind
    kind = detector(data)
    if kind is None or (kind == "docx" and not allow_docx):
        return ExtractedDocumentText(
            ok=False,
            kind=None,
            unreadable_reason="UNSUPPORTED_FILE_FORMAT",
        )

    run_ocr = ocr_pixmaps_fn or (
        lambda pixmaps: ocr_pixmaps(pixmaps, min_text_chars=min_text_chars)
    )

    if kind == "image":
        try:
            pix = pymupdf.Pixmap(data)
        except Exception:
            return ExtractedDocumentText(
                ok=False,
                kind="image",
                is_image=True,
                unreadable_reason="CORRUPT_IMAGE",
            )

        ocr_text, reason = run_ocr([pix])
        if reason or ocr_text is None:
            return ExtractedDocumentText(
                ok=False,
                kind="image",
                is_image=True,
                unreadable_reason=reason,
            )

        final_text, truncated = _truncate_text(ocr_text, max_chars)
        return ExtractedDocumentText(
            ok=True,
            kind="image",
            text=final_text,
            page_count=1,
            is_image=True,
            is_ocr=True,
            truncated=truncated,
        )

    if kind == "docx":
        return _extract_docx(
            data,
            min_text_chars=min_text_chars,
            max_chars=max_chars,
        )

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception:
        return ExtractedDocumentText(
            ok=False,
            kind="pdf",
            unreadable_reason="CORRUPT_PDF",
        )

    with doc:
        if doc.page_count == 0:
            return ExtractedDocumentText(
                ok=False,
                kind="pdf",
                unreadable_reason="CORRUPT_PDF",
            )

        page_limit = min(doc.page_count, max_pages)
        text_parts = [doc[i].get_text("text") or "" for i in range(page_limit)]
        combined_text = "\n".join(text_parts).strip()

        if len(combined_text) >= min_text_chars:
            final_text, truncated = _truncate_text(
                combined_text,
                max_chars,
                truncated=doc.page_count > max_pages,
            )
            return ExtractedDocumentText(
                ok=True,
                kind="pdf",
                text=final_text,
                page_count=doc.page_count,
                is_scanned=False,
                is_ocr=False,
                truncated=truncated,
            )

        ocr_limit = min(doc.page_count, ocr_max_pages)
        rendered_pages = [
            doc[idx].get_pixmap(dpi=settings.OCR_DPI, alpha=False)
            for idx in range(ocr_limit)
        ]
        ocr_text, reason = run_ocr(rendered_pages)
        if reason or ocr_text is None:
            return ExtractedDocumentText(
                ok=False,
                kind="pdf",
                page_count=doc.page_count,
                is_scanned=True,
                unreadable_reason=reason,
            )

        final_text, truncated = _truncate_text(
            ocr_text,
            max_chars,
            truncated=doc.page_count > ocr_max_pages,
        )
        return ExtractedDocumentText(
            ok=True,
            kind="pdf",
            text=final_text,
            page_count=doc.page_count,
            is_scanned=True,
            is_ocr=True,
            truncated=truncated,
        )
