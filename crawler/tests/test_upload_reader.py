"""Small mocked internal downloads; no HTTP client or local configuration is used."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src import upload_reader as reader  # noqa: E402


class Response:
    def __init__(self, chunks, headers=None):
        self.headers = headers or {}
        self.chunks = chunks
        self.closed = False
        self.read = 0

    def iter_content(self, chunk_size):
        assert chunk_size == reader.CHUNK_BYTES
        for chunk in self.chunks:
            self.read += 1
            yield chunk

    def close(self):
        self.closed = True


def test_exact_size_succeeds_and_closes(monkeypatch):
    monkeypatch.setattr(reader, "MAX_UPLOAD_BYTES", 4)
    response = Response([b"ab", b"", b"cd"])
    assert reader.read_upload_response(response) == b"abcd"
    assert response.closed


def test_declared_oversize_is_rejected_without_read(monkeypatch):
    monkeypatch.setattr(reader, "MAX_UPLOAD_BYTES", 4)
    response = Response([b"x"], {"Content-Length": "5"})
    with pytest.raises(ValueError, match="^UPLOAD_SIZE_LIMIT$"):
        reader.read_upload_response(response)
    assert response.closed and response.read == 0


@pytest.mark.parametrize("length", [None, "1", "invalid", "-1"])
def test_actual_bytes_are_limited_regardless_of_header(monkeypatch, length):
    monkeypatch.setattr(reader, "MAX_UPLOAD_BYTES", 4)
    response = Response([b"ab", b"cde", b"never-read"], {"Content-Length": length} if length else {})
    with pytest.raises(ValueError, match="^UPLOAD_SIZE_LIMIT$"):
        reader.read_upload_response(response)
    assert response.closed and response.read == 2


def test_http_compression_is_rejected_before_decompression():
    response = Response([b"never-read"], {"Content-Encoding": "gzip"})
    with pytest.raises(ValueError, match="UPLOAD_ENCODING_NOT_SUPPORTED"):
        reader.read_upload_response(response)
    assert response.closed and response.read == 0


def test_stream_error_still_closes_response():
    def broken():
        yield b"a"
        raise OSError("fixture transport failure")
    response = Response(broken())
    with pytest.raises(OSError):
        reader.read_upload_response(response)
    assert response.closed
