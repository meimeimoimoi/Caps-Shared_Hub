"""Send only one file and public parser options to the infrastructure sandbox launcher."""
import base64
import importlib.util
import os
from pathlib import Path

import config
from src import parser_socket

_spec = importlib.util.spec_from_file_location("caps_crawler_file_sandbox",
    Path(__file__).resolve().parents[2] / "BE/docker/scripts/file_sandbox.py")
_launcher = importlib.util.module_from_spec(_spec) if Path(_spec.origin).is_file() else None
if _launcher is not None:
    _spec.loader.exec_module(_launcher)


def process_file(content: bytes, operation: str):
    if len(content) > parser_socket.MAX_BYTES:
        raise RuntimeError("FILE_WORKER_INPUT_LIMIT")
    options = {"OCR_ENABLED": config.OCR_ENABLED, "OCR_DPI": config.OCR_DPI,
               "OCR_MAX_PAGES": config.OCR_MAX_PAGES, "OCR_LANG": config.OCR_LANG}
    socket_path = os.environ.get("CRAWLER_PARSER_SOCKET")
    if socket_path:
        return parser_socket.request(socket_path, content, operation, options)
    if _launcher is None:
        raise RuntimeError("FILE_WORKER_UNAVAILABLE")
    if not (os.environ.get("FILE_WORKER_SCAN_MANIFEST") or os.environ.get("FILE_WORKER_LOCAL_SCAN_PORT")):
        raise RuntimeError("FILE_SCAN_UNAVAILABLE")
    return _launcher.run_job(lambda: {"operation": operation,
        "data": base64.b64encode(content).decode("ascii"), "options": options}, scan_content=content)


def process_path(path: str, operation: str):
    with Path(path).open("rb") as stream:
        content = stream.read(parser_socket.MAX_BYTES + 1)
    return process_file(content, operation)
