"""Bound internal file downloads before constructing the complete byte buffer."""

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
CHUNK_BYTES = 64 * 1024


def read_upload_response(response) -> bytes:
    try:
        encoding = response.headers.get("Content-Encoding", "").strip().lower()
        if encoding not in ("", "identity"):
            raise ValueError("UPLOAD_ENCODING_NOT_SUPPORTED")
        declared = response.headers.get("Content-Length", "")
        if declared.isdigit() and (len(declared) > 20 or int(declared) > MAX_UPLOAD_BYTES):
            raise ValueError("UPLOAD_SIZE_LIMIT")
        content = bytearray()
        for chunk in response.iter_content(chunk_size=CHUNK_BYTES):
            if len(content) + len(chunk) > MAX_UPLOAD_BYTES:
                raise ValueError("UPLOAD_SIZE_LIMIT")
            content.extend(chunk)
        return bytes(content)
    finally:
        response.close()
