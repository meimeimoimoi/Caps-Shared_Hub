"""Read-only VBPL searches must never return the home page feed."""

import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from src.scope_filter import vbpl_scope
from src.search_client import TitleSearch, _keyword_query, _title_page


def test_only_the_submitted_keyword_listing_matches():
    def request(**params):
        return SimpleNamespace(method="POST", post_data=json.dumps([{"pageNumber": 1, **params}]))

    assert not _keyword_query(request(isNew=True), "VAT")
    assert not _keyword_query(request(keyword="VAT", pageSize=20), "VAT")
    assert not _keyword_query(request(keyword="other", groupVbpl=True), "VAT")
    assert _keyword_query(request(keyword="VAT", groupVbpl="$undefined"), "VAT")


def test_titles_are_unique_and_only_include_safe_document_ids():
    item = {"id": "150958", "title": " 03/2021/TT-BTC ", "document_url": "https://other.test"}
    payload = {"items": [item, item, {"id": "../", "title": "bad"}], "pageSize": 10, "total": 21}
    assert _title_page(payload) == {
        "items": [{"id": "150958", "title": "03/2021/TT-BTC", "scope": "RELATED"}],
        "pageSize": 10,
        "total": 21,
    }
    assert _title_page({"items": [], "pageSize": 10, "total": 0})["items"] == []
    with pytest.raises(ValueError):
        _title_page({"items": [{}], "pageSize": 10, "total": 1})


def test_warm_search_reuses_page_and_keeps_each_query_and_unicode_intact():
    async def run():
        search = TitleSearch()
        title = "Thông tư về miễn thuế GTGT và giảm thuế thu nhập doanh nghiệp"

        async def fetch(script, params):
            query = params[1]
            assert query["pageSize"] == 10
            return "1:" + json.dumps({
                "pageNumber": query["pageNumber"],
                "pageSize": 10,
                "total": 20,
                "items": [{"id": query["keyword"], "title": title}],
            }, ensure_ascii=False)

        handle = SimpleNamespace(evaluate=AsyncMock(side_effect=fetch), dispose=AsyncMock())
        page = SimpleNamespace(is_closed=lambda: False, evaluate_handle=AsyncMock(return_value=handle))
        defaults = {"keyword": "VBPL", "pageNumber": 1}
        search._session = (page, {}, defaults)
        first, second = await asyncio.gather(search.search("VAT", 1), search.search("TNDN", 2))
        assert first["items"] == [{"id": "VAT", "title": title, "scope": "DIRECT"}]
        assert second["items"] == [{"id": "TNDN", "title": title, "scope": "DIRECT"}]
        assert defaults == {"keyword": "VBPL", "pageNumber": 1}
        assert handle.dispose.await_count == 2

    asyncio.run(run())


def test_cancel_only_aborts_the_inflight_fetch():
    async def run():
        started = asyncio.Event()

        async def evaluate(script, *args):
            if args:
                started.set()
                await asyncio.Future()

        handle = SimpleNamespace(evaluate=AsyncMock(side_effect=evaluate), dispose=AsyncMock())
        page = SimpleNamespace(is_closed=lambda: False, evaluate_handle=AsyncMock(return_value=handle))
        search = TitleSearch()
        search._session = (page, {}, {})
        task = asyncio.create_task(search.search("VAT", 2))
        await asyncio.wait_for(started.wait(), timeout=2)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        handle.evaluate.assert_awaited_with("controller => controller.abort()")
        handle.dispose.assert_awaited_once()
        assert search._session[0] is page

    asyncio.run(run())


@pytest.mark.parametrize("title, expected", [
    ("Luật Thuế thu nhập doanh nghiệp", "DIRECT"),
    ("Hướng dẫn thuế TNDN", "DIRECT"),
    ("Quản lý thuế và đăng ký thuế", "RELATED"),
    ("Quy định hóa đơn điện tử", "RELATED"),
    ("Luật Kế toán", "RELATED"),
    ("Luật Đầu tư", "RELATED"),
    ("Luật Hôn nhân và Gia đình", "OUT_OF_SCOPE"),
    ("Bộ luật Hình sự", "OUT_OF_SCOPE"),
    ("Luật Giao thông đường bộ", "OUT_OF_SCOPE"),
])
def test_scope_on_search_results(title, expected):
    item = {"id": "1", "title": title}
    page = _title_page({"items": [item], "pageSize": 10, "total": 1})
    assert page["items"] == [{"id": "1", "title": title, "scope": expected}]


def test_scope_rechecks_the_body_and_metadata():
    title = "Sửa đổi một số điều của Thông tư số 12"
    assert vbpl_scope(title, authority="Bộ Tài chính") == "RELATED"
    assert vbpl_scope(title, text="Điều 1. Miễn thuế TNDN cho doanh nghiệp") == "RELATED"
    assert vbpl_scope(title, text="Điều 1. Quy định về giao thông đường bộ") == "OUT_OF_SCOPE"
    assert vbpl_scope("Thuế TNDN", text="Hôn nhân và gia đình") == "OUT_OF_SCOPE"
    assert vbpl_scope("Luật Hôn nhân", text="Tham chiếu TNDN") == "OUT_OF_SCOPE"
    assert vbpl_scope("Luật Kế toán", "123/QĐ-UBND", text="Kế toán") == "OUT_OF_SCOPE"
