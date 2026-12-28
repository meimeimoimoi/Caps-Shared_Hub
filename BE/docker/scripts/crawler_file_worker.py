"""Socket-activated host adapter. The crawler receives only the job socket."""
import base64
import json
import os
from pathlib import Path
import sys
import time

import file_sandbox
from chat_document_worker import scan_clamd
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "crawler/src"))
import parser_socket as wire


def execute(stream):
    index, size, ocr, dpi, pages = wire.HEADER.unpack(wire.read_exact(stream, wire.HEADER.size))
    if (index >= len(wire.OPERATIONS) or not 0 < size <= wire.MAX_BYTES or
            ocr > 1 or not 1 <= dpi <= 300 or not 1 <= pages <= 60):
        raise ValueError
    content = wire.read_exact(stream, size)
    try:
        scan_clamd(os.environ["CRAWLER_CLAMD_SOCKET"], content, time.monotonic() + 30)
    except (OSError, KeyError, RuntimeError) as exc:
        if isinstance(exc, file_sandbox.SandboxError) and str(exc) == "FILE_SCAN_REJECTED":
            raise
        raise file_sandbox.SandboxError("FILE_SCAN_UNAVAILABLE") from None
    return file_sandbox.run_job(lambda: {
        "operation": wire.OPERATIONS[index], "data": base64.b64encode(content).decode("ascii"),
        "options": {"OCR_ENABLED": bool(ocr), "OCR_DPI": dpi, "OCR_MAX_PAGES": pages},
    })


def main():
    try:
        reply = {"result": execute(sys.stdin.buffer)}
    except file_sandbox.SandboxError as exc:
        reply = {"error": str(exc)}
    except Exception:
        reply = {"error": "FILE_WORKER_UNAVAILABLE"}
    data = json.dumps(reply, ensure_ascii=False).encode()
    if len(data) <= wire.MAX_REPLY:
        sys.stdout.buffer.write(wire.LENGTH.pack(len(data)) + data)


if __name__ == "__main__":
    main()
