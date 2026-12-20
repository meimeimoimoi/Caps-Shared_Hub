"""Send only one file and public parser options to the infrastructure sandbox launcher."""
import base64
import importlib.util
from pathlib import Path
import config

_spec = importlib.util.spec_from_file_location("caps_crawler_file_sandbox",
    Path(__file__).resolve().parents[2] / "BE/docker/scripts/file_sandbox.py")
_launcher = importlib.util.module_from_spec(_spec) if Path(_spec.origin).is_file() else None
if _launcher is not None:
    _spec.loader.exec_module(_launcher)


def process_file(content: bytes, operation: str):
    if _launcher is None:
        raise RuntimeError("FILE_WORKER_UNAVAILABLE")
    if len(content) > 20 * 1024 * 1024:
        raise _launcher.SandboxError("FILE_WORKER_INPUT_LIMIT")
    return _launcher.run_job(lambda: {"operation": operation,
        "data": base64.b64encode(content).decode("ascii"),
        "options": {"OCR_ENABLED": config.OCR_ENABLED, "OCR_DPI": config.OCR_DPI,
                    "OCR_MAX_PAGES": config.OCR_MAX_PAGES, "OCR_LANG": config.OCR_LANG}},
        scan_content=content)


def process_path(path: str, operation: str):
    with Path(path).open("rb") as stream:
        content = stream.read(20 * 1024 * 1024 + 1)
    return process_file(content, operation)
