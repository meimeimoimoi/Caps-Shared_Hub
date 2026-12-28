"""Security boundaries exercised without contacting public sources or production."""
import asyncio
import io
import sys
from pathlib import Path

import pytest
import requests

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "crawler"))

import worker
from src import file_processing, parser_socket, public_download


def test_redirect_target_checked_before_transport(monkeypatch):
    session = public_download.PublicSession()
    visited = []

    def redirect(request, **kwargs):
        visited.append(request.url)
        response = requests.Response()
        response.url, response.request, response.status_code = request.url, request, 302
        response.headers["Location"] = "https://unlisted.example/document"
        response._content = b""
        return response

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", lambda _, *a, **kw: redirect(*a, **kw))
    with pytest.raises(ValueError, match="CRAWLER_DESTINATION_DENIED"):
        session.get("https://vbpl.vn/document")
    assert visited == ["https://vbpl.vn/document"]


def test_download_limit_preserves_previous_file_and_cleans_partial(tmp_path):
    dest = tmp_path / "document"
    public_download.save_chunks(dest, [b"ab", b"cd"], 4)
    with pytest.raises(ValueError, match="DOWNLOAD_SIZE_LIMIT"):
        public_download.save_chunks(dest, [b"abc", b"de"], 4)
    assert dest.read_bytes() == b"abcd"
    assert list(tmp_path.iterdir()) == [dest]


def test_local_parser_requires_scanner(monkeypatch):
    for key in ("CRAWLER_PARSER_SOCKET", "FILE_WORKER_SCAN_MANIFEST", "FILE_WORKER_LOCAL_SCAN_PORT"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(file_processing, "_launcher", object())
    with pytest.raises(RuntimeError, match="FILE_SCAN_UNAVAILABLE"):
        file_processing.process_file(b"sample", "crawler_docx")


def test_generic_error_does_not_reach_ingestion_or_log(monkeypatch, caplog):
    posted = []
    marker = "private-fixture"
    monkeypatch.setattr(worker, "download_upload", lambda _: object())
    monkeypatch.setattr(worker, "read_upload_response", lambda _: (_ for _ in ()).throw(ValueError(marker)))
    monkeypatch.setattr(worker, "call", lambda *a, **kw: posted.append(kw["json"]))
    worker.handle_parse({"documentId": "fixture"})
    assert posted == [{"error": "Could not read the file: CRAWLER_PROCESSING_FAILED"}]
    assert marker not in caplog.text


@pytest.mark.parametrize("verdict", ["clean", "rejected", "unavailable"])
def test_host_scans_same_bytes_before_running_parser(monkeypatch, verdict):
    monkeypatch.syspath_prepend(str(ROOT / "BE/docker/scripts"))
    import crawler_file_worker as host

    seen = []
    def scanner(path, data, deadline):
        seen.append(("scan", data))
        if verdict == "rejected":
            raise host.file_sandbox.SandboxError("FILE_SCAN_REJECTED")
        if verdict == "unavailable":
            raise OSError

    def sandbox(payload):
        import base64
        job = payload()
        seen.append(("parse", base64.b64decode(job["data"])))
        return job["operation"]

    monkeypatch.setenv("CRAWLER_CLAMD_SOCKET", "/fixture/clamd")
    monkeypatch.setattr(host, "scan_clamd", scanner)
    monkeypatch.setattr(host.file_sandbox, "run_job", sandbox)
    data = b"sample"
    frame = io.BytesIO(parser_socket.HEADER.pack(0, len(data), 1, 200, 10) + data)
    if verdict == "clean":
        assert host.execute(frame) == "crawler_docx"
        assert seen == [("scan", data), ("parse", data)]
    else:
        with pytest.raises(RuntimeError, match="FILE_SCAN_" + verdict.upper()):
            host.execute(frame)
        assert seen == [("scan", data)]


def test_internal_request_refuses_redirect(monkeypatch):
    response = requests.Response()
    response.status_code = 302
    response.headers["Location"] = "https://unlisted.example/"
    response._content_consumed = True

    def redirect(*args, **kwargs):
        assert kwargs["allow_redirects"] is False
        return response

    monkeypatch.setattr(requests, "request", redirect)
    with pytest.raises(RuntimeError, match="INGESTION_REDIRECT_DENIED"):
        worker.call("GET", "/internal/fixture")


def test_crawl_failure_keeps_query_and_exception_private(monkeypatch, caplog):
    posted = []
    marker = "private-fixture"

    def fail(*args):
        raise requests.ConnectionError("https://vbpl.vn/?key=" + marker)

    monkeypatch.setattr(worker.config, "start_new_run", lambda: None)
    monkeypatch.setattr(worker, "run_crawl", fail)
    monkeypatch.setattr(worker, "complete", lambda *args: posted.append(args))
    with caplog.at_level("INFO"):
        worker.handle_crawl({"crawlJobId": "job-fixture", "keywordPlan": marker})
    assert posted == [("job-fixture", "FAILED", 0, {"error": "CRAWLER_REQUEST_FAILED"})]
    assert marker not in caplog.text


def test_cli_keyword_counts_remain_visible(capsys):
    worker.scraper_agent._log_keyword_report(
        [{"group": "group", "keyword": "fixture", "vbpl": {"listed": 1, "matched": 1, "new": 1, "already": 0}}],
        count_only=True,
    )
    assert "TONG: 1" in capsys.readouterr().out


def test_detail_navigation_failure_does_not_publish_browser_diagnostics():
    from src import search_client

    class FailedPage:
        async def goto(self, url, wait_until, timeout):
            if wait_until == "domcontentloaded":
                raise search_client.PlaywrightTimeoutError("timeout")
            raise RuntimeError("private-fixture")

    assert asyncio.run(search_client._goto(FailedPage(), "https://vbpl.vn/")) == "CRAWLER_REQUEST_FAILED"
