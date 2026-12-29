"""Unit and regression tests for debt handling and multi-period tax law support (Stages A, B, C)."""

from datetime import date
import json
import logging
from types import SimpleNamespace

import pytest

from app.modules.rag.generation import generator as generator_module
from app.modules.rag.retrieval import retriever as retriever_module
from app.modules.rag.query.tax_intent import query_intent
from app.schemas.ai_results import QueryIntent
from app.modules.rag.query.clarification import detect_missing_case_clarification
from app.modules.rag.retrieval.context_expander import (
    MAX_PROMPT_CHUNKS,
    _has_revenue_for_reduction_lookup,
    ensure_applicable_reduction_clause,
    fetch_reduction_clauses,
)
from app.modules.rag.calculation.formula_calculator import MissingFacts
from app.modules.rag.generation.generator import GroundedGenerator
from app.modules.rag.guardrails import (
    empty_citation_only_conclusion,
    unrequested_tax_reduction,
)
from app.modules.rag.guardrails.citations import (
    empty_citation_only_conclusion as citations_empty_conclusion,
)
from app.modules.rag.guardrails.rates import (
    unrequested_tax_reduction as rates_unrequested_tax_reduction,
)
from app.modules.rag.query.period_parser import (
    extract_unique_period_from_question,
    is_multi_year_period,
    parse_tax_period,
)
from app.modules.rag.generation.prompts import build_grounded_answer_prompt
from app.modules.rag.retrieval.reranker import RERANK_SCORE_KEY
from app.modules.rag.retrieval.retriever import TemporalRetriever, _protect_multi_year_selection
from app.modules.rag.query.router import ScopeRouter
from app.modules.rag.generation.validation import validate_and_backfill_attempt
from app.schemas.statuses import AnswerStatus

DEBT_SETTLEMENT_QUERY = (
    "doanh nghiệp quyết toán thuế từ 2021 đến 2026 với số tiền ước lượng nợ ban đầu là 11 tỷ"
)
EXPLICIT_LATE_PAYMENT_QUERY = "tính tiền chậm nộp khoản nợ 11 tỷ từ 2021 đến 2026"


def _make_hit(
    *,
    point_id: str | int | None = "p1",
    doc_id: str = "doc-1",
    doc_number: str = "38/2019/QH14",
    doc_title: str = "Luật Quản lý thuế",
    article: str = "Điều 59",
    clause: str = "Khoản 2",
    point: str = "",
    part_index: int = 1,
    effective_from: str = "2020-07-01",
    effective_to: str | None = "2025-12-31",
    text_content: str = "Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp.",
    score: float = 0.85,
    rerank_score: float | None = None,
) -> SimpleNamespace:
    payload: dict = {
        "knowledge_document_id": doc_id,
        "document_number": doc_number,
        "document_title": doc_title,
        "article": article,
        "clause": clause,
        "point": point,
        "part_index": part_index,
        "total_parts": 1,
        "chunk_index": 1,
        "effective_from": effective_from,
        "effective_to": effective_to,
        "text_content": text_content,
        "status": "APPROVED",
    }
    if rerank_score is not None:
        payload[RERANK_SCORE_KEY] = rerank_score
    return SimpleNamespace(id=point_id, score=score, payload=payload)


# ---------------------------------------------------------------------------
# Stage A (R1): Reduction lookup blocking & anti-empty-conclusion guardrails
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        (DEBT_SETTLEMENT_QUERY, False),
        (
            "doanh nghiệp có doanh thu chưa xác định, nợ ban đầu là 11 tỷ, tính thuế phải nộp",
            False,
        ),
        (
            "doanh nghiệp có doanh thu năm 2025 là 5 tỷ, tính thuế TNDN phải nộp",
            True,
        ),
        (
            "doanh nghiệp có doanh thu 5 tỷ, nợ thuế 11 tỷ, có được giảm thuế không?",
            True,
        ),
        ("", False),
        ("   ", False),
    ],
)
def test_has_revenue_for_reduction_lookup(question: str, expected: bool):
    assert _has_revenue_for_reduction_lookup(question) is expected


@pytest.mark.parametrize(
    "blocked_question",
    [
        DEBT_SETTLEMENT_QUERY,
        "doanh nghiệp có doanh thu chưa xác định, nợ ban đầu là 11 tỷ, tính thuế phải nộp",
    ],
)
def test_fetch_and_ensure_reduction_clause_block_debt_queries(blocked_question: str):
    base_hit = _make_hit(
        point_id="base-1",
        text_content="Xử lý chậm nộp tiền thuế 0,03%/ngày theo Điều 59.",
        rerank_score=0.80,
    )
    reduction_hit = _make_hit(
        point_id="red-1",
        doc_id="doc-red",
        doc_number="43/2022/QH15",
        article="Điều 1",
        text_content="Giảm 30% số thuế TNDN phải nộp cho doanh nghiệp có tổng doanh thu năm không quá 200 tỷ đồng.",
        rerank_score=0.90,
    )
    search_calls: list[tuple[str, str, str, int]] = []

    def fake_search(query: str, p_start: str, p_end: str, limit: int) -> list:
        search_calls.append((query, p_start, p_end, limit))
        return [reduction_hit]

    fetched = fetch_reduction_clauses(
        blocked_question,
        [base_hit],
        "2021-01-01",
        "2026-12-31",
        search_fn=fake_search,
    )
    assert fetched == []
    assert search_calls == []

    selected = [base_hit]
    ensured = ensure_applicable_reduction_clause(
        blocked_question,
        selected,
        [base_hit, reduction_hit],
    )
    assert ensured == selected


@pytest.mark.parametrize(
    "allowed_question",
    [
        "doanh nghiệp có doanh thu năm 2025 là 5 tỷ, tính thuế TNDN phải nộp",
        "doanh nghiệp có doanh thu 5 tỷ, nợ thuế 11 tỷ, tính thuế phải nộp có được giảm thuế không?",
    ],
)
def test_fetch_and_ensure_reduction_clause_allow_legitimate_revenue_queries(
    allowed_question: str,
):
    base_hit = _make_hit(
        point_id="base-1",
        doc_number="14/2008/QH12",
        article="Điều 10",
        text_content="Thuế suất thuế thu nhập doanh nghiệp là 20%.",
        rerank_score=0.80,
    )
    reduction_hit = _make_hit(
        point_id="red-1",
        doc_id="doc-red",
        doc_number="43/2022/QH15",
        article="Điều 1",
        text_content="Giảm 30% số thuế TNDN phải nộp cho doanh nghiệp có tổng doanh thu năm không quá 200 tỷ đồng.",
        rerank_score=0.75,
    )

    fetched = fetch_reduction_clauses(
        allowed_question,
        [base_hit],
        "2025-01-01",
        "2025-12-31",
        search_fn=lambda q, ps, pe, lim: [reduction_hit],
    )
    assert reduction_hit in fetched

    ensured = ensure_applicable_reduction_clause(
        allowed_question,
        [base_hit],
        [base_hit, reduction_hit],
    )
    assert reduction_hit in ensured


def test_unrequested_tax_reduction_guardrail():
    assert unrequested_tax_reduction is rates_unrequested_tax_reduction

    # Affirmative reduction claim on debt/settlement question without reduction or revenue ask -> blocked.
    msg = unrequested_tax_reduction(
        DEBT_SETTLEMENT_QUERY,
        "Doanh nghiệp được áp dụng giảm 30% thuế TNDN theo quy định [1].",
    )
    assert msg is not None
    assert "30%" in msg

    # Conditional negation in an earlier sub-clause must NOT exempt affirmative reduction claim.
    cond_msg = unrequested_tax_reduction(
        DEBT_SETTLEMENT_QUERY,
        "Nếu không có nợ đọng, doanh nghiệp được áp dụng giảm 30% thuế TNDN [1].",
    )
    assert cond_msg is not None

    # Direct negation of reduction eligibility -> allowed.
    assert (
        unrequested_tax_reduction(
            DEBT_SETTLEMENT_QUERY,
            "Doanh nghiệp không được áp dụng giảm 30% thuế TNDN [1].",
        )
        is None
    )

    # Question explicitly asking about reduction or stating revenue -> allowed.
    assert (
        unrequested_tax_reduction(
            "Doanh nghiệp có được giảm thuế TNDN năm 2025 không?",
            "Doanh nghiệp được áp dụng giảm 30% thuế TNDN [1].",
        )
        is None
    )
    assert (
        unrequested_tax_reduction(
            "Doanh nghiệp có doanh thu 5 tỷ đồng trong năm, tính thuế phải nộp?",
            "Doanh nghiệp được áp dụng giảm 30% thuế TNDN [1].",
        )
        is None
    )

    # Unaccented queries: explicit reduction ask is allowed, unasked debt query is blocked.
    assert (
        unrequested_tax_reduction(
            "doanh nghiep co duoc giam thue TNDN khong?",
            "Doanh nghiệp được giảm 30% thuế TNDN [1].",
        )
        is None
    )
    unaccented_blocked = unrequested_tax_reduction(
        "doanh nghiep quyet toan thue no 11 ty",
        "Doanh nghiep duoc giam 30% thue TNDN [1].",
    )
    assert unaccented_blocked is not None
    assert "30%" in unaccented_blocked

    # Context-aware used_chunks checks:
    reduction_chunk = _make_hit(
        point_id="red-ctx",
        doc_number="43/2022/QH15",
        article="Điều 1",
        text_content="Giảm 30% số thuế TNDN phải nộp cho doanh nghiệp đáp ứng điều kiện.",
    )
    non_reduction_chunk = _make_hit(
        point_id="rate-ctx",
        doc_number="14/2008/QH12",
        article="Điều 10",
        text_content="Thuế suất thuế thu nhập doanh nghiệp phổ thông là 20%.",
    )
    # 1. Debt/settlement question with reduction chunk in used_chunks -> STILL blocked.
    assert (
        unrequested_tax_reduction(
            DEBT_SETTLEMENT_QUERY,
            "Doanh nghiệp được áp dụng giảm 30% thuế TNDN [1].",
            used_chunks=[reduction_chunk],
        )
        is not None
    )
    # 2. Non-debt question citing a reduction chunk in used_chunks -> allowed.
    assert (
        unrequested_tax_reduction(
            "Doanh nghiệp áp dụng chính sách thuế TNDN năm 2025 như thế nào?",
            "Doanh nghiệp được giảm 30% số thuế TNDN phải nộp [1].",
            used_chunks=[reduction_chunk],
        )
        is None
    )
    # 3. Non-debt question without reduction chunk in used_chunks -> STILL blocked.
    assert (
        unrequested_tax_reduction(
            "Doanh nghiệp áp dụng chính sách thuế TNDN năm 2025 như thế nào?",
            "Doanh nghiệp được giảm 30% số thuế TNDN phải nộp [1].",
            used_chunks=[non_reduction_chunk],
        )
        is not None
    )


@pytest.mark.parametrize(
    ("conclusion_text", "should_block"),
    [
        (
            "Trường hợp nợ thuế được xử lý theo quy định tại Điều 59 Luật Quản lý thuế 38/2019/QH14 và Thông tư 80/2021/TT-BTC [1].",
            True,
        ),
        (
            "Trường hợp nợ thuế của công ty được giải quyết theo trình tự, thủ tục quy định tại Điều 59 Luật 38/2019/QH14 và văn bản liên quan [1].",
            True,
        ),
        (
            "Giai đoạn 2021-2025 áp dụng theo Điều 59 Luật 38/2019/QH14; từ 2026 áp dụng theo Điều 12 Luật 108/2025/QH15 [1][2].",
            True,
        ),
        (
            "Điều khoản chuyển tiếp được áp dụng theo Điều 45 Luật 108/2025/QH15 [1].",
            True,
        ),
        (
            "Nghị định quy định chi tiết một số điều của Luật Quản lý thuế số 126/2020/NĐ-CP được áp dụng cho trường hợp này [1].",
            True,
        ),
        (
            "Doanh nghiệp phải nộp tiền chậm nộp 0,03%/ngày tính trên số tiền thuế chậm nộp theo Điều 59 Luật 38/2019/QH14 [1].",
            False,
        ),
        (
            "Khoản chi này được trừ theo Điều 9 Luật 67/2025/QH15 [1].",
            False,
        ),
        (
            "Khoản chi này không được trừ khi xác định thu nhập chịu thuế theo Điều 9 Luật 67/2025/QH15 [1].",
            False,
        ),
    ],
)
def test_empty_citation_only_conclusion_guardrail(
    conclusion_text: str, should_block: bool
):
    assert empty_citation_only_conclusion is citations_empty_conclusion
    result = empty_citation_only_conclusion(conclusion_text)
    if should_block:
        assert result is not None
    else:
        assert result is None


def test_validate_and_backfill_attempt_triggers_both_new_guardrails():
    chunk = _make_hit(
        point_id="c1",
        doc_number="38/2019/QH14",
        article="Điều 59",
        text_content="Xử lý tiền chậm nộp 0,03%/ngày. Giảm 30% cho doanh nghiệp đáp ứng điều kiện.",
    )
    chunk_tt = _make_hit(
        point_id="c2",
        doc_id="doc-2",
        doc_number="80/2021/TT-BTC",
        article="Điều 21",
        text_content="Hướng dẫn xử lý tiền chậm nộp theo Luật Quản lý thuế 38/2019/QH14.",
    )
    log = logging.getLogger("test_debt_and_multi_period")

    # 1. Trigger unrequested_tax_reduction
    red_conclusion = "Doanh nghiệp được áp dụng giảm 30% thuế TNDN [1]."
    res_red = validate_and_backfill_attempt(
        question=DEBT_SETTLEMENT_QUERY,
        answer=SimpleNamespace(plain_text=None, conclusion=red_conclusion),
        conclusion_text=red_conclusion,
        used_indexes=[1],
        used_chunks=[chunk],
        retrieved_chunks=[chunk, chunk_tt],
        period_str="2021-01-01 đến 2026-12-31",
        calc_hint=None,
        note_figures=set(),
        attempt_num=1,
        log=log,
    )
    assert any("giảm 30%" in issue.lower() for issue in res_red.issues)

    # 2. Trigger empty_citation_only_conclusion
    empty_conclusion = (
        "Trường hợp nợ thuế được xử lý theo quy định tại Điều 59 "
        "Luật Quản lý thuế 38/2019/QH14 và Thông tư 80/2021/TT-BTC [1][2]."
    )
    res_empty = validate_and_backfill_attempt(
        question=DEBT_SETTLEMENT_QUERY,
        answer=SimpleNamespace(plain_text=None, conclusion=empty_conclusion),
        conclusion_text=empty_conclusion,
        used_indexes=[1, 2],
        used_chunks=[chunk, chunk_tt],
        retrieved_chunks=[chunk, chunk_tt],
        period_str="2021-01-01 đến 2026-12-31",
        calc_hint=None,
        note_figures=set(),
        attempt_num=1,
        log=log,
    )
    assert any("chỉ nêu tên điều luật" in issue.lower() for issue in res_empty.issues)


# ---------------------------------------------------------------------------
# Stage B (R2): Proactive NEED_CLARIFICATION for ambiguous debt/settlement
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "query",
    [
        DEBT_SETTLEMENT_QUERY,
        "doanh nghiep quyet toan thue tu 2021 den 2026 voi so tien uoc luong no ban dau la 11 ty",
    ],
)
def test_clarification_triggers_three_options_for_ambiguous_debt_settlement(query: str):
    chunks = [_make_hit()]
    intent = QueryIntent(goal="other", missing="debt_goal", tax_item="none", treatment="none", employee=False)
    with query_intent(query, intent):
        msg = detect_missing_case_clarification(query, chunks)
    assert msg is not None
    assert "(1)" in msg
    assert "(2)" in msg
    assert "(3)" in msg


def test_clarification_bypasses_when_explicit_goal_or_followup_given():
    chunks = [_make_hit()]

    assert detect_missing_case_clarification(EXPLICIT_LATE_PAYMENT_QUERY, chunks) is None

    for suffix in (
        "cách tính tiền chậm nộp từng giai đoạn",
        "thủ tục gia hạn nộp dần tiền thuế nợ",
        "(1)",
        "2",
        "phương án 3",
    ):
        followup = f"{DEBT_SETTLEMENT_QUERY}\nClarification: {suffix}"
        assert detect_missing_case_clarification(followup, chunks) is None


def test_clarification_leaves_normal_single_year_cit_unaffected():
    rate_chunk = _make_hit(
        doc_number="67/2025/QH15",
        article="Điều 10",
        effective_from="2025-10-01",
        effective_to=None,
        text_content=(
            "Thuế suất thuế TNDN là 20%. Áp dụng thuế suất 15% đối với doanh nghiệp có tổng doanh thu năm không quá 3 tỷ đồng; "
            "17% đối với doanh nghiệp có tổng doanh thu năm từ trên 3 tỷ đồng đến không quá 50 tỷ đồng."
        ),
    )

    # Complete single-year query does not trigger clarification.
    complete_q = "Doanh nghiệp có doanh thu năm 2025 là 5 tỷ, thu nhập tính thuế 1 tỷ, tính thuế TNDN phải nộp?"
    assert detect_missing_case_clarification(complete_q, [rate_chunk]) is None

    # Existing missing-revenue single-year CIT case still produces the revenue prompt, not the 3-option debt prompt.
    missing_rev_q = "Công ty tôi có thu nhập tính thuế năm 2025 là 2 tỷ, tính thuế TNDN phải nộp?"
    msg = detect_missing_case_clarification(missing_rev_q, [rate_chunk])
    assert msg is not None
    assert "doanh thu" in msg.lower()
    assert "(1)" not in msg


# ---------------------------------------------------------------------------
# Stage C (R3): Multi-period parsing, routing, retrieval, prompts & generator
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "period_text",
    [
        "từ 2021 đến 2026",
        "từ năm 2021 đến năm 2026",
        "giai đoạn 2021-2026",
        "giai đoạn 2021–2026",
        "2021-2026",
    ],
)
def test_parse_tax_period_year_ranges(period_text: str):
    assert parse_tax_period(period_text) == (date(2021, 1, 1), date(2026, 12, 31))


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        (DEBT_SETTLEMENT_QUERY, (date(2021, 1, 1), date(2026, 12, 31))),
        ("quy định áp dụng từ năm 2021 đến năm 2026", (date(2021, 1, 1), date(2026, 12, 31))),
        ("quyết toán giai đoạn 2021-2026", (date(2021, 1, 1), date(2026, 12, 31))),
        ("chuyển lỗ từ năm 2021 đến năm 2026", (date(2021, 1, 1), date(2026, 12, 31))),
        ("chuyển lỗ năm 2021 sang kỳ 2025", (date(2025, 1, 1), date(2025, 12, 31))),
    ],
)
def test_extract_unique_period_from_question_multi_year_and_carryover(
    question: str, expected: tuple[date, date]
):
    assert extract_unique_period_from_question(question) == expected


@pytest.mark.parametrize(
    ("start", "end", "expected"),
    [
        (date(2021, 1, 1), date(2026, 12, 31), True),
        ("2021-01-01", "2026-12-31", True),
        ("2021-01-01T00:00:00Z", "2026-12-31T23:59:59Z", True),
        (date(2025, 1, 1), date(2025, 12, 31), False),
        ("2025-01-01", "2025-12-31", False),
        (None, "2026-12-31", False),
        ("2021-01-01", None, False),
    ],
)
def test_is_multi_year_period(start, end, expected: bool):
    assert is_multi_year_period(start, end) is expected


def test_scope_router_prefers_multi_year_question_period_over_llm_single_year(
    monkeypatch,
):
    llm_payload = json.dumps(
        {
            "is_cit": True,
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "needs_clarification": False,
            "clarification_msg": None,
            "canonical_query": "quyết toán thuế nợ ban đầu 11 tỷ từ 2021 đến 2026",
        }
    )
    monkeypatch.setattr(
        "app.modules.rag.query.router.llm_model",
        SimpleNamespace(invoke=lambda prompt: SimpleNamespace(content=llm_payload)),
    )

    analysis = ScopeRouter.analyze(DEBT_SETTLEMENT_QUERY)
    assert analysis.is_cit is True
    assert analysis.needs_clarification is False
    assert analysis.period_start == date(2021, 1, 1)
    assert analysis.period_end == date(2026, 12, 31)


def test_retriever_search_keeps_mid_period_hits(monkeypatch):
    strict_hits = [
        _make_hit(
            point_id=f"new-{i}",
            doc_id=f"doc-new-{i}",
            doc_number="108/2025/QH15",
            effective_from="2026-01-01",
            effective_to=None,
            score=0.85,
        )
        for i in range(6)
    ]
    mid_hits = [
        _make_hit(
            point_id=f"old-{i}",
            doc_id=f"doc-old-{i}",
            doc_number="38/2019/QH14",
            effective_from="2020-07-01",
            effective_to="2025-12-31",
            score=0.72,
        )
        for i in range(2)
    ]

    monkeypatch.setattr(
        retriever_module,
        "embedding_model",
        SimpleNamespace(embed_query=lambda _q: [0.1, 0.2]),
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_explicit_reference_hits", lambda *args, **kwargs: []
    )

    def fake_query(query_vector, temporal_filter, candidate_limit, **kwargs):
        is_mid_period = any(
            getattr(c, "key", None) == "effective_to"
            and getattr(getattr(c, "range", None), "lt", None) is not None
            for c in (getattr(temporal_filter, "must", None) or [])
        )
        if is_mid_period:
            return list(mid_hits)
        return list(strict_hits[:candidate_limit])

    monkeypatch.setattr(TemporalRetriever, "_query", staticmethod(fake_query))

    results = TemporalRetriever._search(
        "tính tiền chậm nộp",
        "2021-01-01",
        "2026-12-31",
        6,
    )
    result_ids = {h.id for h in results}
    assert {"old-0", "old-1"}.issubset(result_ids)
    assert len(results) >= 8


@pytest.mark.parametrize("limit", [2, 3, 6])
def test_retriever_retrieve_balances_old_and_new_chunks(monkeypatch, limit: int):
    old_hits = [
        _make_hit(
            point_id=f"old-{i}",
            doc_id="doc-old",
            doc_number="38/2019/QH14",
            article=f"Điều {50 + i}",
            effective_from="2020-07-01",
            effective_to="2025-12-31",
            score=0.60,
        )
        for i in range(4)
    ]
    new_hits = [
        _make_hit(
            point_id=f"new-{i}",
            doc_id="doc-new",
            doc_number="108/2025/QH15",
            article=f"Điều {10 + i}",
            effective_from="2026-01-01",
            effective_to=None,
            score=0.95,
        )
        for i in range(4)
    ]

    class FakeScorer:
        def score(self, query: str, passages: list[str]) -> list[float]:
            # Give new-period chunks higher scores so unbalanced reranking would starve old-period chunks.
            return [0.95 if "108/2025/QH15" in p else 0.70 for p in passages]

    monkeypatch.setattr(retriever_module, "_reranker", FakeScorer())
    monkeypatch.setattr(
        TemporalRetriever,
        "_search",
        staticmethod(lambda *args, **kwargs: old_hits + new_hits),
    )

    ranked = TemporalRetriever.retrieve(
        EXPLICIT_LATE_PAYMENT_QUERY,
        "2021-01-01",
        "2026-12-31",
        limit=limit,
    )
    assert len(ranked) == limit
    old_count = sum(
        1 for h in ranked if (h.payload.get("effective_to") or "")[:10] == "2025-12-31"
    )
    new_count = sum(1 for h in ranked if h.payload.get("effective_to") is None)
    assert old_count >= 1
    assert new_count >= 1
    if limit == 6:
        assert old_count == 3
        assert new_count == 3


def test_retrieve_for_chat_fetches_transitional_via_search_and_protects_buckets(
    monkeypatch,
):
    old_hit_1 = _make_hit(
        point_id="old-1",
        doc_id="doc-old",
        doc_number="38/2019/QH14",
        article="Điều 59",
        effective_from="2020-07-01",
        effective_to="2025-12-31",
        text_content="Mức tính tiền chậm nộp là 0,03%/ngày.",
        rerank_score=0.65,
    )
    new_hit_1 = _make_hit(
        point_id="new-1",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 12",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Người nộp thuế chậm nộp tiền thuế phải nộp tiền chậm nộp 0,03%/ngày.",
        rerank_score=0.92,
    )
    new_hit_2 = _make_hit(
        point_id="new-2",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 13",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Xử lý khoản tiền thuế nợ và thời hạn nộp thuế.",
        rerank_score=0.90,
    )
    new_hit_3 = _make_hit(
        point_id="new-3",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 14",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Biện pháp đôn đốc thu tiền thuế nợ.",
        rerank_score=0.88,
    )
    transitional_hit = _make_hit(
        point_id="trans-1",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 45",
        clause="Khoản 1",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Điều khoản chuyển tiếp: Khoản nợ thuế phát sinh trước năm 2026 được tiếp tục xử lý chuyển tiếp.",
        rerank_score=0.55,
    )

    monkeypatch.setattr(
        TemporalRetriever,
        "retrieve",
        staticmethod(lambda *args, **kwargs: [old_hit_1, new_hit_1, new_hit_2, new_hit_3]),
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_split_part_siblings", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_missing_article_siblings", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_neighbour_points", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        TemporalRetriever,
        "_search",
        staticmethod(lambda q, ps, pe, lim, **kw: [transitional_hit]),
    )
    monkeypatch.setattr(
        retriever_module,
        "_reranker",
        SimpleNamespace(score=lambda q, passages: [0.55 for _ in passages]),
    )

    selected = TemporalRetriever.retrieve_for_chat(
        EXPLICIT_LATE_PAYMENT_QUERY,
        "2021-01-01",
        "2026-12-31",
    )
    ids = {h.id for h in selected}
    assert len(selected) <= MAX_PROMPT_CHUNKS
    assert "old-1" in ids
    assert "trans-1" in ids
    assert any(h.id.startswith("new-") for h in selected)


def test_retrieve_for_chat_scroll_fallback_with_none_id_and_single_year_unaffected(
    monkeypatch,
):
    old_hit = _make_hit(
        point_id="old-1",
        doc_id="doc-old",
        doc_number="38/2019/QH14",
        article="Điều 59",
        effective_from="2020-07-01",
        effective_to="2025-12-31",
        text_content="Tiền chậm nộp 0,03%/ngày.",
        rerank_score=0.70,
    )
    new_hit = _make_hit(
        point_id="new-1",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 12",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Tiền chậm nộp theo quy định mới 0,03%/ngày.",
        rerank_score=0.90,
    )
    # Two scrolled transitional hits with id=None to ensure _safe_hit_key avoids collisions.
    scroll_trans_1 = _make_hit(
        point_id=None,
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 45",
        clause="Khoản 1",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Quy định chuyển tiếp đối với tiền thuế nợ phát sinh trước 01/01/2026.",
    )
    scroll_trans_2 = _make_hit(
        point_id=None,
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 45",
        clause="Khoản 2",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Điều khoản chuyển tiếp đối với hồ sơ quyết toán thuế chưa hoàn thành.",
    )

    scroll_calls: list[dict] = []

    class DummyQdrant:
        def scroll(self, **kwargs):
            scroll_calls.append(kwargs)
            return ([scroll_trans_1, scroll_trans_2], None)

    monkeypatch.setattr(retriever_module, "qdrant_client", DummyQdrant())
    monkeypatch.setattr(
        retriever_module, "_fetch_split_part_siblings", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_missing_article_siblings", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        retriever_module, "_fetch_neighbour_points", lambda *args, **kwargs: []
    )
    monkeypatch.setattr(
        TemporalRetriever, "_search", staticmethod(lambda *args, **kwargs: [])
    )
    monkeypatch.setattr(
        retriever_module,
        "_reranker",
        SimpleNamespace(score=lambda q, passages: [0.60 for _ in passages]),
    )

    # Multi-year query falls back to scroll and keeps transitional chunk even when id is None.
    monkeypatch.setattr(
        TemporalRetriever,
        "retrieve",
        staticmethod(lambda *args, **kwargs: [old_hit, new_hit]),
    )
    selected_multi = TemporalRetriever.retrieve_for_chat(
        EXPLICIT_LATE_PAYMENT_QUERY,
        "2021-01-01",
        "2026-12-31",
    )
    assert len(scroll_calls) >= 1
    assert any("chuyển tiếp" in (h.payload.get("text_content") or "").lower() for h in selected_multi)

    # Single-year query must NOT trigger transitional scroll lookup.
    scroll_calls.clear()
    monkeypatch.setattr(
        TemporalRetriever,
        "retrieve",
        staticmethod(lambda *args, **kwargs: [old_hit]),
    )
    selected_single = TemporalRetriever.retrieve_for_chat(
        "tính tiền chậm nộp khoản nợ 11 tỷ năm 2025",
        "2025-01-01",
        "2025-12-31",
    )
    assert scroll_calls == []
    assert [h.id for h in selected_single] == ["old-1"]


def test_protect_multi_year_selection_preserves_old_new_and_transitional():
    new_hits = [
        _make_hit(
            point_id=f"new-{i}",
            doc_id="doc-new",
            doc_number="108/2025/QH15",
            article=f"Điều {10 + i}",
            effective_from="2026-01-01",
            effective_to=None,
            text_content=f"Quy định mới số {i}.",
            rerank_score=0.95 - i * 0.02,
        )
        for i in range(5)
    ]
    old_hit = _make_hit(
        point_id="old-1",
        doc_id="doc-old",
        doc_number="38/2019/QH14",
        article="Điều 59",
        effective_from="2020-07-01",
        effective_to="2025-12-31",
        text_content="Quy định cũ 0,03%/ngày.",
        rerank_score=0.60,
    )
    trans_hit = _make_hit(
        point_id="trans-1",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 45",
        effective_from="2026-01-01",
        effective_to=None,
        text_content="Điều khoản chuyển tiếp xử lý nợ thuế.",
        rerank_score=0.55,
    )

    protected = _protect_multi_year_selection(
        list(new_hits),
        [*new_hits, old_hit, trans_hit],
        "2021-01-01",
        "2026-12-31",
    )
    ids = {h.id for h in protected}
    assert len(protected) <= MAX_PROMPT_CHUNKS
    assert "old-1" in ids
    assert "trans-1" in ids
    assert sum(1 for h in protected if str(h.id).startswith("new-")) >= 2


def test_build_grounded_answer_prompt_multi_period_block():
    prompt_explicit = build_grounded_answer_prompt(
        question="test",
        context="[1] ...",
        period_str="2025-01-01 đến 2025-12-31",
        is_multi_period=True,
    )
    prompt_auto = build_grounded_answer_prompt(
        question="test",
        context="[1] ...",
        period_str="2021-01-01 đến 2026-12-31",
    )
    prompt_single = build_grounded_answer_prompt(
        question="test",
        context="[1] ...",
        period_str="2025-01-01 đến 2025-12-31",
    )

    for multi_prompt in (prompt_explicit, prompt_auto):
        low = multi_prompt.lower()
        assert "chuyển tiếp" in low
        assert "hiệu lực" in low
        assert "giai đoạn" in low

    assert "chuyển tiếp" not in prompt_single.lower()
    assert len(prompt_explicit) > len(prompt_single)


def test_generator_bypasses_late_payment_missing_facts_only_for_multi_year(
    monkeypatch,
):
    old_chunk = _make_hit(
        point_id="old-1",
        doc_id="doc-old",
        doc_number="38/2019/QH14",
        article="Điều 59",
        effective_from="2020-07-01",
        effective_to="2025-12-31",
        text_content=(
            "Giai đoạn từ 2021 đến 2025: Mức tính tiền chậm nộp bằng 0,03%/ngày "
            "tính trên số tiền thuế chậm nộp 11 tỷ."
        ),
        score=0.88,
    )
    new_chunk = _make_hit(
        point_id="new-1",
        doc_id="doc-new",
        doc_number="108/2025/QH15",
        article="Điều 12",
        effective_from="2026-01-01",
        effective_to=None,
        text_content=(
            "Từ năm 2026: Mức tính tiền chậm nộp là 0,03%/ngày và áp dụng quy định chuyển tiếp "
            "đối với khoản nợ phát sinh trước 2026."
        ),
        score=0.90,
    )

    missing_late_facts = MissingFacts(
        category="late_payment",
        facts=("số ngày chậm nộp",),
        message="Để tính tiền chậm nộp, vui lòng cung cấp số ngày chậm nộp.",
    )
    monkeypatch.setattr(
        generator_module, "evaluate_formula", lambda q, chunks: missing_late_facts
    )

    captured_prompt_kwargs: list[dict] = []
    real_prompt_builder = build_grounded_answer_prompt

    def spy_prompt_builder(*args, **kwargs):
        captured_prompt_kwargs.append(kwargs)
        return real_prompt_builder(*args, **kwargs)

    monkeypatch.setattr(
        generator_module, "build_grounded_answer_prompt", spy_prompt_builder
    )
    llm_reply = json.dumps(
        {
            "answerable": True,
            "used_sources": [1, 2],
            "conclusion": (
                "Giai đoạn 2021-2025 áp dụng mức tính tiền chậm nộp 0,03%/ngày theo Luật Quản lý thuế 38/2019/QH14 [1]; "
                "từ năm 2026 áp dụng mức 0,03%/ngày và quy định chuyển tiếp theo Luật 108/2025/QH15 [2]."
            ),
        }
    )
    monkeypatch.setattr(
        generator_module,
        "llm_model",
        SimpleNamespace(invoke=lambda prompt: SimpleNamespace(content=llm_reply)),
    )

    # Multi-year late-payment bypasses MissingFacts NEED_CLARIFICATION and proceeds to ANSWERED.
    outcome_multi = GroundedGenerator.generate_answer(
        EXPLICIT_LATE_PAYMENT_QUERY,
        [old_chunk, new_chunk],
        "2021-01-01 đến 2026-12-31",
    )
    assert outcome_multi["answer_status"] == AnswerStatus.ANSWERED
    assert captured_prompt_kwargs
    assert captured_prompt_kwargs[-1].get("is_multi_period") is True

    # Single-year late-payment without days still returns NEED_CLARIFICATION.
    outcome_single = GroundedGenerator.generate_answer(
        "tính tiền chậm nộp khoản nợ 11 tỷ năm 2025",
        [old_chunk],
        "2025-01-01 đến 2025-12-31",
    )
    assert outcome_single["answer_status"] == AnswerStatus.NEED_CLARIFICATION
