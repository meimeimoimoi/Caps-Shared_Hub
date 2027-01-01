"""Tests for the ingestion worker: export files sent to the BE and text read from DOCX uploads."""

import io
import json
import sys
import zipfile
import pytest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import worker  # noqa: E402


@pytest.fixture(autouse=True)
def file_worker_unit_boundary(monkeypatch):
    """Keep worker callback tests independent of Docker; sandbox integration tests cover the real boundary."""
    from src.docx_reader import docx_text

    def process(content, operation):
        assert operation == "crawler_docx"
        text = docx_text(content)
        return {"text": text, "contentJson": worker.parse_legal_text(text).to_content_json()}

    monkeypatch.setattr(worker, "process_file", process)


def test_export_payloads_yields_json_files_listed_in_manifest(tmp_path):
    payload = {"schema_version": 2, "legal_source": {"document_number": "1/2024/TT-BTC"}}
    (tmp_path / "thong_tu").mkdir()
    (tmp_path / "thong_tu" / "1-2024-tt-btc.json").write_text(json.dumps(payload), encoding="utf-8")
    manifest = {
        "schema_version": 2,
        "documents": [
            {"file": "thong_tu/1-2024-tt-btc.json", "document_number": "1/2024/TT-BTC"},
            # Markdown-only export: nothing to send
            {"md_file": "thong_tu/2-2024-tt-btc.md", "document_number": "2/2024/TT-BTC"},
        ],
    }
    (tmp_path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    pairs = list(worker.export_payloads(tmp_path))

    assert [(entry["document_number"], body) for entry, body in pairs] == [("1/2024/TT-BTC", payload)]


def test_export_payloads_without_manifest_sends_nothing(tmp_path):
    assert list(worker.export_payloads(tmp_path)) == []


def _docx(*paragraphs: str) -> bytes:
    body = "".join(paragraphs)
    xml = (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as package:
        package.writestr("word/document.xml", xml)
    return buffer.getvalue()


def _p(*runs: str) -> str:
    return "<w:p>" + "".join(f'<w:r><w:t xml:space="preserve">{r}</w:t></w:r>' for r in runs) + "</w:p>"


def test_docx_text_joins_runs_and_keeps_one_line_per_paragraph():
    content = _docx(_p("Điều 1.", " Phạm vi điều chỉnh"), "<w:p><w:r><w:t>a)</w:t><w:tab/><w:t>Điểm</w:t></w:r></w:p>")

    assert worker.docx_text(content) == "Điều 1. Phạm vi điều chỉnh\na)\tĐiểm"


def test_docx_text_is_split_into_articles():
    content = _docx(
        _p("Điều 1. Phạm vi điều chỉnh"),
        _p("Thông tư này quy định về thuế."),
        _p("Điều 2. Đối tượng áp dụng"),
        _p("1. Doanh nghiệp."),
    )

    parsed = worker.parse_legal_text(worker.docx_text(content)).to_content_json()

    assert parsed["parse_status"] == "PARSED"
    articles = [a["number"] for c in parsed["chapters"] for a in c["articles"]]
    assert articles == ["1", "2"]


def test_parse_upload_rejects_unsafe_docx_without_posting_content(monkeypatch):
    import requests

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as package:
        package.writestr("word/document.xml", '<!DOCTYPE document><document/>')
    response = requests.Response()
    response.status_code = 200
    response.headers["Content-Type"] = worker.DOCX_TYPE
    response._content = buffer.getvalue()
    response._content_consumed = True
    posted = []
    monkeypatch.setattr(worker, "download_upload", lambda _: response)
    monkeypatch.setattr(worker, "call", lambda *args, **kwargs: posted.append((args, kwargs)))

    worker.handle_parse({"documentId": "fixture-unsafe-docx"})

    assert len(posted) == 1
    args, kwargs = posted[0]
    assert args == ("POST", "/internal/documents/fixture-unsafe-docx/content")
    assert kwargs["json"] == {"error": "Could not read the file: DOCX_UNSAFE_XML"}


def test_parse_upload_posts_articles_for_valid_docx(monkeypatch):
    import requests

    response = requests.Response()
    response.status_code = 200
    response.headers["Content-Type"] = worker.DOCX_TYPE
    response._content = _docx(_p("Điều 1. Demo"), _p("1. Fictional content."))
    response._content_consumed = True
    posted = []
    monkeypatch.setattr(worker, "download_upload", lambda _: response)
    monkeypatch.setattr(worker, "call", lambda *args, **kwargs: posted.append((args, kwargs)))

    worker.handle_parse({"documentId": "fixture-valid-docx"})

    assert len(posted) == 1
    assert posted[0][1]["json"]["contentJson"]["parse_status"] == "PARSED"


def test_download_upload_requests_streaming(monkeypatch):
    calls = []
    response = object()
    monkeypatch.setattr(worker, "call", lambda *args, **kwargs: calls.append((args, kwargs)) or response)
    assert worker.download_upload("fixture-id") is response
    assert calls == [(("GET", "/internal/documents/fixture-id/file"), {"stream": True})]


def test_streaming_download_closes_failed_attempt_before_retry(monkeypatch):
    error = _http_error(404)
    closed = []
    calls = []
    success = object()
    monkeypatch.setattr(error.response, "close", lambda: closed.append(True))
    monkeypatch.setattr(worker.time, "sleep", lambda _: None)

    def request(*args, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise error
        return success

    monkeypatch.setattr(worker, "call", request)
    assert worker.download_upload("fixture-retry") is success
    assert closed == [True]
    assert calls == [{"stream": True}, {"stream": True}]


def test_oversized_download_posts_error_without_running_parser(monkeypatch):
    from src import upload_reader

    class Response:
        headers = {"Content-Type": worker.DOCX_TYPE, "Content-Length": "5"}
        closed = False
        def close(self): self.closed = True
        def iter_content(self, **kwargs): raise AssertionError("Oversize response was read")

    response = Response()
    posted = []
    monkeypatch.setattr(upload_reader, "MAX_UPLOAD_BYTES", 4)
    monkeypatch.setattr(worker, "download_upload", lambda _: response)
    monkeypatch.setattr(worker, "docx_text", lambda *_: (_ for _ in ()).throw(AssertionError("Parser ran")))
    monkeypatch.setattr(worker, "call", lambda *args, **kwargs: posted.append(kwargs["json"]))
    worker.handle_parse({"documentId": "fixture-oversized"})
    assert response.closed
    assert posted == [{"error": "Could not read the file: UPLOAD_SIZE_LIMIT"}]


def _payload(related: bool, reasons: list) -> dict:
    return {
        "legal_source": {"metadata": {"related_from": {"doc_id": "1"} if related else None}},
        "knowledge_document": {"ingest": {"pending_reasons": reasons}},
    }


def test_related_document_without_chunks_is_unusable():
    assert worker.unusable_reasons(_payload(True, ["NO_CHUNKS", "OCR_TEXT"])) == ["NO_CHUNKS"]


def test_keyword_match_without_text_is_still_sent_for_review():
    assert worker.unusable_reasons(_payload(False, ["NO_TEXT"])) == []


def test_related_document_needing_review_only_is_sent():
    assert worker.unusable_reasons(_payload(True, ["OCR_TEXT"])) == []


def _http_error(status: int):
    import requests

    response = requests.Response()
    response.status_code = status
    return requests.HTTPError(response=response)


def test_progress_report_stops_the_crawl_when_the_job_was_cancelled(monkeypatch):
    def rejected(*_args, **_kwargs):
        raise _http_error(409)

    monkeypatch.setattr(worker, "call", rejected)
    report = worker.progress_reporter("job-1")

    try:
        report("DETAILS", 1, 3)
    except worker.CrawlCancelled:
        return
    raise AssertionError("CrawlCancelled was not raised")


def test_progress_report_failure_does_not_stop_the_crawl(monkeypatch):
    def broken(*_args, **_kwargs):
        raise _http_error(500)

    monkeypatch.setattr(worker, "call", broken)

    worker.progress_reporter("job-1")("DETAILS", 1, 3)


def test_keyword_plan_message_runs_the_keyword_pipeline(monkeypatch):
    calls = {}
    monkeypatch.setattr(worker.scraper_agent, "run_keyword_pipeline",
                        lambda plan, sources, **kw: calls.update(plan=plan, sources=sources))
    monkeypatch.setattr(worker.scraper_agent, "run_pipeline", lambda **kw: calls.update(single=True))
    plan = {"docTypes": ["Thông tư"], "groups": [{"name": "core", "terms": ["thuế TNDN"]}], "seeds": ["80/2021/TT-BTC"]}

    worker.run_crawl({"sources": ["vbpl"], "keywordPlan": plan}, lambda *a: None)

    assert "single" not in calls and calls["sources"] == ["vbpl"]
    assert [s.term for s in calls["plan"].searches] == ["thuế TNDN", "80/2021/TT-BTC"]


def test_message_without_keyword_plan_runs_the_single_keyword(monkeypatch):
    calls = {}
    monkeypatch.setattr(worker.scraper_agent, "run_pipeline", lambda **kw: calls.update(kw))

    worker.run_crawl({"sources": ["mof"], "topN": 2}, lambda *a: None)

    assert calls["top_n"] == 2 and calls["sources"] == ["mof"]


@pytest.mark.parametrize("ids", [[], [""], ["../123"], [None], ["12"] * 51, "123"])
def test_invalid_selection_never_falls_back_to_keyword_crawl(monkeypatch, ids):
    monkeypatch.setattr(worker.scraper_agent, "run_pipeline", lambda **kw: pytest.fail("unexpected crawl"))
    with pytest.raises(ValueError):
        worker.run_crawl({"sources": ["vbpl"], "vbplDocumentIds": ids}, lambda *args: None)


def test_selected_job_posts_only_valid_checked_documents(tmp_path, monkeypatch):
    from src.models import LegalDocument, SearchResultItem

    agent = worker.scraper_agent
    monkeypatch.setattr(worker.config, "DATA_ROOT", tmp_path)
    for name in ("DATA_DIR", "RAW_HTML_DIR", "PDF_DIR", "TEXT_DIR", "METADATA_FILE"):
        monkeypatch.setattr(worker.config, name, getattr(worker.config, name))

    def fetch(ids, **kwargs):
        assert ids == ["150958", "a1-b2", "777", "404"] and kwargs["selected"]
        return [SearchResultItem(title="Văn bản", detail_url="https://vbpl.vn/van-ban/chi-tiet/" + key,
                                 doc_id=key, api_detail={"id": key}) for key in ids[:3]]

    def detail(item):
        title = "Luật Hôn nhân và Gia đình" if item.doc_id == "777" else "Hướng dẫn kế toán"
        return LegalDocument(so_hieu="01/2025/TT-BTC", tieu_de=title, loai_van_ban="Thông tư",
                             doc_id=item.doc_id, detail_url=item.detail_url,
                             noi_dung_text="Điều 1. " + title if item.doc_id != "a1-b2" else "",
                             text_source="html_page")

    monkeypatch.setattr(agent, "fetch_documents_by_ids", fetch)
    monkeypatch.setattr(agent, "scrape_document_detail", detail)
    monkeypatch.setattr(agent, "ensure_document_text", lambda doc: doc)
    sent = []
    reports = []
    completed = []

    def call(method, path, json):
        from types import SimpleNamespace
        assert method == "POST" and path == "/internal/crawl-jobs/selected/documents"
        assert json["knowledge_document"]["metadata"]["scope"]["classification"] == "RELATED"
        sent.append(json["legal_source"]["metadata"]["source_doc_id"])
        return SimpleNamespace(json=lambda: {"data": {"documentId": "kb-1", "imported": True}})

    monkeypatch.setattr(worker, "progress_reporter", lambda job: lambda *args: reports.append(args[0]))
    monkeypatch.setattr(worker, "call", call)
    monkeypatch.setattr(worker, "complete", lambda *args: completed.append(args))
    worker.handle_crawl({"crawlJobId": "selected", "sources": ["vbpl"],
                         "vbplDocumentIds": ["150958", "150958", "a1-b2", "777", "404"]})

    assert sent == ["150958"]
    assert set(reports) == {"DETAILS", "EXPORTING", "POSTING"}
    assert completed[0][:3] == ("selected", "SUCCEEDED", 1)
    docs = completed[0][3]["documents"]
    assert {d["skipped"][0] for d in docs if "skipped" in d} == {"NO_TEXT", "DETAIL_FAILED", "OUT_OF_SCOPE"}
    assert docs[0]["documentId"] == "kb-1" and docs[0]["imported"]


def test_no_available_selected_documents_reports_failure(monkeypatch):
    monkeypatch.setattr(worker.config, "start_new_run", lambda: None)
    monkeypatch.setattr(worker, "post_export", lambda *a: [])
    monkeypatch.setattr(worker, "run_crawl", lambda *a: [{"skipped": ["DETAIL_FAILED"]}])
    completed = []
    monkeypatch.setattr(worker, "complete", lambda *args: completed.append(args))
    worker.handle_crawl({"crawlJobId": "selected", "vbplDocumentIds": ["404"]})
    assert completed[0][1:3] == ("FAILED", 0)
    assert completed[0][3]["error"] == "VBPL_SELECTION_EMPTY"
