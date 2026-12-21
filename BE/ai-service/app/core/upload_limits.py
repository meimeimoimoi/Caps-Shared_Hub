"""Input budgets checked before binary decoding or unbounded file reads."""

CHAT_REQUEST_MAX_BYTES = 256 * 1024
CHAT_DOCUMENT_REQUEST_MAX_BYTES = 16 * 1024 * 1024
CV_READ_CHUNK_SIZE = 64 * 1024
CV_UPLOAD_MAX_BYTES = 10 * 1024 * 1024
CV_REQUEST_MAX_BYTES = CV_UPLOAD_MAX_BYTES + 64 * 1024


class AttachmentBudgetError(ValueError):
    """A fixed input-limit reason, never containing file contents or names."""


def check_attachment_budgets(payloads, *, max_files, max_file_bytes, max_total_bytes):
    if len(payloads) > max_files:
        raise AttachmentBudgetError("TOO_MANY_ATTACHMENTS")
    max_encoded = 4 * ((max_file_bytes + 2) // 3)
    total = 0
    for value in payloads:
        raw = value or ""
        if len(raw) > max_encoded:
            raise AttachmentBudgetError("ATTACHMENT_SIZE_LIMIT")
        encoded = raw.strip()
        padding = 2 if encoded.endswith("==") else 1 if encoded.endswith("=") else 0
        size = max(0, (len(encoded) // 4) * 3 - padding)
        if size > max_file_bytes:
            raise AttachmentBudgetError("ATTACHMENT_SIZE_LIMIT")
        total += size
        if total > max_total_bytes:
            raise AttachmentBudgetError("ATTACHMENT_TOTAL_LIMIT")


async def read_cv_upload(file, *, limit):
    chunks: list[bytes] = []
    total_bytes = 0
    while chunk := await file.read(CV_READ_CHUNK_SIZE):
        total_bytes += len(chunk)
        if total_bytes > limit:
            raise AttachmentBudgetError("CV_UPLOAD_SIZE_LIMIT")
        chunks.append(chunk)
    return b"".join(chunks)
