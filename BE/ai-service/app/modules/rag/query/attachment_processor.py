"""Ephemeral validation, extraction, and prompt-fence sanitization for chat attachments."""

import base64
import binascii
from collections.abc import Sequence
from dataclasses import dataclass
import time

from fastapi import HTTPException, status

from app.config import settings
from app.core.isolated_document_extractor import extract_document_text
from app.core.upload_limits import AttachmentBudgetError, check_attachment_budgets
from app.schemas.chat_dto import ChatAttachmentInput

_HTTP_413 = getattr(status, "HTTP_413_CONTENT_TOO_LARGE", 413)


@dataclass(frozen=True)
class ProcessedAttachments:
    """Bounded, sanitized attachment payload for one chat turn."""

    prompt_block: str | None
    extracted_text: str | None
    file_count: int


def sanitize_attachment_text(text: str) -> str:
    """Neutralize prompt fence delimiters inside untrusted attachment content."""
    return (text or "").replace("<<<", "«").replace(">>>", "»")


def _format_kind_label(kind: str | None) -> str:
    return (kind or "unknown").upper()


def process_chat_attachments(
    attachments: Sequence[ChatAttachmentInput] | None,
    *,
    deadline: float | None = None,
) -> ProcessedAttachments:
    """Decode, validate, extract, and fence-wrap ephemeral chat attachments."""
    if not attachments:
        return ProcessedAttachments(prompt_block=None, extracted_text=None, file_count=0)

    if len(attachments) > settings.CHAT_ATTACHMENT_MAX_FILES:
        raise HTTPException(status_code=400, detail="TOO_MANY_ATTACHMENTS")
    try:
        check_attachment_budgets(
            [attachment.content_base64 for attachment in attachments],
            max_files=settings.CHAT_ATTACHMENT_MAX_FILES,
            max_file_bytes=settings.CHAT_ATTACHMENT_MAX_BYTES,
            max_total_bytes=settings.CHAT_ATTACHMENT_MAX_TOTAL_BYTES,
        )
    except AttachmentBudgetError as exc:
        raise HTTPException(
            status_code=400 if str(exc) == "TOO_MANY_ATTACHMENTS" else _HTTP_413,
            detail=str(exc),
        ) from None

    total_bytes = 0
    remaining_chars = settings.CHAT_ATTACHMENT_MAX_CHARS
    blocks: list[str] = []
    plain_texts: list[str] = []

    for idx, attachment in enumerate(attachments, start=1):
        if deadline is not None and time.monotonic() >= deadline:
            raise TimeoutError("Chat attachment processing deadline exceeded.")

        raw_name = " ".join((attachment.file_name or "").splitlines()).strip()
        if not raw_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Attachment #{idx} file_name must not be blank.",
            )
        safe_name = sanitize_attachment_text(raw_name)

        b64_payload = (attachment.content_base64 or "").strip()
        if not b64_payload:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Attachment '{safe_name}' has empty content_base64.",
            )

        try:
            raw_bytes = base64.b64decode(b64_payload, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Attachment '{safe_name}' contains invalid base64 content.",
            ) from exc

        if len(raw_bytes) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Attachment '{safe_name}' is empty.",
            )

        if len(raw_bytes) > settings.CHAT_ATTACHMENT_MAX_BYTES:
            raise HTTPException(
                status_code=_HTTP_413,
                detail=(
                    f"Attachment '{safe_name}' exceeds maximum size of "
                    f"{settings.CHAT_ATTACHMENT_MAX_BYTES} bytes."
                ),
            )

        total_bytes += len(raw_bytes)
        if total_bytes > settings.CHAT_ATTACHMENT_MAX_TOTAL_BYTES:
            raise HTTPException(
                status_code=_HTTP_413,
                detail=(
                    f"Total attachment size exceeds maximum of "
                    f"{settings.CHAT_ATTACHMENT_MAX_TOTAL_BYTES} bytes."
                ),
            )

        extraction_char_limit = max(remaining_chars, 1)
        extracted = extract_document_text(
            raw_bytes,
            deadline=deadline,
            max_pages=settings.CHAT_ATTACHMENT_MAX_PAGES,
            ocr_max_pages=settings.CHAT_ATTACHMENT_OCR_MAX_PAGES,
            min_text_chars=settings.CHAT_ATTACHMENT_MIN_TEXT_CHARS,
            max_chars=extraction_char_limit,
            allow_docx=True,
        )
        if extracted.truncated and extracted.kind in ("pdf", "image"):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail="Attachment extraction exceeds the text limit.")
        if not extracted.ok:
            reason = extracted.unreadable_reason or "UNREADABLE_FILE"
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Cannot read attachment '{safe_name}': {reason}.",
            )

        bounded_text = (
            extracted.text[:remaining_chars] if remaining_chars > 0 else ""
        )
        safe_text = sanitize_attachment_text(bounded_text).strip()
        remaining_chars = max(0, remaining_chars - len(safe_text))

        header = (
            f"[Tài liệu {idx}: {safe_name} | "
            f"Loại: {_format_kind_label(extracted.kind)} | "
            f"Số trang: {extracted.page_count}]"
        )
        blocks.append(f"{header}\n{safe_text}" if safe_text else header)
        if safe_text:
            plain_texts.append(safe_text)

    if deadline is not None and time.monotonic() >= deadline:
        raise TimeoutError("Chat attachment processing deadline exceeded.")

    prompt_block = (
        "<<<TAI_LIEU_DINH_KEM>>>\n"
        + "\n\n".join(blocks)
        + "\n<<<HET_TAI_LIEU_DINH_KEM>>>"
    )
    return ProcessedAttachments(
        prompt_block=prompt_block,
        extracted_text="\n\n".join(plain_texts) if plain_texts else None,
        file_count=len(attachments),
    )
