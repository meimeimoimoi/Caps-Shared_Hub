"""Production boundary for native parsers. No in-process fallback is permitted."""
import base64
import importlib.util
import os
from pathlib import Path
import time

from app.api.dependencies import is_internal_key_required
from app.config import settings
from app.core import chat_worker
from app.core.document_extractor import ExtractedDocumentText
from app.core.file_job_context import current_file_cancel

_spec = importlib.util.spec_from_file_location("caps_ai_file_sandbox",
    Path(__file__).resolve().parents[3] / "docker/scripts/file_sandbox.py")
_launcher = importlib.util.module_from_spec(_spec) if Path(_spec.origin).is_file() else None
if _launcher is not None:
    _spec.loader.exec_module(_launcher)


class FileScanError(RuntimeError):
    """A rejected file or an unavailable local scanner."""


def chat_worker_path():
    path = os.environ.get("CHAT_DOCUMENT_WORKER_SOCKET")
    if not path and (_launcher is None or is_internal_key_required()):
        raise chat_worker.WorkerUnavailable
    return path


def extract_chat_document(data: bytes, *, deadline=None, **kwargs):
    path = chat_worker_path()
    if not path:
        return extract_document_text(data, deadline=deadline, **kwargs)
    try:
        result = chat_worker.request(path, data, deadline=deadline,
                                     cancel=current_file_cancel.get(), **kwargs)
    except chat_worker.ScanRejected:
        raise FileScanError("FILE_SCAN_REJECTED") from None
    return ExtractedDocumentText(**result)


def extract_document_text(data: bytes, *, deadline=None, **kwargs):
    if _launcher is None:
        raise RuntimeError("FILE_WORKER_UNAVAILABLE")
    if len(data) > 10 * 1024 * 1024:
        raise _launcher.SandboxError("FILE_WORKER_INPUT_LIMIT")
    options = {key: getattr(settings, key) for key in (
        "OCR_ENABLED", "OCR_DPI", "OCR_LANGUAGE", "CV_MIN_TEXT_CHARS")}
    timeout = min(60, deadline - time.monotonic()) if deadline is not None else 60
    try:
        result = _launcher.run_job(lambda: {"operation": "ai_extract", "data": base64.b64encode(data).decode("ascii"),
                                  "options": options, "arguments": kwargs}, timeout=timeout,
                                  cancel_event=current_file_cancel.get(), scan_content=data)
    except _launcher.SandboxError as error:
        if str(error) in ("FILE_SCAN_REJECTED", "FILE_SCAN_UNAVAILABLE"):
            raise FileScanError(str(error)) from None
        if str(error) in ("FILE_WORKER_TIMEOUT", "FILE_WORKER_CANCELLED"):
            raise TimeoutError(str(error)) from None
        raise
    return ExtractedDocumentText(**result)
