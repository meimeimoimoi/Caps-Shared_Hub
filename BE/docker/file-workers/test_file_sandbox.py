"""Integration tests against disposable local worker images and synthetic data only."""
import base64
import importlib.util
import io
import json
import os
from pathlib import Path
import socket
import subprocess
import threading
import time
import types
import uuid
import zipfile

import pytest

SPEC = importlib.util.spec_from_file_location("sandbox_under_test", Path(__file__).parents[1] / "scripts/file_sandbox.py")
sandbox = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sandbox)


@pytest.mark.parametrize(
    ("status", "output", "expected"),
    [
        (0, "Scanning {path} found no threats.", b"stream: OK"),
        (2, "Scanning {path} found 1 threats.\nThreat : SyntheticDetection", b"stream: Defender FOUND"),
        (2, "[Failed][0x80070002] The system cannot find the file specified.", b"stream: Defender ERROR"),
        (0, "Scan finished.", b"stream: Defender ERROR"),
    ],
)
def test_defender_verdict_uses_scan_output_not_only_exit_code(tmp_path, status, output, expected):
    spec = importlib.util.spec_from_file_location(
        "defender_scanner", Path(__file__).parents[1] / "scripts/scanner_signatures.py"
    )
    scanner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scanner)
    path = tmp_path / "ordinary.bin"
    path.write_bytes(b"ordinary synthetic document")
    assert scanner.classify_scan(path, status, output.format(path=path)) == expected


def test_defender_auto_sync(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        "defender_scanner", Path(__file__).parents[1] / "scripts/scanner_signatures.py"
    )
    scanner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scanner)
    path = tmp_path / "manifest.json"
    now = int(time.time())
    old = "Microsoft Defender 1.0.0.1/1.0.0.1"
    new = "Microsoft Defender 1.0.0.1/1.0.0.2"
    with scanner.DefenderServer((scanner.HOST, 0), scanner.ScannerHandler) as server:
        server.manifest = path
        path.write_text(json.dumps(dict(Port=server.server_address[1], Generation=6,
                                        MinimumGeneration=3, PublishedAt=now-1, EngineVersion=old)))
        initial = path.read_bytes()
        monkeypatch.setattr(scanner, "defender_state", lambda: (new, now))
        monkeypatch.setattr(scanner, "scan", lambda _: scanner.ERROR)
        with pytest.raises(ValueError):
            server.synchronize((new, now))
        assert path.read_bytes() == initial
        monkeypatch.setattr(scanner, "scan", lambda _: scanner.OK)
        server.service_actions()
        state = json.loads(path.read_text())
        assert (state["Generation"], state["MinimumGeneration"], state["EngineVersion"]) == (7, 3, new)
        server.synchronize((new, now))
        assert json.loads(path.read_text()) == state
        monkeypatch.setattr(scanner, "defender_state", lambda: (old, now-1))
        with pytest.raises(ValueError):
            server.synchronize((old, now-1))
        assert json.loads(path.read_text()) == state


@pytest.fixture
def probe(monkeypatch):
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-probe:fix03d")
    monkeypatch.setenv("DUMMY_PARENT_SECRET", "DUMMY_PRIVATE_TEXT")
    name = "caps-file-" + uuid.uuid4().hex
    monkeypatch.setattr(sandbox.uuid, "uuid4", lambda: types.SimpleNamespace(hex=name.removeprefix("caps-file-")))
    return name


def docker(*args):
    # Fresh empty config prevents reading real Docker credentials or contexts.
    import tempfile
    with tempfile.TemporaryDirectory(prefix="caps-test-cli-") as config:
        return subprocess.run(["docker", "--config", config, *args], capture_output=True, timeout=10)


def assert_removed(name):
    result = docker("ps", "--all", "--filter", "name=^/" + name + "$", "--format", "{{.Names}}")
    assert result.returncode == 0 and not result.stdout.strip()


def test_local_scanner_rejects_before_serialization(monkeypatch):
    port = os.environ.get("CAPS_LOCAL_SCANNER_TEST_PORT")
    if port is None:
        pytest.skip("Requires the local Defender scanner.")
    monkeypatch.setenv("FILE_WORKER_LOCAL_SCAN_PORT", port)
    sandbox._scan_file(b"ordinary test document", time.monotonic() + 5, None)

    def unexpected_payload():
        pytest.fail("Rejected content must not reach parser job serialization.")

    with pytest.raises(sandbox.SandboxError, match="^FILE_SCAN_REJECTED$"):
        sandbox.run_job(
            unexpected_payload,
            scan_content=br"X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
        )


def test_effective_os_limits_and_no_secrets_network_or_host_mounts(probe, tmp_path):
    canary = tmp_path / "dummy-canary"
    canary.write_text("DUMMY_PRIVATE_TEXT")
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        result = sandbox.run_job({"operation": "probe", "port": listener.getsockname()[1], "canary": str(canary)})
    assert result["uid"] == 65532
    assert result["nofile"] == [256, 256]
    assert result["root_denied"] and result["no_new_privileges"] and result["seccomp"]
    assert any(line.split()[1] == "/" and "ro" in line.split()[3].split(",") for line in result["mounts"].splitlines())
    assert result["dummy_secret"] is None and not result["connected"] and not result["canary_readable"]
    assert result["network_interfaces"] == ["lo"]
    assert result["caps"].split()[1] == "0000000000000000"
    assert int(result["limits"]["memory.max"]) == 512 * 1024 * 1024
    assert int(result["limits"]["memory.swap.max"]) == 0
    assert int(result["limits"]["pids.max"]) == 64
    quota, period = result["limits"]["cpu.max"].split()
    assert int(quota) == int(period)
    assert any(" /work " in line and "size=229376k" in line for line in result["mounts"].splitlines())
    assert any(" /tmp " in line and "size=32768k" in line for line in result["mounts"].splitlines())
    assert_removed(probe)


def test_deadline_kills_detached_descendant_and_next_job_works(probe):
    started = time.monotonic()
    with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_TIMEOUT"):
        sandbox.run_job({"operation": "hang"}, timeout=2)
    assert time.monotonic() - started < 12
    assert_removed(probe)
    assert sandbox.run_job({"operation": "probe"})["uid"] == 65532
    assert_removed(probe)


@pytest.mark.parametrize("stream", ["stdout", "stderr"])
def test_overflow_stops_job_without_echoing_payload(probe, monkeypatch, stream):
    monkeypatch.setattr(sandbox, "MAX_OUTPUT" if stream == "stdout" else "MAX_STDERR", 2048)
    with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_OUTPUT_LIMIT") as error:
        sandbox.run_job({"operation": stream}, timeout=5)
    assert "DUMMY_PRIVATE_TEXT" not in str(error.value)
    assert_removed(probe)


@pytest.mark.parametrize("operation,code", [("bad_json", "INVALID_OUTPUT"), ("fail", "FAILED")])
def test_bad_worker_result_is_redacted(probe, operation, code):
    with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_" + code):
        sandbox.run_job({"operation": operation})
    assert_removed(probe)


def test_bounded_queue_rejects_second_job(probe):
    assert sandbox._SLOT.acquire(blocking=False)
    try:
        with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_BUSY"):
            sandbox.run_job({"operation": "probe"})
    finally:
        sandbox._SLOT.release()
    assert_removed(probe)


def test_absent_image_fails_closed_and_slot_recovers(monkeypatch):
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-nonexistent-fixture:fix03d")
    with pytest.raises(sandbox.SandboxError):
        sandbox.run_job({"operation": "probe"})
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-probe:fix03d")
    assert sandbox.run_job({"operation": "probe"})["uid"] == 65532


@pytest.mark.parametrize("value", [0, -1, float("nan"), float("inf")])
def test_invalid_deadline_never_launches(monkeypatch, value):
    with pytest.raises(sandbox.SandboxError, match="TIMEOUT"):
        sandbox.run_job({}, timeout=value)


def test_real_docx_worker_roundtrip(monkeypatch):
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as doc:
        doc.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Dummy tax document</w:t></w:r></w:p></w:body></w:document>')
    result = sandbox.run_job({"operation": "crawler_docx", "data": base64.b64encode(stream.getvalue()).decode(), "options": {}})
    assert result["text"] == "Dummy tax document"


def test_real_ai_pdf_worker_roundtrip(monkeypatch):
    import pymupdf
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    with pymupdf.open() as doc:
        page = doc.new_page(width=144, height=144)
        page.insert_text((10, 20), "Dummy tax document")
        data = doc.tobytes()
    result = sandbox.run_job({"operation": "ai_extract", "data": base64.b64encode(data).decode(),
        "options": {"OCR_ENABLED": False}, "arguments": {"max_pages": 10, "ocr_max_pages": 5, "min_text_chars": 1}})
    assert result["ok"] and "Dummy" in result["text"]


def test_request_disconnect_cancels_real_worker(probe):
    import asyncio
    from app.api.file_job_cancellation import FileJobCancellationMiddleware
    from app.core.file_job_context import current_file_cancel
    async def scenario():
        calls = 0
        async def receive():
            nonlocal calls
            calls += 1
            if calls == 1:
                return {"type": "http.request", "body": b"{}", "more_body": False}
            await asyncio.sleep(1)
            return {"type": "http.disconnect"}
        async def app(scope, recv, send):
            await recv()
            with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_CANCELLED"):
                await asyncio.to_thread(sandbox.run_job, {"operation": "hang"},
                    timeout=10, cancel_event=current_file_cancel.get())
        await FileJobCancellationMiddleware(app)({"type": "http", "path": "/api/v1/cv/extract"}, receive, None)
        assert current_file_cancel.get() is None
    asyncio.run(scenario())
    assert_removed(probe)


def test_production_ai_and_crawler_adapters_use_worker_not_parent_native_parser(monkeypatch):
    from pydantic_settings import BaseSettings
    from unittest.mock import patch
    init = BaseSettings.__init__
    def without_files(self, *args, **kwargs):
        kwargs["_env_file"] = None
        return init(self, *args, **kwargs)
    monkeypatch.setattr(BaseSettings, "__init__", without_files)
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    monkeypatch.setenv("INTERNAL_API_KEY", "")
    import pymupdf
    from app.core import isolated_document_extractor as adapter
    from app.modules.cv_screening.extractor import CvExtractor
    with pymupdf.open() as doc:
        page = doc.new_page()
        page.insert_text((20, 40), "Dummy tax CV with synthetic employment and no personal information.")
        data = doc.tobytes()
    with patch("app.core.document_extractor.extract_document_text", side_effect=AssertionError("parent native parser ran")), \
         patch.object(CvExtractor, "_extract_from_text", return_value="provider-stub") as provider:
        assert CvExtractor.extract(data, "CV") == "provider-stub"
        assert "Dummy tax CV" in provider.call_args.args[1]
    # The shared sandbox also executes the legal-document PDF reader without importing crawler settings.
    result = sandbox.run_job({"operation": "crawler_pdf_text", "data": base64.b64encode(data).decode(), "options": {}})
    assert "Dummy tax CV" in result["text"]


def test_busy_slot_does_not_serialize_or_encode_input(probe):
    assert sandbox._SLOT.acquire(blocking=False)
    called = []
    try:
        with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_BUSY"):
            sandbox.run_job(lambda: called.append(True))
    finally:
        sandbox._SLOT.release()
    assert called == []


def test_serialization_error_is_redacted_and_slot_recovers(probe):
    def bad_input():
        raise ValueError("DUMMY_PRIVATE_TEXT")
    with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_INPUT_LIMIT"):
        sandbox.run_job(bad_input)
    assert sandbox.run_job({"operation": "probe"})["uid"] == 65532


def test_unverified_cleanup_quarantines_slot_until_parent_restart(probe, monkeypatch):
    monkeypatch.setattr(sandbox, "_SLOT", threading.BoundedSemaphore(1))
    try:
        with monkeypatch.context() as controls:
            # The real worker runs; only its Docker cleanup/control replies are simulated as unavailable.
            controls.setattr(sandbox.subprocess, "run", lambda *args, **kwargs:
                types.SimpleNamespace(returncode=1, stdout=b""))
            with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_CLEANUP_FAILED"):
                sandbox.run_job({"operation": "probe"})
            with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_BUSY"):
                sandbox.run_job({"operation": "probe"})
    finally:
        assert docker("rm", "--force", probe).returncode == 0
    assert_removed(probe)


def test_image_watchdog_stops_worker_without_waiting_for_parent_deadline(probe):
    started = time.monotonic()
    with pytest.raises(sandbox.SandboxError, match="FILE_WORKER_FAILED"):
        sandbox.run_job({"operation": "hang"}, timeout=10)
    assert time.monotonic() - started < 9
    assert_removed(probe)


def test_real_ocr_engines_process_only_small_synthetic_image(monkeypatch):
    import pymupdf
    monkeypatch.setenv("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    with pymupdf.open() as doc:
        page = doc.new_page(width=300, height=100)
        page.insert_text((15, 55), "DUMMY TAX DOCUMENT", fontsize=20)
        image = page.get_pixmap(dpi=144).tobytes("png")
    result = sandbox.run_job({"operation": "ai_extract", "data": base64.b64encode(image).decode(),
        "options": {"OCR_ENABLED": True, "OCR_LANGUAGE": "eng", "OCR_DPI": 200},
        "arguments": {"max_pages": 1, "ocr_max_pages": 1, "min_text_chars": 1}})
    assert result["ok"] and result["is_ocr"] and "DOCUMENT" in result["text"].upper()
    with pymupdf.open() as doc:
        page = doc.new_page(width=300, height=100)
        page.insert_image(page.rect, stream=image)
        scan = doc.tobytes()
    result = sandbox.run_job({"operation": "crawler_pdf", "data": base64.b64encode(scan).decode(),
        "options": {"OCR_ENABLED": True, "OCR_DPI": 200, "OCR_MAX_PAGES": 60}})
    assert not result["ocr_required"] and "DOCUMENT" in result["text"].upper()
