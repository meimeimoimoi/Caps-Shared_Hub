"""Crawler adapter and local launcher. Only bounded parser inputs cross the Unix socket."""
import base64
import json
import os
from pathlib import Path
import re
import select
import socket
import struct
import subprocess
import sys

SOCKET = Path("/run/caps/crawler.sock")
OPERATIONS = ("crawler_docx", "crawler_pdf", "crawler_pdf_text", "crawler_pdf_ocr")
HEADER = struct.Struct("!IB?HH")  # bytes, operation, OCR enabled, DPI, maximum pages
LENGTH = struct.Struct("!I")
MAX_FILE = 20 * 1024 * 1024
MAX_REPLY = 8 * 1024 * 1024


class SandboxError(RuntimeError):
    pass


def receive(stream, size):
    result = bytearray()
    while len(result) < size:
        chunk = stream.recv(min(65536, size - len(result)))
        if not chunk:
            raise ConnectionError
        result.extend(chunk)
    return result


def run_job(payload, *, scan_content):
    """Implement the crawler launcher interface without exposing the Docker API."""
    if not 0 < len(scan_content) <= MAX_FILE:
        raise SandboxError("FILE_WORKER_INPUT_LIMIT")
    try:
        job = payload()
        options = job["options"]
        header = HEADER.pack(len(scan_content), OPERATIONS.index(job["operation"]),
                             options["OCR_ENABLED"], options["OCR_DPI"], options["OCR_MAX_PAGES"])
        with socket.socket(socket.AF_UNIX) as stream:
            stream.settimeout(5)
            stream.connect(str(SOCKET))
            stream.sendall(header)
            stream.sendall(scan_content)
            stream.settimeout(70)
            size, = LENGTH.unpack(receive(stream, LENGTH.size))
            if not 0 < size <= MAX_REPLY:
                raise SandboxError("FILE_WORKER_OUTPUT_LIMIT")
            reply = json.loads(receive(stream, size))
        if "error" in reply:
            raise SandboxError(reply["error"])
        return reply["result"]
    except (OSError, ValueError, KeyError, struct.error):
        raise SandboxError("FILE_WORKER_UNAVAILABLE") from None


class Disconnected:
    def __init__(self, stream):
        self.stream = stream

    def is_set(self):
        return bool(select.select([self.stream], [], [], 0)[0])


def handle(stream):
    import file_sandbox

    stream.settimeout(5)
    size, op, enabled, dpi, pages = HEADER.unpack(receive(stream, HEADER.size))
    if not (0 < size <= MAX_FILE and op < len(OPERATIONS) and 1 <= dpi <= 300 and 1 <= pages <= 60):
        return
    data = receive(stream, size)
    try:
        result = file_sandbox.run_job(
            lambda: {"operation": OPERATIONS[op], "data": base64.b64encode(data).decode("ascii"),
                     "options": {"OCR_ENABLED": enabled, "OCR_DPI": dpi, "OCR_MAX_PAGES": pages}},
            cancel_event=Disconnected(stream), scan_content=data,
        )
        reply = {"result": result}
    except file_sandbox.SandboxError as error:
        reply = {"error": str(error)}
    output = json.dumps(reply, ensure_ascii=False).encode()
    if len(output) > MAX_REPLY:
        output = b'{"error":"FILE_WORKER_OUTPUT_LIMIT"}'
    stream.sendall(LENGTH.pack(len(output)) + output)


def main():
    # Resolve only the locally built image. Clients cannot choose an image or Docker arguments.
    image = subprocess.check_output(
        ["docker", "image", "inspect", "--format", "{{.Id}}", "caps-file-python:fix03d"],
        text=True, timeout=4,
    ).strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
        raise SystemExit("Build the parser image with build-file-workers.ps1 -PythonOnly.")
    if sys.argv[1:] == ["--check"]:
        raise SystemExit(0 if SOCKET.is_socket() else 1)
    os.environ["FILE_WORKER_IMAGE"] = image
    os.umask(0o077)
    if SOCKET.is_socket():
        SOCKET.unlink()
    with socket.socket(socket.AF_UNIX) as listener:
        listener.bind(str(SOCKET))
        listener.listen(1)
        while True:
            stream, _ = listener.accept()
            with stream:
                try:
                    handle(stream)
                except OSError:
                    # The client disconnected or timed out. Never log document data.
                    continue


if __name__ == "__main__":
    main()
