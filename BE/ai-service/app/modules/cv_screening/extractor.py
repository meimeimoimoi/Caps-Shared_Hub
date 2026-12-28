from datetime import date
import logging
import re
import time
from typing import Any

from fastapi import HTTPException, status
import httpx
import pymupdf

from app.config import settings
from app.core.ai_response import parse_ai_response
from app.core.concurrency import get_request_deadline, remaining_timeout
from app.core.document_extractor import (
    detect_file_kind,
    ocr_pixmap as shared_ocr_pixmap,
    ocr_pixmaps as shared_ocr_pixmaps,
    resolve_tessdata as shared_resolve_tessdata,
    select_ocr_language as shared_select_ocr_language,
)
from app.core.isolated_document_extractor import extract_document_text
from app.core.models import is_qwen3_model
from app.modules.cv_screening.prompts import (
    SYSTEM_PROMPT,
    build_text_extraction_prompt,
)
from app.schemas.cv_dto import CertificateInfo, CvExtractResponse, ExtractedDocumentData
from app.schemas.errors import ErrorMessage

logger = logging.getLogger(__name__)



_CERT_LINE_KEYWORDS = (
    "chứng chỉ",
    "chung chi",
    "certificate",
    "cpa",
    "acca",
    "đại lý thuế",
    "dai ly thue",
    "hành nghề",
    "hanh nghe",
    "bằng",
    "bang",
    "cấp",
    "cap",
    "issued",
)
_WORK_RANGE_MARKER_RE = re.compile(
    r"(?:-|–|—|\bđến\b|\bden\b|\bto\b|\bpresent\b|\bhiện tại\b|\bhien tai\b|\bnow\b)",
    re.IGNORECASE,
)


def _line_matches_certificate(line: str, cert: CertificateInfo) -> bool:
    words = set(re.findall(r"\w+", line.casefold()))
    if any(set(kw.split()) <= words for kw in _CERT_LINE_KEYWORDS):
        return True
    for raw in (cert.name, cert.issuer):
        if not raw:
            continue
        tokens = [t for t in re.findall(r"\w+", raw.lower()) if len(t) >= 3]
        if tokens and len(set(tokens) & words) >= min(2, len(tokens)):
            return True
    return False


def _has_explicit_january_date(document_text: str, cert: CertificateInfo, year: int) -> bool:
    """Return True only when the document explicitly writes a Jan 1 date or a Jan month+year for this certificate."""
    y = str(year)
    full_jan1_patterns = (
        rf"(?<!\d)0?1[/\-.]0?1[/\-.]{y}\b",
        rf"\b{y}[/\-.]0?1[/\-.]0?1(?!\d)",
        rf"\bngày\s+0?1\s+tháng\s+0?1\s*(?:năm\s+)?{y}\b",
        rf"\b(?:jan(?:uary)?\.?\s+0?1(?:st)?,?\s+{y}|0?1(?:st)?\s+jan(?:uary)?\.?,?\s+{y})\b",
    )
    if any(re.search(pattern, document_text, re.IGNORECASE) for pattern in full_jan1_patterns):
        return True

    jan_month_patterns = (
        rf"(?<![0-9/\-.])0?1[/\-.]{y}\b",
        rf"\b{y}[/\-.]0?1(?![0-9/\-.])",
        rf"\btháng\s+0?1(?:\s*[/\-]|\s+năm\s+){y}\b",
        rf"\bjan(?:uary)?\.?\s+{y}\b",
    )
    lines = [line.strip() for line in document_text.splitlines() if line.strip()]
    for idx, line in enumerate(lines):
        if y not in line:
            continue
        if not any(re.search(pattern, line, re.IGNORECASE) for pattern in jan_month_patterns):
            continue
        if _line_matches_certificate(line, cert):
            return True
        if (
            idx > 0
            and _line_matches_certificate(lines[idx - 1], cert)
            and not _WORK_RANGE_MARKER_RE.search(line)
        ):
            return True
    return False


class CvExtractor:
    """Parses uploaded Gate 1 CV files (PDF or image) into text, then extracts fields via LLM_MODEL."""

    @staticmethod
    def _detect_kind(data: bytes) -> str | None:
        kind = detect_file_kind(data)
        return kind if kind in ("pdf", "image") else None

    @staticmethod
    def _resolve_tessdata() -> str | None:
        """Locate the Tesseract tessdata directory for OCR."""
        return shared_resolve_tessdata()

    @staticmethod
    def _select_ocr_language(tessdata: str, requested: str) -> str | None:
        """Return available traineddata languages matching the requested '+' list."""
        return shared_select_ocr_language(tessdata, requested)

    @staticmethod
    def _ocr_pixmap(pix: pymupdf.Pixmap, language: str, tessdata: str) -> str:
        """Run PyMuPDF Tesseract OCR on a single pixmap and return its text."""
        return shared_ocr_pixmap(pix, language, tessdata)

    @classmethod
    def _ocr_pixmaps(cls, pixmaps: list[pymupdf.Pixmap]) -> tuple[str | None, str | None]:
        """OCR rendered pages or images into text; returns (text, unreadable_reason)."""
        return shared_ocr_pixmaps(
            pixmaps,
            min_text_chars=settings.CV_MIN_TEXT_CHARS,
            resolve_tessdata_fn=cls._resolve_tessdata,
            select_language_fn=cls._select_ocr_language,
            ocr_pixmap_fn=cls._ocr_pixmap,
        )

    @staticmethod
    def _call_ollama(
        model: str,
        user_prompt: str,
        *,
        deadline: float | None = None,
    ) -> ExtractedDocumentData:
        effective_deadline = deadline if deadline is not None else get_request_deadline()
        if effective_deadline is not None and time.monotonic() >= effective_deadline:
            raise TimeoutError("CV extraction deadline exceeded.")

        payload: dict[str, Any] = {
            "model": model,
            "stream": False,
            "format": "json",
            "keep_alive": settings.OLLAMA_KEEP_ALIVE,
            "options": {
                "temperature": 0,
                "num_ctx": settings.OLLAMA_NUM_CTX,
                "seed": settings.OLLAMA_SEED,
            },
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
        }
        if is_qwen3_model(model):
            payload["think"] = False

        url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat"
        timeout = remaining_timeout(
            float(settings.CV_EXTRACTION_TIMEOUT_SECONDS),
            effective_deadline,
        )
        resp = httpx.post(
            url,
            json=payload,
            timeout=timeout,
        )
        if resp.status_code != status.HTTP_200_OK:
            logger.warning("Ollama returned HTTP %s during CV extraction", resp.status_code)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=ErrorMessage.INTERNAL_ERROR,
            )

        body = resp.json()
        raw_content = (body.get("message") or {}).get("content", "")
        return parse_ai_response(raw_content, ExtractedDocumentData)

    @staticmethod
    def _current_date() -> date:
        return date.today()

    @staticmethod
    def _normalize_extracted_data(
        data: ExtractedDocumentData,
        reference_date: date,
        document_text: str | None = None,
    ) -> ExtractedDocumentData:
        """Normalize current milestones and strip fabricated Jan 1 dates on year-only certificates."""
        updated_milestones = []
        milestones_changed = False
        for milestone in data.work_milestones:
            if (
                not milestone.is_current
                and milestone.end_year == reference_date.year
                and milestone.end_month == reference_date.month
            ):
                updated_milestones.append(milestone.model_copy(update={"is_current": True}))
                milestones_changed = True
            else:
                updated_milestones.append(milestone)

        updated_certificates = []
        certificates_changed = False
        for cert in data.certificates:
            cert_updates: dict[str, date | None] = {}
            if (
                document_text is not None
                and cert.issued_date is not None
                and cert.issued_date.month == 1
                and cert.issued_date.day == 1
                and not _has_explicit_january_date(document_text, cert, cert.issued_date.year)
            ):
                cert_updates["issued_date"] = None
            if (
                document_text is not None
                and cert.expiry_date is not None
                and cert.expiry_date.month == 1
                and cert.expiry_date.day == 1
                and not _has_explicit_january_date(document_text, cert, cert.expiry_date.year)
            ):
                cert_updates["expiry_date"] = None

            if cert_updates:
                updated_certificates.append(cert.model_copy(update=cert_updates))
                certificates_changed = True
            else:
                updated_certificates.append(cert)

        updates: dict[str, object] = {}
        if milestones_changed:
            updates["work_milestones"] = updated_milestones
        if certificates_changed:
            updates["certificates"] = updated_certificates

        if not updates:
            return data
        return data.model_copy(update=updates)

    @classmethod
    def _extract_from_text(
        cls,
        evidence_type: str,
        text: str,
        *,
        is_image: bool = False,
        is_scanned: bool = False,
        is_ocr: bool = False,
    ) -> CvExtractResponse:
        today = cls._current_date()
        truncated_text = text[:settings.CV_MAX_TEXT_CHARS]
        extracted = cls._call_ollama(
            settings.LLM_MODEL,
            build_text_extraction_prompt(
                evidence_type,
                truncated_text,
                is_ocr=is_ocr,
                reference_date=today,
            ),
        )
        normalized = cls._normalize_extracted_data(
            extracted,
            today,
            document_text=truncated_text,
        )
        return CvExtractResponse(
            status="EXTRACTED",
            is_image=is_image,
            is_scanned=is_scanned,
            extracted=normalized,
        )

    @classmethod
    def extract(cls, content: bytes, evidence_type: str) -> CvExtractResponse:
        """Parse a Gate 1 CV file to text (directly or via OCR) and extract fields via LLM."""
        normalized_group = evidence_type.strip().upper()
        extracted = extract_document_text(
            content,
            deadline=get_request_deadline(),
            max_pages=settings.CV_MAX_PAGES,
            ocr_max_pages=settings.CV_OCR_MAX_PAGES,
            min_text_chars=settings.CV_MIN_TEXT_CHARS,
            max_chars=settings.CV_MAX_TEXT_CHARS,
            allow_docx=False,
        )
        if extracted.truncated:
            return CvExtractResponse(status="UNREADABLE", is_unreadable=True,
                                     is_image=extracted.is_image, is_scanned=extracted.is_scanned,
                                     unreadable_reason="TEXT_LIMIT")
        if not extracted.ok:
            if extracted.unreadable_reason == "CORRUPT_IMAGE":
                logger.info("Failed to open image CV for group %s", normalized_group)
            elif extracted.unreadable_reason == "CORRUPT_PDF":
                logger.info("Failed to open PDF document for group %s", normalized_group)
            return CvExtractResponse(
                status="UNREADABLE",
                is_image=extracted.is_image,
                is_scanned=extracted.is_scanned,
                is_unreadable=True,
                unreadable_reason=extracted.unreadable_reason,
            )

        return cls._extract_from_text(
            normalized_group,
            extracted.text,
            is_image=extracted.is_image,
            is_scanned=extracted.is_scanned,
            is_ocr=extracted.is_ocr,
        )
