"""Regression checks against literal questions, fixed rates and guessed business facts."""

import ast
import os
from pathlib import Path
import re
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from app.config import Settings
from app.core.cit_math import resolve_statutory_cit_rate
from app.core.legal_params import parse_rate_schedule, rate_for_tier
from app.modules.cv_screening.extractor import _has_explicit_january_date
from app.modules.drafting.tax_calculator import (
    derive_cit_calculation, draft_involves_tax_rate, is_legal_basis_field, with_role_keys,
)
from app.modules.ingestion.doc_metadata import resolve_document_metadata
from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint
from app.modules.rag.generation.validation import missing_answer_parts
from app.modules.rag.query.clarification import detect_missing_case_clarification
from app.modules.rag.query.router import ScopeRouter
from app.modules.rag.query.tax_intent import query_intent
from app.modules.rag.tools.cit_tools import CitPayableArgs, _execute_cit_payable
from app.modules.rag.tools.registry import TaxToolContext
from app.schemas.ai_results import QueryIntent
from app.schemas.chat_dto import BusinessContext
from app.schemas.cv_dto import CertificateInfo


def test_transcript_classification_obeys_request_deadline_and_model_timeout():
    from app.modules.rag.query import cit_conversation

    with patch.object(cit_conversation.settings, "OLLAMA_TIMEOUT_SECONDS", 45), patch.object(
        cit_conversation, "invoke_ollama_structured"
    ) as model:
        cit_conversation.classify(["Doanh thu 2 tỷ", "Chi phí 1 tỷ"], deadline=123.0)
    assert model.call_args.kwargs["deadline"] == 123.0
    assert model.call_args.kwargs["timeout_seconds"] == 45


def schedule(low=3, high=50):
    return [
        "Thuế suất thuế thu nhập doanh nghiệp là 22%.",
        f"Thuế suất 12% áp dụng với doanh nghiệp có doanh thu không quá {low} tỷ.",
        f"Thuế suất 18% áp dụng với doanh nghiệp có doanh thu từ trên {low} tỷ đến {high} tỷ.",
    ]


@pytest.mark.parametrize("raw,percent,expected", [
    ("0,5", 0.5, 5_000_000), ("0.125", 0.125, 1_250_000), ("17", 17, 170_000_000)
])
def test_percentage_points_across_chat_tool_and_draft(raw, percent, expected):
    q = f"Thu nhập tính thuế 1 tỷ, thuế suất {raw}%, tính số thuế TNDN phải nộp"
    chat = compute_chat_cit_hint(q, [])
    tool = _execute_cit_payable(
        CitPayableArgs(taxable_income=1_000_000_000, explicit_rate_pct=percent),
        TaxToolContext.from_chunks(q, []),
    )
    assert str(expected) in chat.expected_tax_numbers
    assert str(expected) in tool.expected_tax_numbers
    draft = derive_cit_calculation({"taxable_income": 1_000_000_000, "tax_rate": raw + "%"}, schedule()[0])
    assert draft["calculated_tax_amount"] == expected


@pytest.mark.parametrize("tier,expected,changed", [
    ("UNDER_3B", 12, None), ("FROM_3B_TO_50B", None, 18), ("OVER_50B", 22, None),
])
def test_only_whole_profile_intervals_can_select_rates(tier, expected, changed):
    assert rate_for_tier(parse_rate_schedule("\n".join(schedule())), tier) == expected
    assert rate_for_tier(parse_rate_schedule("\n".join(schedule(2, 65))), tier) == changed
    assert rate_for_tier(parse_rate_schedule(schedule()[0]), tier) is None


def test_ambiguous_profile_requires_real_revenue():
    clauses = schedule(8, 70)
    law = "\n".join(clauses)
    hits = [SimpleNamespace(payload={"text_content": c}) for c in clauses]
    tier = "FROM_3B_TO_50B"
    question = "Thu nhập tính thuế 1 tỷ, tính số thuế TNDN phải nộp"
    assert compute_chat_cit_hint(question, hits, revenue_tier=tier).formula_only
    assert "doanh thu" in detect_missing_case_clarification(
        question, hits, business_context=BusinessContext(revenue_tier=tier),
    )
    assert resolve_statutory_cit_rate(8_000_000_000, law, revenue_tier=tier) == 12
    assert resolve_statutory_cit_rate(8_000_000_001, law, revenue_tier=tier) == 18
    assert resolve_statutory_cit_rate(None, law, explicit_rate=110) is None


def test_conflicting_sources_do_not_pick_first_rate():
    law = "\n".join(schedule() + [schedule()[1].replace("12%", "13%")])
    assert resolve_statutory_cit_rate(1_000_000_000, law) is None
    assert resolve_statutory_cit_rate(None, schedule()[0] + " Thuế suất phổ thông là 21%.") is None


@pytest.mark.parametrize("amount", [10, 17, 29])
def test_rate_is_not_a_scope_rule(amount):
    reply = SimpleNamespace(content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":false}')
    with patch("app.modules.rag.query.router.invoke_chat_ollama", return_value=reply) as classify:
        result = ScopeRouter.analyze(f"Dự án đầu tư kê khai thuế suất {amount}% đúng không?", "2026")
    assert result.is_cit
    classify.assert_called_once()


def test_sector_must_come_from_the_actual_question():
    question = "Doanh thu 2 tỷ từ nuôi tảo biển, không tách được chi phí, tính thuế TNDN?"
    intent = QueryIntent(tasks=("calculation",), goal="deemed", missing="sector",
                         sector="nuôi tảo biển", treatment="none", employee=False, tax_item="none")
    with query_intent(question, intent):
        assert detect_missing_case_clarification(question, []) is None
    with query_intent(question, intent.model_copy(update={"sector": "ngân hàng"})):
        assert "ngành nghề" in detect_missing_case_clarification(question, [])


def test_unstructured_reply_cannot_satisfy_multiple_classified_tasks():
    question = "Giải thích khấu hao và so sánh hai phương pháp."
    intent = QueryIntent(tasks=("definition", "comparison"), goal="rule", missing="none",
                         treatment="none", employee=False, tax_item="none")
    with query_intent(question, intent):
        assert missing_answer_parts(question, "Khấu hao là ... [1].")


def test_template_roles_override_misleading_identifiers():
    schema = [{"id": "tax_rate", "semanticRole": "revenue"}, {"id": "tax_amount", "fillMode": "ai_narrative"}]
    snapshot = {"tax_rate": 500, "tax_amount": 20}
    assert with_role_keys(snapshot, schema) == {"revenue": 500}
    assert not draft_involves_tax_rate(snapshot, schema)
    assert not is_legal_basis_field({"id": "legal_basis", "fillMode": "user_input"})
    assert is_legal_basis_field({"id": "anything", "fillMode": "legal_basis"})


def test_certificates_cannot_borrow_dates_from_other_entries():
    text = "CPA Certificate 2023\nACCA Certificate 01/01/2023"
    assert not _has_explicit_january_date(text, CertificateInfo(name="CPA Certificate"), 2023)
    assert _has_explicit_january_date(text, CertificateInfo(name="ACCA Certificate"), 2023)


def test_declared_ingestion_type_is_used_for_unnumbered_documents():
    assert resolve_document_metadata("", "", "Thông tư") == ("Thông tư", 6)
    assert resolve_document_metadata("99/2032/NĐ-CP", "", None) == ("Nghị định", 4)


@pytest.mark.parametrize("key,value", [
    ("RAG_BASE_SCORE_FLOOR", -0.1), ("RAG_DENSE_KEEP_SCORE", 2), ("RAG_SPLIT_PART_MIN_SCORE", 1.1),
    ("CHAT_HISTORY_TURN_CHARS", 0), ("RAG_REWRITE_MIN_SECONDS", -1),
    ("RAG_RERANK_WEIGHT", 1.1), ("RAG_EXPLICIT_DOC_BOOST", 0.5), ("RAG_SCOPE_TOKENS", 0),
    ("RAG_REPAIR_TIMEOUT_SHARE", 1.1), ("RAG_GENERATION_ATTEMPTS", 0), ("CIT_HISTORY_MAX_TURNS", -1),
])
def test_invalid_limits_are_rejected(key, value):
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None, **{key: value})
    assert any(e["loc"] == (key,) for e in error.value.errors())


def _hardcoded_decisions(tree):
    """Inspect executable conditions and lookup tables rather than prompts and documentation."""
    for node in ast.walk(tree):
        if isinstance(node, (ast.Assign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else (node.target,)
            for target in targets:
                if isinstance(target, ast.Name) and re.search(
                    r"(?:CIT_RATE|TAX_RATE|MAX_SEATS|CAP_MONTHS|REVENUE_LIMIT|REVENUE_THRESHOLD|LOSS_YEARS)$",
                    target.id.upper(),
                ) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, (int, float)):
                    yield node.lineno
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
            payroll = any(isinstance(x, ast.Attribute) and x.attr == "annual_payroll"
                          for x in ast.walk(node.left))
            if payroll and isinstance(node.right, ast.Constant):
                yield node.lineno
        if isinstance(node, ast.Compare):
            values = (node.left, *node.comparators)
            names = {item.id for item in ast.walk(node) if isinstance(item, ast.Name)}
            attrs = {item.attr for item in ast.walk(node) if isinstance(item, ast.Attribute)}
            checks_text = names & {"question", "q_norm", "q_lower", "q_low"} or "message" in attrs
            checks_limit = any(
                "revenue" in name or name in {"seats_m", "seat_count", "max_seats", "cap_months"}
                for name in names | attrs
            )
            for x in values:
                if not isinstance(x, ast.Constant):
                    continue
                if checks_text and isinstance(x.value, str) and len(x.value.split()) >= 2:
                    yield node.lineno
                if checks_limit and isinstance(x.value, (float, int)) and x.value > 1:
                    yield node.lineno
        elif isinstance(node, (ast.Assign, ast.AnnAssign)) and isinstance(
            node.value, (ast.List, ast.Set, ast.Tuple, ast.Dict)
        ):
            # Dictionary values include UI copy. The dispatch keys determine the decision.
            values = [k for k in node.value.keys if k is not None] if isinstance(node.value, ast.Dict) else (node.value,)
        elif isinstance(node, ast.match_case):
            values = (node.pattern,)
        else:
            continue
        for expr in values:
            for x in ast.walk(expr):
                if not isinstance(x, ast.Constant) or not isinstance(x.value, str):
                    continue
                text = x.value.strip().casefold()
                if (re.search(r"\d\s*%|(?:miễn|giảm|trong)\s+\d+\s+năm", text)
                        or (text.endswith("?") and len(text.split()) >= 4 and "\\" not in text)):
                    yield x.lineno


def test_app_has_no_literal_tax_decisions():
    root = Path(__file__).resolve().parents[1] / "app"
    files = list(root.rglob("*.py"))
    assert files
    violations = [
        (str(path.relative_to(root)), line)
        for path in files
        for line in _hardcoded_decisions(ast.parse(path.read_text(encoding="utf-8")))
    ]
    assert not violations, violations


@pytest.mark.parametrize("source", [
    'if revenue_vnd < 4_500_000_000: pass',
    'if question == "Khi nào được giảm thuế?": pass',
    'markers = ["ưu đãi 11%", "miễn 9 năm"]',
    'STANDARD_CIT_RATE = 20',
    'monthly = float(args.annual_payroll) / 12',
    'if "từng bước" in q_norm: pass',
    'if "tiền chậm nộp" in missing.message.lower(): pass',
    'if args.seat_count > 9: pass',
    'if int(seats_m.group(1)) > 9: pass',
])
def test_decision_audit_detects_regressions(source):
    assert list(_hardcoded_decisions(ast.parse(source)))


NEGATED_SCOPE = "Tôi không hỏi ưu đãi đầu tư. Chi phí khấu hao dự án có được trừ khi tính thuế TNDN năm 2026 không?"


def test_excluded_topic_is_not_an_automatic_refusal():
    reply = SimpleNamespace(content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":false}')
    with patch("app.modules.rag.query.router.invoke_chat_ollama", return_value=reply) as classify:
        result = ScopeRouter.analyze(NEGATED_SCOPE, "2026", require_intent=True)
    assert result.is_cit and result.period_start.year == 2026
    classify.assert_called_once()


def test_scope_timeout_does_not_become_a_business_refusal():
    with patch("app.modules.rag.query.router.invoke_chat_ollama", side_effect=TimeoutError):
        with pytest.raises(TimeoutError):
            ScopeRouter.analyze(NEGATED_SCOPE, "2026", require_intent=True)


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
@pytest.mark.parametrize("question,expected", [
    (NEGATED_SCOPE, True),
    ("Doanh nghiệp mới đầu tư tại khu công nghệ cao có được ưu đãi miễn thuế theo dự án không?", False),
    ("Doanh nghiệp khấu trừ thuế TNCN cho nhân viên như thế nào?", False),
])
def test_live_scope_uses_actual_request(question, expected):
    result = ScopeRouter.analyze(question, "2026", require_intent=True)
    assert result.is_cit is expected


def test_ui_boundary_and_gaps_are_not_lost():
    law = "\n".join(schedule())
    assert resolve_statutory_cit_rate(3_000_000_000, law) == 12
    assert resolve_statutory_cit_rate(3_000_000_001, law) == 18
    assert resolve_statutory_cit_rate(None, law, revenue_tier="FROM_3B_TO_50B") is None
    gap = schedule(2, 65)
    gap[-1] = gap[-1].replace("trên 2", "trên 4")
    assert rate_for_tier(parse_rate_schedule("\n".join(gap)), "FROM_3B_TO_50B") is None

def test_structured_missing_goal_overrides_debt_words():
    q = "Doanh nghiệp nợ thuế 7 tỷ trong kỳ."
    intent = QueryIntent(tasks=("case",), goal="other", missing="debt_goal", tax_item="none",
                         treatment="none", employee=False)
    with query_intent(q, intent):
        assert "(1)" in detect_missing_case_clarification(q, [])
    with query_intent(q, intent.model_copy(update={"missing": "none"})):
        assert detect_missing_case_clarification(q, []) is None


def test_ambiguous_metadata_fails_validation():
    from app.core.business_metadata import BusinessMetadata, metadata
    raw = metadata.model_dump()
    raw["draft_roles"]["tax_amount"].append("revenue")
    with pytest.raises(ValidationError):
        BusinessMetadata.model_validate(raw)


def test_legacy_field_identifier_cannot_override_a_declared_role():
    from app.modules.drafting.draft_postprocess import _reconcile_tax_amount_fields
    schema = [{"id": "tax_amount", "semanticRole": "revenue"}, {"id": "result", "semanticRole": "tax_amount"}]
    values = {"tax_amount": 700}
    _reconcile_tax_amount_fields(values, {"tax_amount": 700}, schema, {"calculated_tax_amount": 35})
    assert values == {"tax_amount": 700, "result": 35}


def test_general_rate_lookup_does_not_request_company_revenue():
    q = "Công ty tôi muốn tìm hiểu biểu thuế suất chung."
    intent = QueryIntent(tasks=("lookup",), goal="rate", missing="none",
                         tax_item="none", treatment="none", employee=False)
    hits = [SimpleNamespace(payload={"text_content": c}) for c in schedule()]
    with query_intent(q, intent):
        assert detect_missing_case_clarification(q, hits) is None


def test_document_variants_follow_declared_type_or_code():
    assert resolve_document_metadata("12/2030/QH20", "Nghị quyết về doanh nghiệp", None) == ("Nghị quyết Quốc hội", 2)
    assert resolve_document_metadata("12/2030/QH20", "", "Bộ luật") == ("Bộ luật", 2)
    assert resolve_document_metadata("12/2030/QĐ-TTg", "", None) == ("Quyết định Thủ tướng", 5)


@pytest.mark.parametrize("seats,expected", [(7, "0 đồng"), (8, "200 triệu đồng")])
def test_car_fallback_and_tool_use_the_same_source_seat_limit(seats, expected):
    from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint
    from app.modules.rag.tools.cap_tools import CarDepreciationCapArgs, _execute_car_depreciation_cap

    text = f"Ô tô từ {seats} chỗ ngồi trở xuống có nguyên giá vượt trên 2 tỷ đồng."
    hits = [SimpleNamespace(payload={"text_content": text})]
    question = "Ô tô 8 chỗ nguyên giá 3 tỷ, khấu hao 5 năm"
    args = CarDepreciationCapArgs(original_cost=3e9, seat_count=8, depreciation_years=5)
    result = _execute_car_depreciation_cap(args, TaxToolContext.from_chunks(question, hits))
    assert result.expected_tax_label == expected
    assert compute_cap_excess_hint(question, hits) == result


def test_welfare_fallback_tracks_source_and_abstains_on_conflict():
    from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint

    question = "Lương bình quân tháng 100 triệu, chi phúc lợi 350 triệu"
    hits = [SimpleNamespace(payload={"text_content": f"Chi phúc lợi không quá {n} tháng lương."})
            for n in (2, 3)]
    assert compute_cap_excess_hint(question, hits[:1]).expected_tax_label == "150 triệu đồng"
    assert compute_cap_excess_hint(question, hits[1:]).expected_tax_label == "50 triệu đồng"
    assert compute_cap_excess_hint(question, hits) is None
    assert compute_cap_excess_hint(question, []) is None


def test_draft_explains_bracket_membership_instead_of_comparing_to_constant():
    from app.modules.drafting.calculation_note import build_calculation_note

    data = {"applicable_tax_rate_percent": 23, "calculated_taxable_income": 100, "calculated_tax_amount": 23}
    law = "Thuế suất 23% áp dụng đối với doanh nghiệp có doanh thu không quá 6 tỷ."
    assert "đủ điều kiện" in build_calculation_note({}, [], data, None, 5e9, law)
    assert "đủ điều kiện" not in build_calculation_note({}, [], data, None, 7e9, law)


def test_display_text_does_not_select_late_payment_logic():
    from app.modules.rag.calculation.formula_math import MissingFacts
    from app.modules.rag.generation.generator import _should_bypass_missing_facts

    opts = dict(is_multi_year=True, period_str="2025..2026")
    assert _should_bypass_missing_facts(MissingFacts((), "Cần bổ sung dữ kiện.", category="late_payment"), **opts)
    assert not _should_bypass_missing_facts(MissingFacts((), "tiền chậm nộp"), **opts)


def test_verified_steps_do_not_depend_on_request_wording():
    base = "Doanh thu 10 tỷ, chi phí được trừ 6 tỷ, thuế suất 17%. Tính thuế TNDN phải nộp "
    for suffix in ("từng bước", "và giải thích chi tiết theo trình tự", "kèm phép tính"):
        hint = compute_chat_cit_hint(base + suffix, [])
        assert "680 triệu" in hint.calculation_steps


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
@pytest.mark.parametrize("question,role", [
    ("thuế TNCN của nhân viên có bao gồm trong revenue để tính thuế TNDN không", "revenue"),
    ("PIT có tính vào revenue để tính CIT không?", "revenue"),
    ("khi trừ cost ra để tính lợi nhuận chịu thuế thì có trừ thuế TNCN của nhân viên ra không", "expense"),
    ("Thuế TNCN có tính vào doanh thu và có được trừ vào chi phí khi tính TNDN không?", "both"),
])
def test_live_cross_tax_role(question, role):
    result = ScopeRouter.analyze(question, "2026", require_intent=True)
    assert result.is_cit and result.intent.tax_item == "TNCN"
    assert result.intent.treatment == role
    if role == "both":
        assert set(result.intent.tasks) == {"case", "deductibility"}


def test_loss_requires_explicit_treatment_when_taxable_income_is_given():
    from app.modules.rag.calculation.formula_math import MissingFacts

    ctx = TaxToolContext.from_chunks("Thu nhập tính thuế 1 tỷ, lỗ kết chuyển 200 triệu, thuế suất 17%", [])
    args = CitPayableArgs(taxable_income=1e9, loss_carry_forward=2e8, explicit_rate_pct=17)
    assert isinstance(_execute_cit_payable(args, ctx), MissingFacts)
    for included, expected in [(True, "170 triệu đồng"), (False, "136 triệu đồng")]:
        updated = args.model_copy(update={"loss_already_deducted": included})
        assert _execute_cit_payable(updated, ctx).expected_tax_label == expected


def test_welfare_limit_and_excess_are_separate_requests():
    from app.modules.rag.tools.cap_tools import WelfareCapArgs, _execute_welfare_cap
    from app.modules.rag.calculation.formula_math import MissingFacts

    hits = [SimpleNamespace(payload={"text_content": "Chi phúc lợi không quá hai tháng lương."})]
    ctx = TaxToolContext.from_chunks("Lương bình quân 100 triệu", hits)
    args = WelfareCapArgs(avg_monthly_salary=1e8)
    assert isinstance(_execute_welfare_cap(args, ctx), MissingFacts)
    result = _execute_welfare_cap(args.model_copy(update={"cap_only": True}), ctx)
    assert result.expected_tax_label == "200 triệu đồng"


def test_aliases_match_whole_terms_without_changing_quote_or_numbers():
    from app.modules.rag.guardrails.common import canonical_terms

    assert canonical_terms("Đồng phục 25 triệu") == canonical_terms("Trang phục 25 triệu")
    assert canonical_terms("bên bán hàng") == "người bán hàng"
    assert canonical_terms("nhà cung cấp") != canonical_terms("người mua")


@pytest.mark.skipif(not os.getenv("RUN_CIT_OLLAMA_EVAL"), reason="opt-in local Ollama")
@pytest.mark.parametrize("subject", ["thuế nhân viên phải đóng", "thuế mà người lao động có nghĩa vụ nộp"])
def test_live_tax_followup_skips_intervening_topic(subject):
    from app.modules.rag.query.query_rewriter import QueryRewriter
    from app.schemas.chat_dto import ChatHistoryTurn

    period = dict(period_start="2026-01-01", period_end="2026-12-31")
    history = [
        ChatHistoryTurn(role="user", content="thuế TNCN của nhân viên có bao gồm trong revenue để tính thuế TNDN không"),
        ChatHistoryTurn(role="assistant", content="Doanh thu gồm phụ trội theo Điều 8, Khoản 1.", **period),
        ChatHistoryTurn(role="user", content="phụ trội là gì"),
        ChatHistoryTurn(role="assistant", content="Phụ trội theo Điều 8, Khoản 1.", **period),
    ]
    text = "khi trừ cost ra để tính lợi nhuận chịu thuế thì có trừ " + subject + " ra không"
    rewrite = QueryRewriter.rewrite(text, history, None)
    assert rewrite.effective_tax_period == "2026-01-01..2026-12-31"
    assert "Điều 8" not in rewrite.effective_question
    scope = ScopeRouter.analyze(rewrite.effective_question, rewrite.effective_tax_period, require_intent=True)
    assert scope.is_cit and scope.intent.tax_item == "TNCN" and scope.intent.treatment == "expense"


def _legal_hits(*texts):
    return [SimpleNamespace(payload={"text_content": text}) for text in texts]


def test_shortened_expense_label_cannot_cross_insurance_products():
    from app.modules.rag.tools.cap_tools import StatutoryExpenseCapArgs, _execute_statutory_expense_cap

    question = "Chi bảo hiểm y tế 12 triệu cho 2 người trong 2 tháng."
    law = "Chi bảo hiểm hưu trí tự nguyện tối đa 2 triệu đồng/người/tháng."
    ctx = TaxToolContext.from_chunks(question, _legal_hits(law))
    for label in ("bảo hiểm", "bảo hiểm y tế", "bảo hiểm hưu trí tự nguyện"):
        args = StatutoryExpenseCapArgs(expense_label=label, actual_spending=12e6)
        assert _execute_statutory_expense_cap(args, ctx) is None


@pytest.mark.parametrize("duration,expected", [
    ("2 tháng", "4 triệu đồng"), ("hai tháng", "4 triệu đồng"), ("cả năm", "0 đồng"),
])
def test_duration_is_evidence_not_a_model_default(duration, expected):
    from app.modules.rag.tools.cap_tools import StatutoryExpenseCapArgs, _execute_statutory_expense_cap

    ctx = TaxToolContext.from_chunks(f"Chi đồng phục 12 triệu cho hai nhân viên trong {duration}.",
                                    _legal_hits("Chi trang phục tối đa 2 triệu đồng/người/tháng."))
    args = StatutoryExpenseCapArgs(expense_label="trang phục", actual_spending=12e6)
    assert _execute_statutory_expense_cap(args, ctx).expected_tax_label == expected


@pytest.mark.parametrize("duration,expected", [
    ("6 tháng", "100 triệu đồng"), ("tám tháng", "150 triệu đồng"), ("cả năm", "200 triệu đồng"),
    ("", None), ("6 tháng hoặc 8 tháng", None),
])
def test_welfare_average_uses_actual_payroll_period(duration, expected):
    from app.modules.rag.tools.cap_tools import WelfareCapArgs, _execute_welfare_cap
    from app.modules.rag.calculation.formula_math import MissingFacts

    question = f"Hoạt động {duration}, quỹ lương năm 1,2 tỷ, chi phúc lợi 300 triệu."
    ctx = TaxToolContext.from_chunks(question, _legal_hits("Chi phúc lợi tối đa một tháng lương."))
    result = _execute_welfare_cap(WelfareCapArgs(annual_payroll=1.2e9, welfare_spending=3e8), ctx)
    if expected:
        assert result.expected_tax_label == expected
    else:
        assert isinstance(result, MissingFacts)


@pytest.mark.parametrize("use", [
    "dùng làm xe cứu thương hay chở hàng", "dùng làm xe cứu thương giả định",
    "dùng cho mục đích gì chưa rõ", "dùng làm xe cấp cứu",
])
def test_uncertain_vehicle_use_is_not_a_verdict(use):
    from app.modules.rag.tools.cap_tools import CarDepreciationCapArgs, _execute_car_depreciation_cap
    from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint
    from app.modules.rag.calculation.formula_math import MissingFacts

    hits = _legal_hits("Ô tô từ 7 chỗ ngồi trở xuống có nguyên giá vượt trên 2 tỷ đồng, trừ xe cứu thương.")
    question = f"Ô tô 6 chỗ {use}, nguyên giá 3 tỷ, khấu hao 5 năm."
    args = CarDepreciationCapArgs(original_cost=3e9, seat_count=6, depreciation_years=5)
    assert isinstance(_execute_car_depreciation_cap(args, TaxToolContext.from_chunks(question, hits)), MissingFacts)
    assert compute_cap_excess_hint(question, hits) is None


@pytest.mark.parametrize("extra", ["1 tỷ", "7 tỷ", "1.000.000.000 đồng"])
def test_tool_does_not_silently_drop_an_adjustment(extra):
    from app.modules.rag.tools import dispatch_tax_tools
    from app.core.ollama_tools import ToolCall, ToolCallResponse

    text = f"Doanh thu 10 tỷ, tổng chi phí 7 tỷ trong đó có chi phí không được trừ {extra}, thuế suất 17%."
    args = {"revenue": 10e9, "total_expenses": 7e9, "explicit_rate_pct": 17}
    def dispatch():
        call = ToolCall(name="calc_cit_payable", arguments=args)
        response = ToolCallResponse(tool_calls=[call], latency_ms=1)
        with patch("app.modules.rag.tools.dispatcher.invoke_ollama_tools", return_value=response):
            return dispatch_tax_tools(text, []).hint

    assert dispatch().formula_only
    args["non_deductible_expenses"] = 7e9 if extra == "7 tỷ" else 1e9
    assert dispatch().expected_tax_label == ("1,7 tỷ đồng" if extra == "7 tỷ" else "680 triệu đồng")


def test_coverage_checks_duplicated_operands_without_negative_keywords():
    question = "Doanh thu 10 tỷ, chi phí 7 tỷ, khoản bổ sung 7 tỷ, thuế suất 17%."
    result = _execute_cit_payable(CitPayableArgs(revenue=10e9, total_expenses=7e9, explicit_rate_pct=17),
                                  TaxToolContext.from_chunks(question, []))
    assert result.formula_only


def test_cash_limit_uses_only_one_matching_provision_regardless_of_order():
    from app.modules.rag.guardrails.polarity import contradicts_non_deductible_rule

    unrelated = "Chương trình thưởng từ 2 triệu đồng trở lên cần phê duyệt."
    rule = "Mua hàng từ 8 triệu đồng trở lên cần chứng từ thanh toán không dùng tiền mặt."
    question = "Công ty mua hàng 4 triệu đồng, thanh toán bằng tiền mặt có được trừ không?"
    answer = "Có, khoản chi được trừ khi tính thuế TNDN."
    for sources in ((unrelated, rule), (rule, unrelated)):
        assert contradicts_non_deductible_rule(question, answer, _legal_hits(*sources)) is None
        assert contradicts_non_deductible_rule(question.replace("4 triệu", "9 triệu"), answer, _legal_hits(*sources))
    assert contradicts_non_deductible_rule(question, answer, _legal_hits(rule, rule.replace("8 triệu", "3 triệu"))) is None


@pytest.mark.parametrize("absent", ["không có lãi vay", "không có tiền phạt", "không phát sinh chi phí lãi vay"])
def test_absent_adjustments_do_not_override_structured_intent(absent):
    from app.modules.rag.query.cit_conversation import Turn, replay

    text = f"Doanh thu 10 tỷ, chi phí được trừ 6 tỷ, {absent}, thuế suất 17%. Tính thuế TNDN phải nộp."
    intent = QueryIntent(goal="payable", tasks=["calculation"], tax_item="none",
                         treatment="none", missing="none", employee=False)
    with query_intent(text, intent):
        assert compute_chat_cit_hint(text, []).expected_tax_label == "680 triệu đồng"
    with query_intent(text, intent.model_copy(update={"goal": "complex"})):
        assert compute_chat_cit_hint(text, []).formula_only
    assert replay([text], [Turn(action="new", labels=["revenue", "expenses"])]).expenses == 6e9


def test_payroll_exception_is_clause_bound():
    from app.modules.rag.query.tax_intent import TaxTreatment

    treatment = TaxTreatment("TNCN", True, False, True)
    condition = "hợp đồng lao động quy định tiền lương không bao gồm thuế thu nhập cá nhân"
    for marker in ("trừ trường hợp", "ngoại trừ trường hợp"):
        assert treatment.payroll_exception(f"Thuế TNCN, {marker} {condition}.") == condition
        assert treatment.payroll_exception(f"Thuế TNCN. Thuế GTGT, {marker} {condition}.") is None


def test_custom_rate_field_is_recognized_by_calculation_note():
    from app.modules.drafting.calculation_note import build_calculation_note

    law = "Thuế suất 23% áp dụng đối với doanh nghiệp có doanh thu không quá 6 tỷ."
    data = {"applicable_tax_rate_percent": 23, "calculated_taxable_income": 100, "calculated_tax_amount": 23}
    def note(key):
        schema = [{"id": key, "semanticRole": "tax_rate", "fillMode": "user_input"}]
        return build_calculation_note({key: 23}, schema, data, None, 5e9, law)

    assert note("custom") == note("tax_rate")
    assert "xác định theo tổng doanh thu" not in note("custom")


def test_history_limits_follow_settings(monkeypatch):
    from app.config import settings
    from app.modules.rag.query.chat_privacy import relevant_history
    from app.schemas.chat_dto import ChatHistoryTurn

    monkeypatch.setattr(settings, "CIT_HISTORY_MAX_TURNS", 1)
    monkeypatch.setattr(settings, "CHAT_HISTORY_TURN_CHARS", 3)
    history = [ChatHistoryTurn(role="user", content=text) for text in ("one", "two", "three")]
    assert [turn.content for turn in relevant_history("", history)] == ["thr"]
    assert [turn.content for turn in relevant_history("", history, limit=2)] == ["two", "thr"]


def test_revenue_still_selects_the_rate_when_taxable_income_is_given():
    question = "Doanh thu 2 tỷ, thu nhập tính thuế 300 triệu, tính thuế TNDN phải nộp."
    ctx = TaxToolContext.from_chunks(question, _legal_hits(*schedule()))
    result = _execute_cit_payable(CitPayableArgs(revenue=2e9, taxable_income=300e6), ctx)
    assert result.expected_tax_label == "36 triệu đồng"

def test_distinct_tax_facets_take_precedence_over_a_generic_lookup():
    from app.modules.rag.query.router import _resolve_facets
    from app.schemas.ai_results import ScopeAnalysis, TaxFacets

    question = "TNCN trong doanh thu và chi phí TNDN?"
    intent = QueryIntent(goal="rule", tasks=["lookup"], missing="none", tax_item="TNCN",
                         treatment="both", employee=True)
    analysis = ScopeAnalysis(domain="corporate_tax", is_cit=True, needs_clarification=False,
                             period_start=None, period_end=None, intent=intent,
                             facets=TaxFacets(revenue=True, expense=True, payroll=False, employee=True))
    resolved = _resolve_facets(analysis, question)
    assert resolved.intent.tasks == ("case", "deductibility")
