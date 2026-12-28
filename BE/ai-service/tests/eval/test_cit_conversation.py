"""Regression cases for the structured annual CIT path, with optional local model evaluation."""
import os
import time
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.api.chat_routes import _chat_query
from app.config import settings
from app.modules.rag.generation.cit_answer import answer_cit_case
from app.modules.rag.query.cit_conversation import (
    CitCase, ClassifiedTurn, ExtractionUnavailable, Turn, classify, extract_case, replay,
)
from app.modules.rag.retrieval.retriever import TemporalRetriever
from app.schemas.chat_dto import ChatHistoryTurn, ChatQueryRequest

CASES = [
    ("doanh nghiệp tôi thu nhập 11ty thì phải nộp bao nhiêu tiền thuế", ["unknown"]),
    ("Doanh nghiệp tôi có khoản thu nhập khoảng 12 tỷ phải nộp bao nhiêu tiền thuế", ["unknown"]),
    ("Tính thuế giúp, revenue 12 tỷ, chi phí hợp lệ 5 tỷ, thuế suất 15%, giải thích chi tiết", ["revenue", "expenses"]),
    ("Thu nhập tính thuế 2,3 tỷ, thuế suất 17%, tính số thuế phải nộp", ["taxable"]),
    ("Năm 2026, doanh nghiệp có doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng, "
     "thuế suất áp dụng 17%, không có thu nhập khác và lỗ kết chuyển. "
     "Tính thuế TNDN phải nộp và giải thích từng bước.", ["revenue", "expenses"]),
]

def test_amounts_come_from_users_and_scenarios_restore():
    lines = [CASES[0][0], "năm 2026 thì sao", "đó là doanh thu", "6 tỷ", "thuế suất 17%",
             "Nếu chi phí là 7 tỷ thì sao?", "quay lại trường hợp ban đầu"]
    turns = [Turn(action=a, labels=b) for a,b in [
        ("new", ["unknown"]), ("continue", []), ("revenue", []), ("continue", ["unknown"]),
        ("continue", []), ("scenario", ["expenses"]), ("restore", []),
    ]]
    assert replay(lines[:2], turns[:2]).unknown == 11_000_000_000
    assert replay(lines[:-1], turns[:-1]).expenses == 7_000_000_000
    case = replay(lines, turns)
    assert (case.revenue, case.expenses, case.rate) == (11_000_000_000, 6_000_000_000, 17)
    assert case.year == 2026
    assert case.loss is None and case.other is None

@pytest.mark.parametrize("text,labels", CASES)
def test_verified_inputs(text,labels):
    case = replay([text], [Turn(action="new", labels=labels)])
    if labels == ["unknown"]:
        assert case.unknown and case.taxable is None
    elif labels == ["taxable"]:
        assert case.taxable == 2_300_000_000
    else:
        assert case.revenue > case.expenses and case.rate
        if "không có" in text:
            assert case.other == case.loss == 0

@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
@pytest.mark.parametrize("text,labels", CASES)
def test_live_semantics(text,labels):
    start = time.monotonic()
    turns = classify([text], start + 60)
    print("latency", round(time.monotonic()-start,2), turns)
    assert turns[0].action == "new"
    case = replay([text], turns)
    assert case is not None
    if labels == ["unknown"]:
        assert case.unknown and case.revenue is None and case.taxable is None
    else:
        assert turns[0].labels == labels
        assert case.rate and not case.missing()


def _method():
    return SimpleNamespace(payload={
        "legal_source_id": "method", "document_number": "fixture",
        "text_content": "Số thuế TNDN phải nộp được tính bằng thu nhập tính thuế nhân với thuế suất.",
    })


def test_active_route_uses_only_user_amounts_and_no_second_model_call(monkeypatch):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    req = ChatQueryRequest(
        history=[ChatHistoryTurn(role="user", content=CASES[4][0]),
                 ChatHistoryTurn(role="assistant", content="Thuế giả định 90%, số tiền 900 tỷ")],
        question="Tôi sửa chi phí thành 5,5 tỷ",
    )
    with (
        patch("app.modules.rag.query.cit_conversation.classify", return_value=[
            Turn(action="new", labels=["revenue", "expenses"]),
            Turn(action="continue", labels=["expenses"]),
        ]) as model,
        patch.object(TemporalRetriever, "retrieve_cit_evidence", return_value=[_method()]) as retrieve,
        patch("app.api.routes.GroundedGenerator.generate_answer") as generate,
    ):
        result = _chat_query(req)
    assert model.call_args.args[0] == [CASES[4][0], req.question]
    retrieve.assert_called_once_with("2026-01-01", "2026-12-31", needs_base=True)
    generate.assert_not_called()
    assert result.answer_status == "ANSWERED"
    assert "765 triệu đồng" in result.answer and "90%" not in result.answer
    assert len(result.citations) == 1


def test_answer_distinguishes_unsupported_rate_and_missing_method():
    case = CitCase(revenue=10e9, expenses=6e9, rate=17)
    result = answer_cit_case(case, [], "2026")
    assert result["answer_status"] == "REJECTED"
    assert "680 triệu đồng" in result["answer"] and "Chưa tìm thấy" in result["answer"]
    case.rate = None
    result = answer_cit_case(case, [_method()], "2026")
    assert "Chưa đủ căn cứ" in result["answer"] and "680" not in result["answer"]


def test_new_case_does_not_inherit_rate_or_year():
    turns = [Turn(action="new", labels=["revenue","expenses"]), Turn(action="new", labels=["unknown"])]
    case = replay([CASES[4][0], CASES[0][0]], turns)
    assert case.rate is None and case.year is None and case.expenses is None
    assert replay([CASES[4][0], "phụ trội là gì"], [turns[0], Turn(action="other", labels=[])]) is None


def test_invented_amount_and_adjustments_do_not_enter_simple_estimates():
    with pytest.raises(ValueError):
        replay([CASES[0][0]], [Turn(action="new", labels=["revenue", "expenses"])])
    with pytest.raises(ValueError):
        replay(["Tính thuế doanh thu 2 tỷ, chi phí không được trừ 1 tỷ"],
               [Turn(action="new", labels=["revenue", "expenses"])])


@pytest.mark.parametrize("mode", ["off", "shadow"])
def test_rollout_modes_preserve_legacy_response(monkeypatch, mode):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", mode)
    with patch("app.modules.rag.query.cit_conversation.classify",
               return_value=[Turn(action="new", labels=["unknown"])]) as model:
        assert extract_case(CASES[0][0], [], time.monotonic()+10) is None
    assert model.call_count == int(mode == "shadow")


def test_partial_or_ambiguous_amounts_are_not_silently_dropped():
    with pytest.raises(ValueError):
        replay(["Doanh thu 10 tỷ, chi phí 6, tính thuế 17%"], [Turn(action="new", labels=["revenue"])])
    with pytest.raises(ValueError):
        replay(["So sánh năm 2025 và năm 2026, doanh thu 10 tỷ"],
               [Turn(action="new", labels=["revenue"])])
    case = replay([CASES[0][0], "năm 2026 thì sao", "không phải doanh thu"],
                  [Turn(action="new", labels=["unknown"]), Turn(action="continue", labels=[]),
                   Turn(action="continue", labels=[])])
    assert case.unknown == 11_000_000_000 and case.revenue is None
    assert case.year == 2026 and "11 tỷ đồng" in case.missing()


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
def test_live_scenario_and_restore():
    lines = [CASES[0][0], "năm 2026 thì sao", "đó là doanh thu", "6 tỷ", "thuế suất 17%",
             "Nếu chi phí là 7 tỷ thì sao?", "quay lại trường hợp ban đầu"]
    turns = classify(lines, time.monotonic() + 60)
    assert replay(lines[:-1], turns[:-1]).expenses == 7_000_000_000
    case = replay(lines, turns)
    assert (case.year, case.revenue, case.expenses, case.rate) == (2026, 11e9, 6e9, 17)


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
def test_live_topic_change():
    lines = [CASES[4][0], "phụ trội là gì"]
    assert replay(lines, classify(lines, time.monotonic() + 60)) is None

@pytest.mark.parametrize("role", ["other", "cit_rate", "uncertain"])
def test_profit_margin_is_never_a_tax_rate(role):
    question = "Doanh thu 10 tỷ, chi phí 6 tỷ, biên lợi nhuận 40%, tính thuế TNDN"
    turn = ClassifiedTurn(action="new", labels=["revenue", "expenses"], percentages=[role])
    case = replay([question], [turn])
    assert case.rate is None
    assert role == "other" or case.missing()


def test_mixed_percentages_and_tax_rate_evidence():
    question = "Biên lợi nhuận 40%, doanh thu 10 tỷ, chi phí 6 tỷ, thuế suất 17%"
    turn = ClassifiedTurn(action="new", labels=["revenue", "expenses"], percentages=["other", "cit_rate"])
    case = replay([question], [turn])
    assert case.rate == 17
    assert "680 triệu đồng" in answer_cit_case(case, [_method()], "2026")["answer"]


def test_active_extraction_failure_never_rewrites_user_input(monkeypatch):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    with patch("app.modules.rag.query.cit_conversation.classify", side_effect=ValueError):
        with pytest.raises(ExtractionUnavailable):
            extract_case(CASES[0][0], [], time.monotonic() + 5)


def test_conflicting_labels_cannot_silently_replace_model_output(monkeypatch):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    with patch("app.modules.rag.query.cit_conversation.classify", return_value=[
        Turn(action="new", labels=["expenses", "revenue"])
    ]):
        case = extract_case(CASES[4][0], [], time.monotonic() + 5)
    assert case.missing() and case.rate is None and case.revenue is None


def test_dispatcher_cannot_reuse_margin_for_explicit_cit_rate():
    from app.modules.rag.tools.dispatcher import _build_numeric_inventory, _is_scalar_grounded
    inv = _build_numeric_inventory("Tỷ suất lợi nhuận 40%, thuế suất áp dụng 17%", "", "")
    assert not _is_scalar_grounded(40, "calc_cit_payable", "explicit_rate_pct", inv)
    assert _is_scalar_grounded(17, "calc_cit_payable", "explicit_rate_pct", inv)
