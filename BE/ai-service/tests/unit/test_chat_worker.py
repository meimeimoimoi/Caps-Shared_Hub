"""Use synthetic attachments and a private worker channel. No AI, retrieval or external scanner."""
import base64
import io
import os
from pathlib import Path
import socket
import sys
import threading
import time
from unittest.mock import Mock
import zipfile

from fastapi.testclient import TestClient
import pytest

from app.chat_document_reader import app
from app.config import settings
from app.core import chat_worker as wire
from app.core import isolated_document_extractor as extractor

SCRIPTS = Path(__file__).resolve().parents[3] / "docker/scripts"
sys.path.insert(0, str(SCRIPTS))
import chat_document_worker as worker  # noqa: E402

ROOT = "/api/v1/chat/documents/"
TEXT = "Chi phí dịch vụ tháng ba là 150000 đồng. fixture@example.test"


def docx():
    with io.BytesIO() as output:
        with zipfile.ZipFile(output, "w") as file:
            file.writestr("word/document.xml",
                          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                          f"<w:body><w:p><w:r><w:t>{TEXT}</w:t></w:r></w:p></w:body></w:document>")
        return output.getvalue()


@pytest.fixture
def reader(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setenv("CHAT_DOCUMENT_READER_KEY", "reader-fixture")
    monkeypatch.delenv("CHAT_DOCUMENT_WORKER_SOCKET", raising=False)
    monkeypatch.delenv("CHAT_DOCUMENT_CLAMD_SOCKET", raising=False)
    monkeypatch.delenv("FILE_WORKER_SCAN_MANIFEST", raising=False)
    monkeypatch.delenv("FILE_WORKER_LOCAL_SCAN_PORT", raising=False)
    monkeypatch.setattr(extractor, "_launcher", None)
    return TestClient(app, headers={"X-Internal-Key": "reader-fixture"})


def send(reader):
    return reader.post(ROOT + "excerpt", json={
        "question": "Chi phí dịch vụ tháng ba là bao nhiêu?",
        "attachments": [{"content_base64": base64.b64encode(docx()).decode()}],
    })


@pytest.fixture
def channel(reader, monkeypatch):
    # Windows has no Python AF_UNIX sockets. Use the same byte protocol over a socket pair.
    threads = []

    def connect(path, deadline):
        client, server = socket.socketpair()

        def serve():
            with server:
                worker.handle(server)

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        threads.append(thread)
        return client

    monkeypatch.setenv("CHAT_DOCUMENT_WORKER_SOCKET", "/fixture/reader.sock")
    monkeypatch.setattr(wire, "connect", connect)
    yield reader
    for thread in threads:
        thread.join(3)
        assert not thread.is_alive()


def test_missing_production_socket_blocks_probe_and_direct_upload(reader):
    assert reader.get(ROOT + "capabilities").status_code == 503
    assert send(reader).status_code == 503
    assert reader.get("/healthz").status_code == 200


def test_unavailable_endpoint_blocks_upload(reader, monkeypatch):
    monkeypatch.setenv("CHAT_DOCUMENT_WORKER_SOCKET", "/missing/reader.sock")
    assert reader.get(ROOT + "capabilities").status_code == 503
    assert send(reader).status_code == 503


def test_conflicting_scanner_configuration_rejected(reader, monkeypatch):
    monkeypatch.setenv("CHAT_DOCUMENT_CLAMD_SOCKET", "/fixture/clamd.sock")
    monkeypatch.setenv("FILE_WORKER_SCAN_MANIFEST", "/fixture/manifest.json")
    with pytest.raises(wire.WorkerUnavailable):
        worker.scanner_config()


def test_worker_image_resolved_once_without_inheriting_credentials(monkeypatch):
    monkeypatch.setenv("FILE_WORKER_IMAGE", "fixture:latest")
    monkeypatch.setenv("CHAT_DOCUMENT_READER_KEY", "fixture-key")
    monkeypatch.setattr(worker.shutil, "which", lambda _: "docker")
    image_id = "sha256:" + "f" * 64
    inspect = Mock(return_value=image_id + "\n")
    monkeypatch.setattr(worker.subprocess, "check_output", inspect)
    worker.pin_worker_image()
    assert os.environ["FILE_WORKER_IMAGE"] == image_id
    assert "CHAT_DOCUMENT_READER_KEY" not in inspect.call_args.kwargs["env"]


def test_wrong_key_does_not_connect(channel, monkeypatch):
    connect = Mock()
    monkeypatch.setattr(wire, "connect", connect)
    assert channel.get(ROOT + "capabilities", headers={"X-Internal-Key": "bad"}).status_code == 401
    connect.assert_not_called()


def test_missing_scanner_closes_before_transfer(channel, monkeypatch):
    run = Mock()
    monkeypatch.setattr(worker.sandbox, "run_job", run)
    assert channel.get(ROOT + "capabilities").status_code == 503
    assert send(channel).status_code == 503
    run.assert_not_called()


@pytest.mark.parametrize("code,status", [
    ("FILE_SCAN_REJECTED", 400), ("FILE_SCAN_UNAVAILABLE", 503),
    ("FILE_WORKER_TIMEOUT", 504), ("FILE_WORKER_FAILED", 503),
])
def test_fail_closed_without_exposing_file(channel, monkeypatch, code, status):
    monkeypatch.setattr(worker, "scanner_config", lambda: None)
    monkeypatch.setattr(worker.sandbox, "run_job", Mock(side_effect=worker.sandbox.SandboxError(code)))
    response = send(channel)
    assert response.status_code == status
    assert "fixture@example.test" not in response.text
    assert "content_base64" not in response.text


def test_executor_scans_same_bytes_and_returns_only_filtered_text(channel, monkeypatch):
    monkeypatch.setattr(worker, "scanner_config", lambda: None)

    def run(payload, *, scan_content, timeout, cancel_event):
        assert scan_content == base64.b64decode(payload()["data"])
        assert payload()["operation"] == "ai_extract"
        assert set(payload()) == {"data", "operation", "arguments"}
        assert 0 < timeout <= 60 and not cancel_event.is_set()
        return {"ok": True, "text": TEXT, "kind": "docx"}

    monkeypatch.setattr(worker.sandbox, "run_job", run)
    assert channel.get(ROOT + "capabilities").json() == {"protocol": "chat-document-reader-v1"}
    response = send(channel)
    assert response.status_code == 200
    assert "150000" in response.json()["excerpt"]
    assert "fixture@example.test" not in response.text


def test_rejects_oversize_header_before_reading_body():
    client, server = socket.socketpair()
    with client, server:
        client.sendall(wire.HEADER.pack(wire.MAX_BYTES + 1, time.monotonic() + 3, 1, 1, 20, 100))
        with pytest.raises(wire.WorkerUnavailable):
            worker.extract(server, None)


def test_disconnected_client_cancels_job():
    client, server = socket.socketpair()
    with server:
        client.close()
        assert worker.Disconnected(server).is_set()


@pytest.mark.skipif(not hasattr(socket, "AF_UNIX"), reason="Linux-only Unix sockets")
@pytest.mark.parametrize("answer,status", [
    (b"stream: OK\0", 200), (b"stream: Synthetic FOUND\0", 400), (b"unexpected\0", 503)
])
def test_linux_reader_and_scanner_sockets(reader, tmp_path, monkeypatch, answer, status):
    path, scanner_path = str(tmp_path / "r"), str(tmp_path / "s")
    monkeypatch.setenv("CHAT_DOCUMENT_WORKER_SOCKET", path)
    monkeypatch.setenv("CHAT_DOCUMENT_CLAMD_SOCKET", scanner_path)
    run = Mock(return_value={"ok": True, "text": TEXT, "kind": "docx"})
    monkeypatch.setattr(worker.sandbox, "run_job", run)
    scanned = bytearray()

    def serve():
        with listener.accept()[0] as stream:
            worker.handle(stream)

    def scan():
        with scanner.accept()[0] as stream:
            deadline = time.monotonic() + 4
            assert wire.receive(stream, 10, deadline) == b"zINSTREAM\0"
            while size := wire.LENGTH.unpack(wire.receive(stream, 4, deadline))[0]:
                scanned.extend(wire.receive(stream, size, deadline))
            stream.sendall(answer)

    with socket.socket(socket.AF_UNIX) as listener, socket.socket(socket.AF_UNIX) as scanner:
        for s, name in ((listener, path), (scanner, scanner_path)):
            s.bind(name)
            s.listen(1)
            s.settimeout(5)
        threads = [threading.Thread(target=f, daemon=True) for f in (serve, scan)]
        for thread in threads:
            thread.start()
        response = send(reader)
        for thread in threads:
            thread.join(6)
        assert response.status_code == status
        assert TEXT.encode() in scanned
        assert run.call_count == (1 if status == 200 else 0)


@pytest.mark.skipif(os.getenv("CAPS_RUN_CHAT_WORKER_TEST") != "1", reason="requires local FIX-03 Docker image")
def test_real_offline_docx_worker(channel, monkeypatch):
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    monkeypatch.setattr(worker, "scanner_config", lambda: "/fixture/scan")
    scan = Mock()
    monkeypatch.setattr(worker, "scan_clamd", scan)
    response = send(channel)
    scan.assert_called_once()
    assert response.status_code == 200
    assert "150000" in response.json()["excerpt"]
    assert "fixture@example.test" not in response.text
