"""Single-job Unix socket executor for the Chatbox reader. Run outside the API container."""
import base64
import json
import math
import os
from pathlib import Path
import re
import select
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import time

import file_sandbox as sandbox

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ai-service"))
from app.core import chat_worker as wire  # noqa: E402


class Disconnected:
    """No further input is valid after the file. EOF or trailing data cancels the job."""

    def __init__(self, stream):
        self.stream = stream

    def is_set(self):
        return bool(select.select([self.stream], [], [], 0)[0])


def scan_clamd(path, data, deadline):
    # https://docs.clamav.net/manual/Usage/ClamdProtocol.html#instream
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as scanner:
        scanner.settimeout(wire.remaining(deadline))
        scanner.connect(path)
        scanner.sendall(b"zINSTREAM\0")
        for offset in range(0, len(data), 65536):
            part = data[offset:offset + 65536]
            scanner.settimeout(wire.remaining(deadline))
            scanner.sendall(wire.LENGTH.pack(len(part)) + part)
        scanner.settimeout(wire.remaining(deadline))
        scanner.sendall(bytes(4))
        answer = bytearray()
        while len(answer) < 512:
            byte = wire.receive(scanner, 1, deadline)
            if byte == b"\0":
                if answer == b"stream: OK":
                    return
                if answer.startswith(b"stream: ") and answer.endswith(b" FOUND"):
                    raise sandbox.SandboxError("FILE_SCAN_REJECTED")
                break
            answer.extend(byte)
    raise sandbox.SandboxError("FILE_SCAN_UNAVAILABLE")


def scanner_config():
    manifest = os.environ.get("FILE_WORKER_SCAN_MANIFEST")
    clamd = os.environ.get("CHAT_DOCUMENT_CLAMD_SOCKET")
    if bool(manifest) == bool(clamd) or not os.path.isabs(manifest or clamd):
        raise wire.WorkerUnavailable
    if manifest:
        sandbox._scan_manifest(manifest)
    elif not stat.S_ISSOCK(os.stat(clamd).st_mode):
        raise wire.WorkerUnavailable
    return clamd


def extract(stream, clamd):
    header = wire.receive(stream, wire.HEADER.size, time.monotonic() + 2)
    size, deadline, pages, ocr, minimum, chars = wire.HEADER.unpack(header)
    if not (0 < size <= wire.MAX_BYTES and math.isfinite(deadline) and 1 <= pages <= 10
            and 1 <= ocr <= 5 and minimum <= 100000 and 1 <= chars <= 6000):
        raise wire.WorkerUnavailable
    deadline = min(deadline, time.monotonic() + 60)
    data = wire.receive(stream, size, min(deadline, time.monotonic() + 5))
    cancel = Disconnected(stream)
    if clamd:
        scan_clamd(clamd, data, min(deadline, time.monotonic() + 30))
    # The FIX-03 launcher verifies the manifest, engine version and these same bytes in Defender mode.
    return sandbox.run_job(
        lambda: {"operation": "ai_extract", "data": base64.b64encode(data).decode("ascii"),
                 "arguments": {"max_pages": pages, "ocr_max_pages": ocr, "min_text_chars": minimum,
                               "max_chars": chars, "allow_docx": True}},
        timeout=wire.remaining(deadline), cancel_event=cancel, scan_content=None if clamd else data,
    )


def handle(stream):
    try:
        clamd = scanner_config()
        stream.settimeout(2)
        stream.sendall(wire.HELLO)
        reply = {"result": extract(stream, clamd)}
    except sandbox.SandboxError as error:
        code = {"FILE_SCAN_REJECTED": "rejected", "FILE_WORKER_TIMEOUT": "timeout"}
        reply = {"error": code.get(str(error), "unavailable")}
    except TimeoutError:
        reply = {"error": "timeout"}
    except (OSError, wire.WorkerUnavailable, ValueError):
        return
    payload = json.dumps(reply, ensure_ascii=False).encode("utf-8")
    if len(payload) <= wire.MAX_REPLY:
        stream.settimeout(2)
        stream.sendall(wire.LENGTH.pack(len(payload)) + payload)


def pin_worker_image():
    image = os.environ.get("FILE_WORKER_IMAGE")
    if not shutil.which("docker") or not image or image.startswith("-"):
        raise SystemExit("Configure the local Docker CLI and FILE_WORKER_IMAGE.")
    # Match file_sandbox's local engine and do not resolve the tag again for subsequent jobs.
    with tempfile.TemporaryDirectory(prefix="caps-reader-cli-") as config:
        image_id = subprocess.check_output(
            ["docker", "image", "inspect", "--format", "{{.Id}}", "--", image],
            env={"PATH": os.environ["PATH"], "HOME": config, "DOCKER_CONFIG": config},
            timeout=10, stderr=subprocess.DEVNULL, text=True,
        ).strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
        raise SystemExit("Expected exactly one local worker image.")
    os.environ["FILE_WORKER_IMAGE"] = image_id


def main():
    path = Path(os.environ["CHAT_DOCUMENT_WORKER_SOCKET"])
    if not path.is_absolute() or path.parent.stat().st_mode & 0o022:
        raise SystemExit("Use an absolute socket path in a private directory.")
    pin_worker_image()
    scanner_config()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
        previous = os.umask(0o117)
        try:
            listener.bind(str(path))
        finally:
            os.umask(previous)
        try:
            listener.listen(1)
            while True:
                stream, _ = listener.accept()
                with stream:
                    try:
                        handle(stream)
                    except Exception:
                        # Never log file data, output, environment or native errors.
                        print("Document worker unavailable", file=sys.stderr)
        finally:
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
