"""One bounded request per connection to the host's socket-activated parser."""
import json
import socket
import struct

OPERATIONS = ("crawler_docx", "crawler_pdf", "crawler_pdf_text", "crawler_pdf_ocr", "crawler_appendix")
HEADER = struct.Struct("!BIBHB")
LENGTH = struct.Struct("!I")
MAX_BYTES = 20 * 1024 * 1024
MAX_REPLY = 8 * 1024 * 1024 + 1024


def read_exact(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("FILE_WORKER_UNAVAILABLE")
    return data


def request(path, content, operation, options):
    try:
        header = HEADER.pack(OPERATIONS.index(operation), len(content), bool(options["OCR_ENABLED"]),
                             options["OCR_DPI"], options["OCR_MAX_PAGES"])
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(95)
            client.connect(path)
            client.sendall(header)
            client.sendall(content)
            with client.makefile("rb") as stream:
                size, = LENGTH.unpack(read_exact(stream, LENGTH.size))
                if not 0 < size <= MAX_REPLY:
                    raise ValueError
                reply = json.loads(read_exact(stream, size))
    except (OSError, ValueError, struct.error):
        raise RuntimeError("FILE_WORKER_UNAVAILABLE") from None
    if reply.get("error") in ("FILE_SCAN_REJECTED", "FILE_SCAN_UNAVAILABLE", "FILE_WORKER_TIMEOUT"):
        raise RuntimeError(reply["error"])
    if not isinstance(reply.get("result"), dict):
        raise RuntimeError("FILE_WORKER_UNAVAILABLE")
    return reply["result"]
