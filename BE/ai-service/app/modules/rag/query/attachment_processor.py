"""Read chat attachments in the document reader's isolated file worker."""

import base64
import binascii
from collections.abc import Sequence
import time

from fastapi import HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from app.config import settings
from app.core.isolated_document_extractor import extract_chat_document as extract_document_text
from app.core.upload_limits import AttachmentBudgetError, check_attachment_budgets

_HTTP_413 = getattr(status, "HTTP_413_CONTENT_TOO_LARGE", 413)


class ChatAttachmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content_base64: str = Field(min_length=1)


def process_chat_attachments(
    attachments: Sequence[ChatAttachmentInput] | None,
    *,
    deadline: float | None = None,
    documents: list[str] | None = None,
) -> str:
    """Return bounded text for local selection and redaction."""
    if not attachments:
        return ""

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
    plain_texts: list[str] = []

    for attachment in attachments:
        if deadline is not None and time.monotonic() >= deadline:
            raise TimeoutError("Chat attachment processing deadline exceeded.")

        b64_payload = (attachment.content_base64 or "").strip()
        if not b64_payload:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ATTACHMENT_EMPTY",
            )

        try:
            raw_bytes = base64.b64decode(b64_payload, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ATTACHMENT_INVALID_BASE64",
            ) from None

        if len(raw_bytes) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ATTACHMENT_EMPTY",
            )

        if len(raw_bytes) > settings.CHAT_ATTACHMENT_MAX_BYTES:
            raise HTTPException(
                status_code=_HTTP_413,
                detail="ATTACHMENT_SIZE_LIMIT",
            )

        total_bytes += len(raw_bytes)
        if total_bytes > settings.CHAT_ATTACHMENT_MAX_TOTAL_BYTES:
            raise HTTPException(
                status_code=_HTTP_413,
                detail="ATTACHMENT_TOTAL_LIMIT",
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
                                detail="ATTACHMENT_TEXT_LIMIT")
        if not extracted.ok:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="ATTACHMENT_UNREADABLE",
            )

        bounded_text = (
            extracted.text[:remaining_chars] if remaining_chars > 0 else ""
        )
        remaining_chars = max(0, remaining_chars - len(bounded_text))
        if documents is not None:
            documents.append(bounded_text)
        if bounded_text.strip():
            plain_texts.append(bounded_text.strip())

    if deadline is not None and time.monotonic() >= deadline:
        raise TimeoutError("Chat attachment processing deadline exceeded.")

    return "\n\n".join(plain_texts)
