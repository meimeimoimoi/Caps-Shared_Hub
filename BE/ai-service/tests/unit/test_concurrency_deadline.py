"""Unit tests for M1b/R2 concurrency semaphore deadline & timeout propagation."""

from __future__ import annotations

import io
import json
import threading
import time
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
import httpx
import pytest
import requests

from app.config import settings
from app.core import concurrency
from app.core.concurrency import (
    _OLLAMA_SEMAPHORE,
    _REQUEST_DEADLINE,
    get_request_deadline,
    remaining_timeout,
    run_with_total_timeout,
)
from app.core.models import (
    create_chat_ollama,
    invoke_chat_ollama,
    llm_model,
    scope_llm_model,
)
from app.core.ollama_tools import invoke_ollama_structured, invoke_ollama_tools
from app.main import app
from app.modules.drafting import drafter as drafter_module
from app.modules.drafting.drafter import DocumentDrafter
from app.modules.rag.calculation import fact_extractor, formula_calculator
from app.modules.rag.calculation.fact_extractor import (
    FormulaExtraction,
    extract_formula_facts,
)
from app.modules.rag.calculation.formula_calculator import evaluate_formula
from app.modules.rag.generation import generator as generator_module
from app.modules.rag.generation.generator import GroundedGenerator
from app.modules.rag.query import query_rewriter as query_rewriter_module
from app.modules.rag.query import router as router_module
from app.modules.rag.query.query_rewriter import QueryRewriter
from app.modules.rag.query.router import ScopeRouter
from app.modules.rag.tools import dispatcher as dispatcher_module
from app.modules.rag.tools.dispatcher import dispatch_tax_tools
from app.schemas.chat_dto import ChatHistoryTurn


def _make_hit(text_content: str = "Thuế suất thuế thu nhập doanh nghiệp là 20%.") -> SimpleNamespace:
    return SimpleNamespace(
        id="chunk-1",
        score=0.9,
        payload={
            "legal_source_id": "src-1",
            "document_number": "67/2025/QH15",
            "document_title": "Luật Thuế thu nhập doanh nghiệp",
            "article": "Điều 10",
            "clause": "Khoản 1",
            "point": None,
            "effective_from": "2025-10-01",
            "effective_to": None,
            "text_content": text_content,
            "rerank_score": 0.9,
        },
    )


# ---------------------------------------------------------------------------
# 1. concurrency.py helpers & semaphore deadline budgeting
# ---------------------------------------------------------------------------


def test_remaining_timeout_clamps_to_explicit_and_contextvar_deadlines():
    assert get_request_deadline() is None
    assert remaining_timeout(120.0) == 120.0

    # Explicit deadline clamps below default_timeout and floors at min_timeout.
    future_deadline = time.monotonic() + 8.0
    clamped = remaining_timeout(120.0, future_deadline)
    assert 6.5 <= clamped <= 8.1

    expired_deadline = time.monotonic() - 5.0
    assert remaining_timeout(120.0, expired_deadline, min_timeout=0.5) == 0.5

    # ContextVar fallback works when explicit deadline is None.
    token = _REQUEST_DEADLINE.set(time.monotonic() + 4.0)
    try:
        from_ctx = remaining_timeout(120.0)
        assert 2.5 <= from_ctx <= 4.1
    finally:
        _REQUEST_DEADLINE.reset(token)
    assert get_request_deadline() is None


def test_run_with_total_timeout_rejects_non_positive_and_propagates_deadline():
    with pytest.raises(TimeoutError):
        run_with_total_timeout(lambda: "never", 0.0)
    with pytest.raises(TimeoutError):
        run_with_total_timeout(lambda: "never", -1.0)

    observed: list[float | None] = []

    def _work():
        observed.append(get_request_deadline())
        return "ok"

    before = time.monotonic()
    res = run_with_total_timeout(_work, 2.0)
    after = time.monotonic()

    assert res == "ok"
    assert len(observed) == 1
    assert observed[0] is not None
    assert before + 1.9 <= observed[0] <= after + 2.1
    assert get_request_deadline() is None


def test_run_with_total_timeout_subtracts_semaphore_wait_and_skips_fn_when_expired():
    concurrency_limit = max(1, settings.OLLAMA_MAX_CONCURRENCY)
    acquired = 0
    for _ in range(concurrency_limit):
        assert _OLLAMA_SEMAPHORE.acquire(timeout=1.0)
        acquired += 1

    fn_ran = threading.Event()

    def _release_later():
        time.sleep(0.15)
        for _ in range(acquired):
            _OLLAMA_SEMAPHORE.release()

    releaser = threading.Thread(target=_release_later, daemon=True)
    releaser.start()

    try:
        with pytest.raises(TimeoutError):
            run_with_total_timeout(lambda: fn_ran.set(), 0.06)
        assert not fn_ran.is_set()
    finally:
        releaser.join(timeout=2.0)

    # Semaphore must remain healthy and uncorrupted afterwards.
    assert run_with_total_timeout(lambda: 42, 1.0) == 42


# ---------------------------------------------------------------------------
# 2. invoke_chat_ollama timeout clamping, mock preservation, TimeoutError map
# ---------------------------------------------------------------------------


def test_invoke_chat_ollama_clamps_timeout_preserves_seed_and_maps_requests_timeout(monkeypatch):
    client = create_chat_ollama(192)
    assert scope_llm_model.bound.num_predict == settings.RAG_SCOPE_TOKENS
    assert scope_llm_model.bound.num_ctx == settings.OLLAMA_NUM_CTX

    captured_timeouts: list[float | int | None] = []
    captured_options: list[dict] = []

    def fake_post(url: str, *, json: dict | None = None, data: str | bytes | None = None, timeout: float | int | None = None, **kwargs):
        captured_timeouts.append(timeout)
        payload = json if json is not None else __import__("json").loads(data or "{}")
        captured_options.append(payload.get("options", {}))
        resp = requests.Response()
        resp.status_code = 200
        resp.raw = io.BytesIO(
            b'{"message": {"role": "assistant", "content": "ok"}, "done": true}\n'
        )
        return resp

    monkeypatch.setattr(requests, "post", fake_post)

    deadline = time.monotonic() + 7.0
    out = invoke_chat_ollama(client, "Hello", deadline=deadline)
    assert out.content == "ok"
    assert len(captured_timeouts) == 1
    assert captured_timeouts[0] is not None
    assert 5.5 <= float(captured_timeouts[0]) <= 7.1
    assert captured_options[0]["seed"] == settings.OLLAMA_SEED
    # Original client timeout must not be mutated.
    assert client.bound.timeout == settings.OLLAMA_TIMEOUT_SECONDS

    # Already-expired deadline raises TimeoutError immediately without calling requests.post.
    with pytest.raises(TimeoutError):
        invoke_chat_ollama(client, "Hello", deadline=time.monotonic() - 0.1)
    assert len(captured_timeouts) == 1

    # requests.exceptions.Timeout is converted into TimeoutError.
    monkeypatch.setattr(
        requests,
        "post",
        lambda *a, **k: (_ for _ in ()).throw(requests.ReadTimeout("ollama stalled")),
    )
    with pytest.raises(TimeoutError):
        invoke_chat_ollama(client, "Hello", deadline=time.monotonic() + 5.0)


def test_invoke_chat_ollama_preserves_mocked_client():
    fake_client = SimpleNamespace(invoke=lambda prompt: SimpleNamespace(content=f"echo:{prompt}"))
    res = invoke_chat_ollama(
        fake_client,
        "hi",
        deadline=time.monotonic() + 5.0,
        orig_client=llm_model,
        orig_invoke=llm_model.invoke,
    )
    assert res.content == "echo:hi"


# ---------------------------------------------------------------------------
# 3. ollama_tools.py deadline clamping & expiration
# ---------------------------------------------------------------------------


def test_ollama_tools_and_structured_clamp_timeout_and_reject_expired_deadline(monkeypatch):
    seen_timeouts: list[float] = []

    def fake_post(url: str, *, json: dict, timeout: float):
        seen_timeouts.append(timeout)
        resp = httpx.Response(
            200,
            json={
                "message": {
                    "content": '{"formula": "none", "asks_concrete_calculation": false}',
                    "tool_calls": [],
                }
            },
        )
        resp._request = httpx.Request("POST", url)
        return resp

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", fake_post)

    deadline = time.monotonic() + 4.5
    invoke_ollama_tools([{"role": "user", "content": "test"}], [], timeout_seconds=30.0, deadline=deadline)
    invoke_ollama_structured(
        [{"role": "user", "content": "test"}],
        FormulaExtraction,
        timeout_seconds=30.0,
        deadline=deadline,
    )
    assert len(seen_timeouts) == 2
    assert all(3.0 <= t <= 4.6 for t in seen_timeouts)

    # ContextVar deadline also clamps when explicit deadline is omitted.
    token = _REQUEST_DEADLINE.set(time.monotonic() + 3.0)
    try:
        invoke_ollama_tools([{"role": "user", "content": "test"}], [], timeout_seconds=30.0)
    finally:
        _REQUEST_DEADLINE.reset(token)
    assert 1.5 <= seen_timeouts[2] <= 3.1

    # Expired deadline raises before httpx.post runs.
    with pytest.raises(TimeoutError):
        invoke_ollama_tools([{"role": "user", "content": "test"}], [], deadline=time.monotonic() - 0.5)
    with pytest.raises(TimeoutError):
        invoke_ollama_structured(
            [{"role": "user", "content": "test"}],
            FormulaExtraction,
            deadline=time.monotonic() - 0.5,
        )
    assert len(seen_timeouts) == 3


# ---------------------------------------------------------------------------
# 4. Downstream RAG / Drafting deadline propagation & non-swallowing
# ---------------------------------------------------------------------------


def test_dispatcher_raises_timeout_before_fallback_and_propagates_tool_timeouterror(monkeypatch):
    question = "Doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng, thuế suất 20% thì nộp bao nhiêu thuế TNDN?"
    law_hit = _make_hit(
        "Thuế suất thuế thu nhập doanh nghiệp là 20%. Áp dụng thuế suất 15% cho doanh thu không quá 3 tỷ."
    )

    monkeypatch.setattr(
        dispatcher_module,
        "invoke_ollama_tools",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("must not call invoke_ollama_tools when expired")),
    )
    with pytest.raises(TimeoutError):
        dispatch_tax_tools(question, [law_hit], deadline=time.monotonic() - 0.1)

    # TimeoutError raised inside invoke_ollama_tools must propagate rather than trigger _deterministic_fallback.
    monkeypatch.setattr(
        dispatcher_module,
        "invoke_ollama_tools",
        lambda *a, **k: (_ for _ in ()).throw(TimeoutError("deadline hit")),
    )
    with pytest.raises(TimeoutError):
        dispatch_tax_tools(question, [law_hit], deadline=time.monotonic() + 5.0)


def test_fact_extractor_and_formula_calculator_propagate_timeouterror(monkeypatch):
    with pytest.raises(TimeoutError):
        extract_formula_facts("Nợ thuế 100 triệu chậm nộp 10 ngày", {"late_payment"}, deadline=time.monotonic() - 0.1)

    monkeypatch.setattr(
        fact_extractor,
        "invoke_ollama_structured",
        lambda *a, **k: (_ for _ in ()).throw(TimeoutError("structured timeout")),
    )
    with pytest.raises(TimeoutError):
        extract_formula_facts("Nợ thuế 100 triệu chậm nộp 10 ngày", {"late_payment"}, deadline=time.monotonic() + 5.0)

    law_hit = _make_hit("Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp.")
    with pytest.raises(TimeoutError):
        evaluate_formula(
            "Nợ thuế 100 triệu chậm nộp 10 ngày thì tiền chậm nộp là bao nhiêu?",
            [law_hit],
            deadline=time.monotonic() - 0.1,
        )


def test_scope_router_and_query_rewriter_honor_deadline_and_contextvar(monkeypatch):
    with pytest.raises(TimeoutError):
        ScopeRouter.analyze("Chi phí tiếp khách có được trừ không?", deadline=time.monotonic() - 0.1)

    token = _REQUEST_DEADLINE.set(time.monotonic() - 0.1)
    try:
        with pytest.raises(TimeoutError):
            ScopeRouter.analyze("Chi phí tiếp khách có được trừ không?")
    finally:
        _REQUEST_DEADLINE.reset(token)

    # QueryRewriter skips rewrite when ContextVar deadline has < 5s left.
    history = [
        ChatHistoryTurn(
            role="user",
            content="Chi phí tiếp khách năm 2025 có được trừ không?",
            period_start="2025-01-01",
            period_end="2025-12-31",
        )
    ]
    with patch.object(query_rewriter_module, "extractor_llm_model") as mock_ext:
        ctx_token = _REQUEST_DEADLINE.set(time.monotonic() + 2.0)
        try:
            res = QueryRewriter.rewrite("Nó tính thế nào?", history, "2025")
        finally:
            _REQUEST_DEADLINE.reset(ctx_token)
        mock_ext.invoke.assert_not_called()
        assert res.effective_question == "Nó tính thế nào?"

    # TimeoutError during rewrite propagates rather than silently falling back.
    with patch.object(
        query_rewriter_module,
        "invoke_chat_ollama",
        side_effect=TimeoutError("rewrite timed out"),
    ):
        with pytest.raises(TimeoutError):
            QueryRewriter.rewrite("Nó tính thế nào?", history, "2025", deadline=time.monotonic() + 10.0)


def test_generator_and_drafter_propagate_timeouterror_on_expired_deadline(monkeypatch):
    # GroundedGenerator raises TimeoutError when deadline expires before generation attempt.
    with pytest.raises(TimeoutError):
        GroundedGenerator.generate_answer(
            "Thuế suất thuế TNDN là bao nhiêu?",
            [_make_hit()],
            "2026-01-01 đến 2026-12-31",
            deadline=time.monotonic() - 0.1,
        )

    # GroundedGenerator passes deadline to evaluate_formula when unmocked.
    seen_eval_deadlines: list[float | None] = []

    def _spy_extract(question, active, *, deadline=None):
        seen_eval_deadlines.append(deadline)
        return None

    monkeypatch.setattr(formula_calculator, "extract_formula_facts", _spy_extract)
    monkeypatch.setattr(
        formula_calculator,
        "_ORIG_EXTRACT_FORMULA_FACTS",
        _spy_extract,
    )
    monkeypatch.setattr(
        generator_module,
        "llm_model",
        SimpleNamespace(
            invoke=lambda prompt: SimpleNamespace(
                content=json.dumps(
                    {
                        "answerable": True,
                        "used_sources": [1],
                        "conclusion": "Mức tính tiền chậm nộp bằng 0,03%/ngày [1].",
                    }
                )
            )
        ),
    )
    dl = time.monotonic() + 10.0
    out = GroundedGenerator.generate_answer(
        "Công ty nộp chậm 240 triệu tiền thuế TNDN 15 ngày, tiền chậm nộp là bao nhiêu?",
        [_make_hit("Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp.")],
        "2026-01-01 đến 2026-12-31",
        deadline=dl,
    )
    assert out["answer_status"] == "ANSWERED"
    assert seen_eval_deadlines == [dl]

    # DocumentDrafter observes ContextVar deadline and aborts before retry/call when expired.
    monkeypatch.setattr(
        drafter_module,
        "llm_model",
        SimpleNamespace(
            invoke=lambda prompt: (_ for _ in ()).throw(AssertionError("drafter llm must not run when expired"))
        ),
    )
    token = _REQUEST_DEADLINE.set(time.monotonic() - 0.1)
    try:
        with pytest.raises(TimeoutError):
            DocumentDrafter.generate_draft({"revenue": 100}, {}, "Thuế suất 20%.")
    finally:
        _REQUEST_DEADLINE.reset(token)


def test_chat_routes_passes_deadline_to_scope_router_and_returns_504_on_timeout():
    captured_deadlines: list[float | None] = []

    def _fake_analyze(question, tax_period=None, default_tax_period=None, *, deadline=None, require_intent=False):
        assert require_intent
        captured_deadlines.append(deadline)
        raise TimeoutError("scope timed out")

    orig_key = settings.INTERNAL_API_KEY
    settings.INTERNAL_API_KEY = ""
    try:
        with (
            patch("app.main.init_qdrant"),
            patch("app.api.routes.ScopeRouter.analyze", side_effect=_fake_analyze),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/chat/query",
                json={"question": "Thuế suất TNDN 2026 là bao nhiêu?", "user_tax_period": "2026"},
            )
    finally:
        settings.INTERNAL_API_KEY = orig_key

    assert resp.status_code == 504
    assert len(captured_deadlines) == 1
    assert captured_deadlines[0] is not None
