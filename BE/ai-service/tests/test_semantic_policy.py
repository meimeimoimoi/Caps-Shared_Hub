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
