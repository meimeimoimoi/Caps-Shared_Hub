"""Tests for the ingestion worker: export files sent to the BE and text read from DOCX uploads."""

import io
import json
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import worker  # noqa: E402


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
