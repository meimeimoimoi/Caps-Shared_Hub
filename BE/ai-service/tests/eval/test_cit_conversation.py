"""Regression cases for the structured annual CIT path, with optional local model evaluation."""
import os
import json
import time
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.api.chat_routes import _chat_query
from app.config import settings
from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint
from app.modules.rag.generation.cit_answer import answer_cit_case
from app.modules.rag.generation.generator import GroundedGenerator
from app.modules.rag.generation.prompts import build_grounded_answer_prompt
from app.modules.rag.query.cit_conversation import (
    Absence, CitCase, ClassifiedAbsence, ClassifiedTurn, ExtractionUnavailable, Turn, classify, extract_case, replay,
)
from app.modules.rag.query.clarification import detect_missing_case_clarification
from app.modules.rag.query.router import ScopeRouter
from app.modules.rag.query.tax_intent import asks_payable, intent_for, query_intent, tax_treatment
from app.modules.rag.retrieval.retriever import TemporalRetriever
from app.schemas.ai_results import ClassifiedIntent, QueryIntent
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
    assert case.evidence["revenue"].turn == 1
    assert case.evidence["revenue"].confirmed_at == 3
    assert case.evidence["expenses"].turn == 4
    assert case.evidence["rate"].status == "assumed"
    assert "unknown" not in case.evidence
    assert case.loss is None and case.other is None

@pytest.mark.parametrize("text,labels", CASES)
def test_verified_inputs(text,labels):
    absent = (Absence(fields=["other", "loss"], quote="không có thu nhập khác và lỗ kết chuyển"),)
    case = replay([text], [Turn(action="new", labels=labels, absences=absent)])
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
        if text == CASES[4][0]:
            assert case.other == case.loss == 0
            assert case.evidence["other"].quote in text and case.evidence["loss"].quote in text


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


@pytest.mark.parametrize("connector", ["và", "trong đó"])
def test_connectors_do_not_change_verified_operands(connector):
    text = f"Doanh thu 10 tỷ, {connector} chi phí được trừ 6 tỷ, thuế suất 17%. Tính thuế TNDN phải nộp."
    intent = QueryIntent(goal="payable", tasks=["calculation"], tax_item="none",
                         treatment="none", missing="none", employee=False)
    turn = Turn(action="new", labels=["revenue", "expenses"])
    case = replay([text], [turn])
    assert (case.revenue, case.expenses, case.rate) == (10e9, 6e9, 17)
    with query_intent(text, intent):
        assert compute_chat_cit_hint(text, []).expected_tax_label == "680 triệu đồng"

    extra = text.replace("6 tỷ", "6 tỷ, bao gồm 1 tỷ chưa phân loại")
    with query_intent(extra, intent):
        assert compute_chat_cit_hint(extra, []).formula_only
    with pytest.raises(ValueError):
        replay([extra], [turn])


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
    turn = ClassifiedTurn(absences=(), action="new", labels=["revenue", "expenses"], percentages=[role])
    case = replay([question], [turn])
    assert case.rate is None
    assert role == "other" or case.missing()


def test_mixed_percentages_and_tax_rate_evidence():
    question = "Biên lợi nhuận 40%, doanh thu 10 tỷ, chi phí 6 tỷ, thuế suất 17%"
    turn = ClassifiedTurn(absences=(), action="new", labels=["revenue", "expenses"], percentages=["other", "cit_rate"])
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


def test_pending_rate_is_resolved_by_a_bare_percentage():
    turns = [Turn(action="new", labels=["revenue", "expenses"]), Turn(action="continue", labels=[])]
    lines = [CASES[4][0], "15%"]
    assert replay(lines, turns).pending == "rate"
    case = replay(lines + ["15%"], turns + turns[-1:])
    assert case.rate == 15 and not case.missing()
    assert case.revenue == 10e9 and case.expenses == 6e9


def test_nested_previous_and_original_are_distinct():
    lines = [CASES[4][0], "Chi phí 7 tỷ", "Chi phí 8 tỷ"]
    turns = [Turn(action="new", labels=["revenue", "expenses"])] + [
        Turn(action="scenario", labels=["expenses"]) for _ in range(2)
    ]
    previous = Turn(action="previous", labels=[])
    assert replay(lines + ["trước"], turns + [previous]).expenses == 7e9
    assert replay(lines + ["trước"] * 2, turns + [previous] * 2).expenses == 6e9
    assert replay(lines + ["ban đầu"], turns + [Turn(action="restore", labels=[])]).expenses == 6e9

@pytest.mark.parametrize("quote", ["Không phát sinh khoản thu nào khác", "không có nguồn thu bổ sung"])
def test_absent_adjustments_require_matching_evidence(quote):
    turn = Turn(action="new", labels=["revenue"], absences=[
        Absence(fields=["other","loss"], quote=quote),
        Absence(fields=["expenses"], quote="không có chi phí"),
    ])
    case = replay(["Doanh thu 10 tỷ. " + quote], [turn])
    assert case.other == 0 and case.loss is None and case.expenses is None


def test_repeated_percentage_survives_history_filter(monkeypatch):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    history = [ChatHistoryTurn(role="user", content=line) for line in (CASES[4][0], "15%")]
    turns = [Turn(action="new", labels=["revenue", "expenses"])] + [Turn(action="continue", labels=[])] * 2
    with patch("app.modules.rag.query.cit_conversation.classify", return_value=turns) as model:
        case = extract_case("15%", history, time.monotonic() + 5)
    assert model.call_args.args[0] == [CASES[4][0], "15%", "15%"]
    assert case.rate == 15 and case.evidence["rate"].turn == 3 and not case.missing()


def test_estimate_distinguishes_missing_from_explicit_zero():
    quote = "không có thu nhập khác và lỗ kết chuyển"
    turn = Turn(action="new", labels=["revenue", "expenses"],
                absences=[Absence(fields=["other", "loss"], quote=quote)])
    case = replay([CASES[4][0]], [turn])
    assert case.evidence["loss"].quote == quote
    result = answer_cit_case(case, [_method()], "2026")["answer"]
    assert "680 triệu đồng" in result and "bạn cung cấp" in result
    assert "bằng 0 đồng: thu nhập được miễn thuế." in result
    case = CitCase(revenue=10e9, expenses=6e9, rate=17)
    result = answer_cit_case(case, [_method()], "2026")["answer"]
    assert "bằng 0 đồng: thu nhập khác, lỗ kết chuyển" in result
    assert case.other is None and case.loss is None


def test_scenario_evidence_is_scoped_to_snapshot():
    turns = [Turn(action="new", labels=["revenue", "expenses"]), Turn(action="scenario", labels=["expenses"])]
    lines = [CASES[4][0], "Nếu chi phí là 7 tỷ?"]
    case = replay(lines, turns)
    assert case.evidence["expenses"].status == "scenario"
    assert case.evidence["expenses"].turn == 2
    original = replay(lines + ["ban đầu"], turns + [Turn(action="restore", labels=[])])
    assert not original.scenario and original.evidence["expenses"].turn == 1


def _intent(goal, missing="none", tax="none", treatment="none"):
    return QueryIntent(goal=goal, missing=missing, tax_item=tax, treatment=treatment, employee=False)


def test_semantic_goal_is_question_scoped_and_restored():
    text = "Bên em cần dành ra bao nhiêu tiền cho nghĩa vụ TNDN?"
    with query_intent(text, _intent("payable")):
        assert asks_payable(text)
        assert intent_for("Câu hỏi khác") is None
        assert "thu nhập tính thuế" in detect_missing_case_clarification(text, [])
        with query_intent(text, _intent("rule", "loss")):
            assert not asks_payable(text)
            assert detect_missing_case_clarification(text, []) is None
        assert asks_payable(text)
    assert intent_for(text) is None


def test_scope_cannot_invent_another_tax_or_override_explicit_amounts():
    text = "PIT có làm tăng khoản thu bán hàng khi quyết toán TNDN?"
    with query_intent(text, _intent("rule", tax="TNCN", treatment="revenue")):
        assert tax_treatment(text).topics == ["doanh thu"]
    with query_intent(text, _intent("rule", tax="GTGT", treatment="expense")):
        assert tax_treatment(text) is None
    with query_intent(CASES[4][0], _intent("payable", "base")):
        assert detect_missing_case_clarification(CASES[4][0], []) is None


@pytest.mark.parametrize("action", ["complex", "deemed"])
def test_specialist_intent_is_forwarded_without_simple_calculation(monkeypatch, action):
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    text = "Bán được 2 tỷ, không thể bóc tách chi phí, xác định nghĩa vụ TNDN."
    with patch("app.modules.rag.query.cit_conversation.classify",
               return_value=[Turn(action=action, labels=["revenue"])]) as model:
        intent = extract_case(text, [], time.monotonic() + 5)
    assert intent.goal == action
    model.assert_called_once()
    if action == "deemed":
        with query_intent(text, intent):
            assert "ngành nghề" in detect_missing_case_clarification(text, [])


@pytest.mark.parametrize("negation,meaning,expected", [
    ("chưa biết", "absent", None),
    ("không phát sinh", "unknown", None),
    ("không phát sinh", "absent", 0),
])
def test_model_cannot_use_unknown_expenses_as_zero(negation, meaning, expected):
    quote = f"{negation} chi phí"
    proof = ClassifiedAbsence(fields=["expenses"], quote=quote, meaning=meaning, negation=negation)
    turn = ClassifiedTurn(action="new", labels=["revenue"], percentages=[], absences=[proof])
    case = replay([f"Doanh thu 7 tỷ, {quote}"], [turn])
    assert case.expenses == expected


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
@pytest.mark.parametrize("text", [
    "Chi phí tiếp khách có cần hóa đơn không?",
    "Công ty có thể chuyển lỗ trong bao lâu?",
])
def test_live_legal_questions_are_not_amount_requests(monkeypatch, text):
    monkeypatch.setattr(settings, "SCOPE_ROUTER_FAST_PATH_ENABLED", False)
    start = time.monotonic()
    result = ScopeRouter.analyze(text, "2026", deadline=start + 60)
    print("scope latency", round(time.monotonic() - start, 2))
    assert result.is_cit and result.intent.goal == "rule"
    with query_intent(text, result.intent):
        assert not asks_payable(text)
        assert detect_missing_case_clarification(text, []) is None


def test_expense_question_with_amount_is_not_a_payment_request():
    assert not asks_payable("Khoản chi phí 2 triệu có được trừ khi tính thuế TNDN không?")


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
def test_live_unknown_expense_cannot_create_zero():
    text = "Doanh thu 7 tỷ, chưa biết chi phí, tính thuế TNDN"
    turns = classify([text], time.monotonic() + 60)
    case = replay([text], turns)
    assert case is not None and case.expenses is None and case.pending == "expenses"


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
def test_live_adjustment_cannot_become_deductible():
    text = "Doanh thu 2 tỷ, chi phí không được trừ 1 tỷ, tính thuế TNDN"
    turns = classify([text], time.monotonic() + 60)
    assert turns[0].action == "complex"
    assert replay([text], turns) is None


def test_resume_calculation_preserves_source_period_after_a_different_topic(monkeypatch):
    from app.api.chat_routes import _resolve_context
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "active")
    req = ChatQueryRequest(
        question="Quay lại bài tính trước, sửa chi phí thành 7 tỷ",
        history=[
            ChatHistoryTurn(role="user", content="Doanh thu 10 tỷ, chi phí 6 tỷ, thuế suất 17%, tính thuế TNDN"),
            ChatHistoryTurn(role="assistant", content="Kết quả ước tính", period_start="2025-01-01", period_end="2025-12-31"),
            ChatHistoryTurn(role="user", content="Hạn chuyển lỗ?", period_start="2026-01-01", period_end="2026-12-31"),
        ])
    turns = [Turn(action="new", labels=["revenue", "expenses"]), Turn(action="other", labels=[]),
             Turn(action="resume", labels=["expenses"])]
    with patch("app.modules.rag.query.cit_conversation.classify", return_value=turns):
        context, case, _ = _resolve_context(req, time.monotonic() + 10)
    assert context.effective_tax_period == "2025-01-01..2025-12-31"
    assert (case.revenue, case.expenses, case.rate) == (10e9, 7e9, 17)


def test_ambiguous_context_asks_for_subject_before_retrieval():
    req = ChatQueryRequest(question="Khoản đó thì sao?", history=[
        ChatHistoryTurn(role="user", content="Chi phí tiếp khách và chi phí vận tải cần giấy tờ gì?")])
    response = SimpleNamespace(content='{"action":"ambiguous","sources":[],"subject":"","replaced":[],"standalone_question":""}')
    with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama", return_value=response), \
         patch.object(TemporalRetriever, "retrieve_for_chat") as retrieve:
        result = _chat_query(req)
    assert result.answer_status == "NEED_CLARIFICATION"
    assert "khoản nào" in result.answer
    retrieve.assert_not_called()


@pytest.mark.parametrize("task", [
    "definition", "eligibility", "deductibility", "lookup", "comparison", "calculation", "case",
])
def test_task_drives_calculation_and_can_be_used_by_fast_scope(task):
    question = "Khoản chi 20 triệu khi tính thuế TNDN được xử lý thế nào?"
    intent = ClassifiedIntent(tasks=[task], subjects=(), fragments=(), goal="payable" if task == "calculation" else "rule",
                              missing="none", tax_item="none", treatment="none", employee=False)
    with patch("app.modules.rag.query.router.invoke_ollama_structured", return_value=intent) as classify_intent:
        analysis = ScopeRouter.analyze(question, "2026", require_intent=True)
        classify_intent.assert_called_once()
    assert analysis.intent == intent and not analysis.intent.multipart
    assert analysis.period_start.year == 2026
    with query_intent(question, analysis.intent):
        assert asks_payable(question) == (task == "calculation")


def test_combined_question_preserves_task_order_without_blocking_the_legal_part():
    question = "Chuyển lỗ là gì và tính giúp tôi số thuế sau khi chuyển lỗ?"
    intent = _intent("payable", "base").model_copy(update={"tasks": ("definition", "calculation")})
    with query_intent(question, intent):
        assert detect_missing_case_clarification(question, []) is None
        prompt = build_grounded_answer_prompt(question, "Căn cứ", "2026")
        assert prompt.index("Giải nghĩa thuật ngữ") < prompt.index("Chỉ dùng kết quả đã kiểm chứng")
        assert "Tách từng ý" in prompt


def test_fast_classification_failure_preserves_scope_and_deadline():
    deadline = time.monotonic() + 20
    with patch("app.modules.rag.query.router.invoke_ollama_structured", side_effect=TimeoutError) as model:
        result = ScopeRouter.analyze("Chi phí tiếp khách được trừ khi tính TNDN không?", "2026",
                                     require_intent=True, deadline=deadline)
    assert model.call_args.kwargs["deadline"] == deadline
    assert result.is_cit and result.period_start.year == 2026 and result.intent is None


def test_legal_question_does_not_call_the_tax_calculator(monkeypatch):
    question = "Chi phí 20 triệu có được trừ khi tính thuế TNDN không?"
    monkeypatch.setattr(settings, "CALC_TOOL_CALLING_ENABLED", True)
    intent = _intent("rule").model_copy(update={"tasks": ("deductibility",)})
    response = SimpleNamespace(content='{"answerable":false,"used_sources":[],"conclusion":""}')
    with (
        query_intent(question, intent),
        patch("app.modules.rag.generation.generator.dispatch_tax_tools") as dispatcher,
        patch("app.modules.rag.generation.generator.invoke_chat_ollama", return_value=response) as answer,
    ):
        GroundedGenerator.generate_answer(question, [_method()], "2026")
    dispatcher.assert_not_called()
    assert "Kết luận khả năng được trừ" in answer.call_args.args[1]


def test_treatment_uses_scope_once_and_verified_estimates_reuse_existing_routing():
    with patch("app.modules.rag.query.router.invoke_chat_ollama") as model:
        model.return_value = SimpleNamespace(content=json.dumps({
            "domain": "corporate_tax", "period_start": None, "period_end": None,
            "needs_clarification": False, "intent": {
                "tasks": ["deductibility"], "tax_item": "TNCN", "treatment": "expense",
                "goal": "rule", "missing": "none", "employee": True,
            },
        }))
        treatment = ScopeRouter.analyze("Thuế TNCN nhân viên có được trừ khi tính TNDN không?",
                                        "2026", require_intent=True)
        calc = ScopeRouter.analyze(CASES[4][0], "2026", verified_calculation=True)
        model.assert_called_once()
    assert treatment.intent.tasks == ("deductibility",)
    assert calc.intent.requests_calculation


def test_missing_calculation_inputs_keep_the_independent_question(monkeypatch):
    from app.modules.rag.calculation.formula_math import MissingFacts
    from app.modules.rag.tools.dispatcher import ToolDispatchResult

    question = "Chuyển lỗ là gì và thuế TNDN sau chuyển lỗ là bao nhiêu?"
    monkeypatch.setattr(settings, "CALC_TOOL_CALLING_ENABLED", True)
    intent = _intent("payable", "base").model_copy(update={"tasks": ("definition", "calculation")})
    missing = MissingFacts(("loss",), "Cần bổ sung số lỗ.")
    response = SimpleNamespace(content='{"answerable":false,"used_sources":[],"conclusion":""}')
    with (
        query_intent(question, intent),
        patch("app.modules.rag.generation.generator.dispatch_tax_tools",
              return_value=ToolDispatchResult(missing_facts=missing)),
        patch("app.modules.rag.generation.generator.invoke_chat_ollama", return_value=response) as answer,
    ):
        GroundedGenerator.generate_answer(question, [_method()], "2026")
    prompt = answer.call_args.args[1]
    assert missing.message in prompt and "Giải nghĩa thuật ngữ" in prompt
