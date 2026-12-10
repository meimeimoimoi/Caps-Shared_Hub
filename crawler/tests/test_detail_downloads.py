"""vbpl "Tải về" tab: stop clicking once buttons keep failing to start a download."""

import sys
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import config  # noqa: E402
from src import search_client  # noqa: E402


class _Buttons:
    def __init__(self, n):
        self.n = n

    def count(self):
        return self.n

    def nth(self, i):
        return self

    def evaluate(self, script):
        pass


class _Pane:
    def __init__(self, n):
        self.first = self
        self.n = n

    def locator(self, selector):
        return _Buttons(self.n)


class _NoDownloadPage:
    """Every click times out without a download event."""

    def __init__(self, n):
        self.n = n
        self.clicks = 0

    def locator(self, selector):
        return _Pane(self.n)

    @contextmanager
    def expect_download(self, timeout):
        self.clicks += 1
        yield None
        raise search_client.PlaywrightTimeoutError("no download")


def test_stops_after_consecutive_timeouts(monkeypatch):
    files = [{"name": f"f{i}.pdf", "info": ""} for i in range(25)]
    monkeypatch.setattr(search_client, "_list_detail_files", lambda page: files)
    monkeypatch.setattr(search_client, "_polite_delay", lambda *a: None)
    page = _NoDownloadPage(len(files))

    assert search_client._download_files_from_detail(page, "Luật", "1-2026-qh16") == []
    assert page.clicks == config.MAX_CONSECUTIVE_DOWNLOAD_TIMEOUTS


class _Listener:
    """Captures no detail payload on the first load, one on the reload."""

    def __init__(self):
        self.detail_payloads = []
        self.loads = 0

    def wait_for_detail(self, timeout_ms, min_count=0):
        if self.loads > 1:
            self.detail_payloads.append("{}")


def _visit(monkeypatch, listener):
    def fake_goto(page, url):
        listener.loads += 1

    monkeypatch.setattr(search_client, "_goto", fake_goto)
    monkeypatch.setattr(search_client, "_polite_delay", lambda *a: None)
    monkeypatch.setattr(search_client, "_is_empty_detail_page", lambda page: False)
    monkeypatch.setattr(search_client, "_read_title_from_dom", lambda page: None)
    monkeypatch.setattr(search_client, "_read_full_text", lambda page: "text")
    monkeypatch.setattr(search_client, "_download_files_from_detail", lambda *a, **k: [])
    monkeypatch.setattr(search_client, "_attach_luoc_do", lambda page, item: item)
    page = type("P", (), {"url": "u"})()
    item = search_client.SearchResultItem(title="t", detail_url="u", doc_type="Luật", requested_url="u")
    return search_client._visit_detail_page(page, listener, item, skip_download=True)


def test_reloads_once_when_detail_page_sends_no_payload(monkeypatch):
    listener = _Listener()
    _visit(monkeypatch, listener)
    assert listener.loads == 2
    assert listener.detail_payloads == ["{}"]
