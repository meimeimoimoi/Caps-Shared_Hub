"""vbpl detail pages: download-button cutoff, reload of half-loaded pages, concurrent page pool."""

import asyncio
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import config  # noqa: E402
from src import search_client  # noqa: E402


async def _noop(*args, **kwargs):
    return None


class _Buttons:
    def __init__(self, n):
        self.n = n

    async def count(self):
        return self.n

    def nth(self, i):
        return self

    async def evaluate(self, script):
        pass


class _Response:
    def __init__(self, status):
        self.status = status
        self.ok = status < 400


class _Request:
    """The sent file request; `status` None means the gateway never answers."""

    def __init__(self, status=200):
        self.status = status

    async def response(self):
        if self.status is None:
            await asyncio.sleep(3600)
        return _Response(self.status)


def _sent(request):
    info = type("Info", (), {})()
    info.value = _async(request)
    return info


class _NoDownloadPage:
    """Every click times out without a download event."""

    def __init__(self, n):
        self.n = n
        self.clicks = 0

    def locator(self, selector):
        return _Buttons(self.n)

    @asynccontextmanager
    async def expect_request(self, pattern, timeout):
        yield _sent(_Request())  # the file request goes out, but the file never arrives

    @asynccontextmanager
    async def expect_download(self, timeout):
        self.clicks += 1
        yield None
        raise search_client.PlaywrightTimeoutError("no download")


def test_stops_after_consecutive_timeouts(monkeypatch):
    files = [{"name": f"f{i}.pdf", "info": ""} for i in range(25)]

    async def list_files(page):
        return files

    monkeypatch.setattr(search_client, "_list_detail_files", list_files)
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    monkeypatch.setattr(config, "VBPL_DOWNLOAD_FILES", True)
    page = _NoDownloadPage(len(files))

    assert asyncio.run(search_client._download_files_from_detail(page, "Luật", "1-2026-qh16")) == []
    # Each button is clicked twice (one retry after the request went out)
    assert page.clicks == 2 * config.MAX_CONSECUTIVE_DOWNLOAD_TIMEOUTS


def test_vbpl_files_are_only_listed_by_default(monkeypatch):
    async def list_files(page):
        return [{"name": "f.pdf", "info": ""}]

    monkeypatch.setattr(search_client, "_list_detail_files", list_files)
    monkeypatch.setattr(config, "VBPL_DOWNLOAD_FILES", False)
    page = _NoDownloadPage(1)
    listed = []
    assert asyncio.run(search_client._download_files_from_detail(page, "Luật", "1-2026-qh16", listed=listed)) == []
    assert page.clicks == 0
    assert listed == ["f.pdf"]


def test_listed_files_become_attachments():
    from src.detail_scraper import _build_attachments

    item = search_client.SearchResultItem(title="t", detail_url="u", visited_url="u")
    item.api_detail = {"documentRelatedList": [{"fileName": "a.pdf"}]}
    item.listed_files = ["A.pdf", "b.docx", "file_2"]
    atts = _build_attachments(item)
    assert [(a.file_name, a.downloaded) for a in atts] == [("a.pdf", False), ("b.docx", False)]


class _Listener:
    """Captures no detail payload on the first load, one on the reload."""

    def __init__(self):
        self.detail_payloads = []
        self.loads = 0

    async def wait_for_detail(self, timeout_ms, min_count=0):
        if self.loads > 1:
            self.detail_payloads.append("{}")


def _visit(monkeypatch, listener, empty_page=None):
    async def fake_goto(page, url, settle=True):
        listener.loads += 1

    async def full_text(page):
        return "text"

    async def no_empty_page(page):
        return False

    async def no_files(*args, **kwargs):
        return []

    async def no_luoc_do(page, item):
        return item

    monkeypatch.setattr(search_client, "_goto", fake_goto)
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    monkeypatch.setattr(search_client, "_is_empty_detail_page", empty_page or no_empty_page)
    monkeypatch.setattr(search_client, "_read_title_from_dom", _noop)
    monkeypatch.setattr(search_client, "_read_full_text", full_text)
    monkeypatch.setattr(search_client, "_download_files_from_detail", no_files)
    monkeypatch.setattr(search_client, "_attach_luoc_do", no_luoc_do)
    page = type("P", (), {"url": "u", "content": _noop})()
    item = search_client.SearchResultItem(title="t", detail_url="u", doc_type="Luật", requested_url="u")
    return asyncio.run(search_client._visit_detail_page(page, listener, item, skip_download=True))


def test_reloads_once_when_detail_page_sends_no_payload(monkeypatch):
    listener = _Listener()
    _visit(monkeypatch, listener)
    assert listener.loads == 2
    assert listener.detail_payloads == ["{}"]


class _Context:
    async def close(self):
        pass


def test_pool_keeps_order_caps_pages_and_isolates_failures(monkeypatch):
    sessions = []
    running = {"now": 0, "max": 0}

    async def new_session(browser):
        sessions.append(object())
        return _Context(), sessions[-1], None

    async def work(page, listener, i, value):
        running["now"] += 1
        running["max"] = max(running["max"], running["now"])
        await asyncio.sleep(0.01 * (5 - value))  # later inputs finish first
        running["now"] -= 1
        if value == 2:
            raise RuntimeError("boom")
        return value * 10

    monkeypatch.setattr(search_client, "_new_session", new_session)
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    monkeypatch.setattr(config, "CRAWL_CONCURRENCY", 2)

    results = asyncio.run(search_client._run_pool(None, [0, 1, 2, 3, 4], work, "T"))

    assert results == [0, 10, None, 30, 40]
    assert len(sessions) == 2
    assert running["max"] == 2


def test_all_types_dedupes_before_visiting_details(monkeypatch):
    def item(doc_id, doc_type):
        return search_client.SearchResultItem(
            title="Thuế thu nhập doanh nghiệp", detail_url="u", doc_type=doc_type, doc_id=doc_id
        )

    listings = {"Luật": [item("1", "Luật"), item("2", "Luật")], "Nghị định": [item("2", "Nghị định"), item("3", "Nghị định")]}
    visited = []

    async def search_on_page(page, listener, browser, **kw):
        return listings[kw["doc_type"]]

    async def visit(page, listener, it, skip_download):
        visited.append(it.doc_id)
        return it

    async def with_browser(headless, work):
        return await work(None)

    monkeypatch.setattr(search_client, "_new_session", lambda b: _async((_Context(), None, None)))
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    monkeypatch.setattr(search_client, "_search_on_page", search_on_page)
    monkeypatch.setattr(search_client, "_visit_detail_page", visit)
    monkeypatch.setattr(search_client, "_with_browser", with_browser)

    progress = []
    results = search_client.search_and_download_all_types(
        "k", ["Luật", "Nghị định"], top_n=2, on_progress=lambda *a: progress.append(a[:3])
    )

    assert [r.doc_id for r in results] == ["1", "2", "3"]
    assert sorted(visited) == ["1", "2", "3"]
    assert results[1].doc_type == "Luật"
    # One report per finished type and per visited document, counting completions
    assert progress == [("SEARCHING", 0, 2), ("SEARCHING", 1, 2), ("SEARCHING", 2, 2),
                        ("DETAILS", 1, 3), ("DETAILS", 2, 3), ("DETAILS", 3, 3)]


async def _async(value):
    return value


class _ClickPage:
    """`sends[i]`: status the gateway answers click i with (None: hangs, False: click sends nothing);
    an answered request downloads `download`."""

    def __init__(self, sends, download="dl"):
        self.sends = sends
        self.download = download
        self.clicks = 0

    @asynccontextmanager
    async def expect_request(self, pattern, timeout):
        info = type("Info", (), {})()
        yield info
        status = self.sends[self.clicks - 1]
        if status is False:
            raise search_client.PlaywrightTimeoutError("no request")
        info.value = _async(_Request(status))

    @asynccontextmanager
    async def expect_download(self, timeout):
        info = type("Info", (), {})()
        yield info
        if self.download is None:
            raise search_client.PlaywrightTimeoutError("no download")
        info.value = _async(self.download)


class _Button:
    def __init__(self, page):
        self.page = page

    async def evaluate(self, script):
        self.page.clicks += 1


def test_click_download_retries_an_ignored_click(monkeypatch):
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    page = _ClickPage([False, 200])
    assert asyncio.run(search_client._click_download(page, _Button(page), "f.pdf")) == "dl"
    assert page.clicks == 2


def test_click_download_clicks_again_when_the_gateway_hangs_or_errors(monkeypatch):
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    monkeypatch.setattr(config, "DOWNLOAD_RESPONSE_TIMEOUT_MS", 10)
    for first in (None, 502):
        page = _ClickPage([first, 200])
        assert asyncio.run(search_client._click_download(page, _Button(page), "f.pdf")) == "dl"
        assert page.clicks == 2


def test_click_download_gives_up_after_one_retry(monkeypatch):
    monkeypatch.setattr(search_client, "_polite_delay", _noop)
    page = _ClickPage([200, 200, 200], download=None)
    with pytest.raises(search_client.PlaywrightTimeoutError):
        asyncio.run(search_client._click_download(page, _Button(page), "f.pdf"))
    assert page.clicks == 2


def test_reloads_once_when_detail_page_has_no_tabs(monkeypatch):
    listener = _Listener()
    empty_checks = iter([True, False])

    async def empty_then_ok(page):
        return next(empty_checks)

    item = _visit(monkeypatch, listener, empty_page=empty_then_ok)
    assert listener.loads == 2
    assert item.download_error is None and item.full_text == "text"
