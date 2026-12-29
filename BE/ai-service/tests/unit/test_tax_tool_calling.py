"""Unit and integration tests for native Ollama tool-calling and structured extraction."""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest

from app.config import settings
from app.core.cit_math import money_representations
from app.core.debug_trace import request_trace
from app.core.legal_params import parse_per_unit_expense_caps
from app.core.ollama_tools import (
    ToolCall,
    ToolCallResponse,
    invoke_ollama_structured,
    invoke_ollama_tools,
    pydantic_to_ollama_tool,
)
from app.modules.rag.calculation import fact_extractor
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.fact_extractor import (
    CharterInterestFacts,
    FormulaExtraction,
    LossCarryFacts,
)
from app.modules.rag.calculation.formula_math import VERIFIED_HEADER, MissingFacts
from app.modules.rag.generation import generator as generator_module
from app.modules.rag.generation.generator import GroundedGenerator
from app.modules.rag.guardrails import missing_verified_tax_note
from app.modules.rag.tools import (
    TaxToolContext,
    ToolRegistry,
    build_default_registry,
    dispatch_tax_tools,
)
from app.modules.rag.tools.dispatcher import _merge_hints
from app.schemas.statuses import AnswerStatus

WELFARE_LAW_TEXT = (
    "Khoản chi có tính chất phúc lợi chi trực tiếp cho người lao động "
    "không quá 01 tháng lương bình quân thực tế thực hiện trong năm tính thuế của doanh nghiệp."
)
CAR_CAP_LAW_TEXT = (
    "Phần trích khấu hao tương ứng với phần nguyên giá vượt trên 1,6 tỷ đồng/xe "
    "đối với ô tô chở người từ 9 chỗ ngồi trở xuống (trừ ô tô dùng cho kinh doanh vận tải "
    "hành khách, kinh doanh du lịch, khách sạn; ô tô dùng để làm mẫu và lái thử) "
    "không được tính vào chi phí được trừ."
)
UNIFORM_CAP_LAW_TEXT = (
    "Phần chi trang phục bằng tiền cho người lao động vượt quá 05 triệu đồng/người/năm "
    "không được tính vào chi phí được trừ khi xác định thu nhập chịu thuế."
)
CIT_RATE_LAW_TEXT = (
    "Thuế suất thuế thu nhập doanh nghiệp là 20%. "
    "Áp dụng thuế suất 15% đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng. "
    "Áp dụng thuế suất 17% đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng đến không quá 50 tỷ đồng."
)
FILING_LAW_TEXT = (
    "Thời hạn nộp hồ sơ quyết toán thuế TNDN năm chậm nhất là ngày cuối cùng của tháng thứ 3 "
    "kể từ ngày kết thúc năm dương lịch hoặc năm tài chính."
)
LOSS_CARRY_LAW_TEXT = (
    "Doanh nghiệp có lỗ được chuyển lỗ tính vào thu nhập tính thuế của những năm sau. "
    "Thời gian chuyển lỗ tính liên tục không quá 05 năm, kể từ năm tiếp sau năm phát sinh lỗ."
)
LATE_PAYMENT_LAW_TEXT = (
    "Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp. "
    "Thời gian tính tiền chậm nộp được tính liên tục kể từ ngày tiếp theo ngày hết hạn nộp thuế "
    "đến ngày liền kề trước ngày nộp số tiền thuế."
)
CHARTER_INTEREST_LAW_TEXT = (
    "Phần chi phí trả lãi tiền vay vốn tương ứng với phần vốn điều lệ đã đăng ký còn thiếu "
    "theo tiến độ góp vốn ghi trong điều lệ của doanh nghiệp không được trừ."
)
REDUCTION_LAW_TEXT = (
    "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp của kỳ tính thuế năm 2021 đối với "
    "doanh nghiệp có doanh thu năm 2021 không quá 200 tỷ đồng."
)


def _make_hit(
    text_content: str,
    *,
    point_id: str = "chunk-1",
    doc_number: str = "67/2025/QH15",
    article: str = "Điều 9",
    effective_from: str | None = "2025-10-01",
    effective_to: str | None = None,
    score: float = 0.9,
) -> SimpleNamespace:
    return SimpleNamespace(
        id=point_id,
        score=score,
        payload={
            "legal_source_id": f"src-{point_id}",
            "document_number": doc_number,
            "document_title": "Văn bản pháp luật thuế TNDN",
            "article": article,
            "clause": "Khoản 1",
            "point": None,
            "effective_from": effective_from,
            "effective_to": effective_to,
            "text_content": text_content,
            "rerank_score": score,
        },
    )


def _mock_http_response(payload: dict) -> MagicMock:
    response = MagicMock()
    response.raise_for_status.return_value = None
    response.json.return_value = payload
    return response


def _collect_schema_keys(node: object) -> set[str]:
    keys: set[str] = set()
    if isinstance(node, dict):
        for k, v in node.items():
            keys.add(k)
            keys |= _collect_schema_keys(v)
    elif isinstance(node, list):
        for item in node:
            keys |= _collect_schema_keys(item)
    return keys


# ---------------------------------------------------------------------------
# 1. $defs schema inlining
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tool_name", "model_cls", "nested_field", "expected_subkeys"),
    [
        (
            "calc_loss_carry_forward",
            LossCarryFacts,
            "incomes",
            {"year", "amount"},
        ),
        (
            "calc_charter_shortfall_interest",
            CharterInterestFacts,
            "loans",
            {"principal", "interest", "annual_rate_pct", "months"},
        ),
    ],
)
def test_pydantic_to_ollama_tool_inlines_defs_without_refs(
    tool_name: str,
    model_cls: type[LossCarryFacts] | type[CharterInterestFacts],
    nested_field: str,
    expected_subkeys: set[str],
):
    tool_def = pydantic_to_ollama_tool(tool_name, "Test description", model_cls)
    assert tool_def["type"] == "function"
    fn = tool_def["function"]
    assert fn["name"] == tool_name
    assert fn["description"] == "Test description"

    params = fn["parameters"]
    all_keys = _collect_schema_keys(params)
    assert "$defs" not in all_keys
    assert "definitions" not in all_keys
    assert "$ref" not in all_keys

    item_props = params["properties"][nested_field]["items"]["properties"]
    assert expected_subkeys <= set(item_props)


def test_pydantic_to_ollama_tool_keeps_deeply_nested_money_properties():
    tool_def = pydantic_to_ollama_tool("calc_loss_carry_forward", "Loss carry", LossCarryFacts)
    params = tool_def["function"]["parameters"]

    # LossCarryFacts.incomes -> list[YearAmount] -> amount: MoneyValue(value, unit)
    amount_schema = params["properties"]["incomes"]["items"]["properties"]["amount"]
    assert {"value", "unit"} <= set(amount_schema["properties"])


# ---------------------------------------------------------------------------
# 2. Ollama native & fallback JSON parsing + structured output
# ---------------------------------------------------------------------------


def test_invoke_ollama_tools_native_payload_and_qwen3_think_false(monkeypatch):
    monkeypatch.setattr(settings, "LLM_MODEL", "qwen3:8b")
    captured: dict = {}

    def fake_post(url: str, *, json: dict, timeout: float):
        captured["url"] = url
        captured["payload"] = json
        captured["timeout"] = timeout
        return _mock_http_response(
            {
                "message": {
                    "content": "",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "calc_welfare_cap",
                                "arguments": {"annual_payroll": 12_000_000_000},
                            }
                        },
                        {
                            "function": {
                                "name": "calc_cit_payable",
                                "arguments": '{"revenue": 10000000000}',
                            }
                        },
                    ],
                }
            }
        )

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", fake_post)
    result = invoke_ollama_tools(
        [{"role": "user", "content": "test"}],
        [{"type": "function", "function": {"name": "calc_welfare_cap"}}],
        timeout_seconds=7.5,
    )

    assert captured["url"].endswith("/api/chat")
    assert captured["timeout"] == 7.5
    assert captured["payload"]["think"] is False
    assert captured["payload"]["stream"] is False
    assert captured["payload"]["options"]["temperature"] == 0.0
    assert [c.name for c in result.tool_calls] == ["calc_welfare_cap", "calc_cit_payable"]
    assert result.tool_calls[0].arguments == {"annual_payroll": 12_000_000_000}
    assert result.tool_calls[1].arguments == {"revenue": 10_000_000_000}


@pytest.mark.parametrize(
    ("raw_content", "expected_calls"),
    [
        (
            '<think>Internal reasoning here</think>\n'
            '<tool_call>{"name": "calc_welfare_cap", "arguments": {"annual_payroll": 12000000000, "welfare_spending": 1500000000}}</tool_call>',
            [("calc_welfare_cap", {"annual_payroll": 12_000_000_000, "welfare_spending": 1_500_000_000})],
        ),
        (
            '<think>Thinking...</think>\n'
            '```json\n{"name": "calc_cit_payable", "arguments": {"revenue": 10000000000, "explicit_rate_pct": 17}}\n```',
            [("calc_cit_payable", {"revenue": 10_000_000_000, "explicit_rate_pct": 17})],
        ),
        (
            '{"name": "calc_car_depreciation_cap", "arguments": {"original_cost": 3000000000, "depreciation_years": 10, "seat_count": 7}}',
            [("calc_car_depreciation_cap", {"original_cost": 3_000_000_000, "depreciation_years": 10, "seat_count": 7})],
        ),
        (
            '{"tool_calls": [{"function": {"name": "calc_welfare_cap", "arguments": "{\\"avg_monthly_salary\\": 500000000}"}}]}',
            [("calc_welfare_cap", {"avg_monthly_salary": 500_000_000})],
        ),
        (
            "Không cần gọi công cụ nào vì đây là câu hỏi lý thuyết chung.",
            [],
        ),
    ],
)
def test_invoke_ollama_tools_fallback_content_parsing(
    monkeypatch,
    raw_content: str,
    expected_calls: list[tuple[str, dict]],
):
    monkeypatch.setattr(settings, "LLM_MODEL", "qwen3:8b")
    monkeypatch.setattr(
        "app.core.ollama_tools.httpx.post",
        lambda url, *, json, timeout: _mock_http_response(
            {"message": {"content": raw_content, "tool_calls": []}}
        ),
    )

    resp = invoke_ollama_tools([{"role": "user", "content": "test"}], [])
    assert [(c.name, c.arguments) for c in resp.tool_calls] == expected_calls


def test_invoke_ollama_structured_sends_schema_and_think_false(monkeypatch):
    monkeypatch.setattr(settings, "LLM_MODEL", "qwen3:8b")
    captured: dict = {}

    structured_json = json.dumps(
        {
            "formula": "loss_carry",
            "asks_concrete_calculation": True,
            "loss_carry": {
                "loss_year": 2024,
                "loss_amount": {"value": 1.5, "unit": "tỷ"},
                "incomes": [{"year": 2025, "amount": {"value": 2, "unit": "tỷ"}}],
                "asks_amount": True,
            },
        }
    )

    def fake_post(url: str, *, json: dict, timeout: float):
        captured["payload"] = json
        return _mock_http_response(
            {
                "message": {
                    "content": f"<think>hidden</think>\n```json\n{structured_json}\n```"
                }
            }
        )

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", fake_post)
    parsed = invoke_ollama_structured(
        [{"role": "user", "content": "Lỗ 1,5 tỷ năm 2024"}],
        FormulaExtraction,
    )

    assert captured["payload"]["think"] is False
    assert captured["payload"]["format"] == FormulaExtraction.model_json_schema()
    assert parsed.formula == "loss_carry"
    assert parsed.asks_concrete_calculation is True
    assert parsed.loss_carry is not None
    assert parsed.loss_carry.loss_year == 2024
    assert parsed.loss_carry.loss_amount is not None
    assert parsed.loss_carry.loss_amount.value == 1.5


# ---------------------------------------------------------------------------
# 3. Dynamic tool filtering against retrieved_chunks
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("law_text", "question", "expected_present", "expected_absent"),
    [
        (
            WELFARE_LAW_TEXT,
            "Quỹ lương 12 tỷ, chi phúc lợi 1,5 tỷ",
            {"calc_welfare_cap"},
            {"calc_car_depreciation_cap", "calc_statutory_expense_cap", "calc_cit_payable"},
        ),
        (
            CAR_CAP_LAW_TEXT,
            "Mua xe 7 chỗ giá 3 tỷ khấu hao 10 năm",
            {"calc_car_depreciation_cap"},
            {"calc_welfare_cap", "calc_statutory_expense_cap", "calc_cit_payable"},
        ),
        (
            UNIFORM_CAP_LAW_TEXT,
            "10 nhân viên chi trang phục 80 triệu",
            {"calc_statutory_expense_cap"},
            {"calc_welfare_cap", "calc_car_depreciation_cap", "calc_cit_payable"},
        ),
        (
            CIT_RATE_LAW_TEXT,
            "Doanh thu 10 tỷ chi phí 7 tỷ",
            {"calc_cit_payable"},
            {"calc_welfare_cap", "calc_car_depreciation_cap", "calc_filing_deadline"},
        ),
        (
            FILING_LAW_TEXT,
            "Năm tài chính kết thúc 31/12/2025 thì hạn nộp là ngày nào?",
            {"calc_filing_deadline"},
            {"calc_loss_carry_forward", "calc_late_payment_interest"},
        ),
        (
            LOSS_CARRY_LAW_TEXT,
            "Lỗ năm 2024 là 2 tỷ được chuyển lỗ đến năm nào?",
            {"calc_loss_carry_forward"},
            {"calc_filing_deadline", "calc_late_payment_interest"},
        ),
        (
            LATE_PAYMENT_LAW_TEXT,
            "Nợ thuế 100 triệu chậm nộp 10 ngày",
            {"calc_late_payment_interest"},
            {"calc_filing_deadline", "calc_loss_carry_forward"},
        ),
        (
            CHARTER_INTEREST_LAW_TEXT,
            "Góp thiếu vốn điều lệ 2 tỷ và vay 4 tỷ lãi 10%/năm",
            {"calc_charter_shortfall_interest"},
            {"calc_revenue_tax_reduction", "calc_cit_payable"},
        ),
        (
            REDUCTION_LAW_TEXT,
            "Doanh thu năm 2021 là 50 tỷ được giảm thuế không?",
            {"calc_revenue_tax_reduction"},
            {"calc_charter_shortfall_interest", "calc_loss_carry_forward"},
        ),
    ],
)
def test_dynamic_tool_filtering_gates_by_retrieved_chunks(
    law_text: str,
    question: str,
    expected_present: set[str],
    expected_absent: set[str],
):
    registry = build_default_registry()
    ctx = TaxToolContext.from_chunks(question, [_make_hit(law_text)])
    available = {spec.name for spec in registry.filter_available(ctx)}
    assert expected_present <= available
    assert not (expected_absent & available)


def test_dispatch_skips_ollama_when_no_tools_are_available(monkeypatch):
    def fail_if_called(*args, **kwargs):
        raise AssertionError("invoke_ollama_tools must not be called when available_tools is empty")

    monkeypatch.setattr("app.modules.rag.tools.dispatcher.invoke_ollama_tools", fail_if_called)
    result = dispatch_tax_tools(
        "Công ty có 10 nhân viên, chi phí năm 2025 là 500 triệu",
        [_make_hit("Doanh nghiệp phải có hóa đơn chứng từ hợp pháp theo quy định.")],
    )
    assert result.available_tools == []
    assert result.called_tools == []
    assert result.hint is None


# ---------------------------------------------------------------------------
# 4. Natural paraphrases (welfare, 7-seat vs 16-seat car, uniform cap, CIT)
# ---------------------------------------------------------------------------


def test_welfare_cap_annual_payroll_and_vacation_spending(monkeypatch):
    question = (
        "Quỹ tiền lương thực hiện cả năm là 12 tỷ đồng, công ty chi đi nghỉ mát và phúc lợi "
        "trực tiếp cho nhân viên hết 1,5 tỷ đồng thì phần chi vượt mức không được trừ là bao nhiêu?"
    )
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_welfare_cap",
                    arguments={"annual_payroll": 12_000_000_000, "welfare_spending": 1_500_000_000},
                )
            ],
            latency_ms=14.0,
        ),
    )

    result = dispatch_tax_tools(question, [_make_hit(WELFARE_LAW_TEXT)])
    assert result.called_tools == ["calc_welfare_cap"]
    assert result.hint is not None
    assert "1 tỷ đồng" in result.hint.prompt_block
    assert "500 triệu đồng" in result.hint.prompt_block
    assert "12" in result.hint.authorized_numbers
    assert money_representations(500_000_000) <= result.hint.expected_tax_numbers
    assert result.hint.expected_tax_label == "500 triệu đồng"
    assert missing_verified_tax_note("Phần chi phúc lợi vượt mức là 500 triệu đồng [1].", result.hint) is None


def test_car_depreciation_7_seat_vs_16_seat_paraphrases(monkeypatch):
    # 7-seat passenger car -> 1.4B excess cost / 10 years = 140M/year non-deductible.
    q_7 = "Công ty mua ô tô 7 chỗ ngồi phục vụ giám đốc, nguyên giá 3 tỷ đồng, trích khấu hao 10 năm."
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_car_depreciation_cap",
                    arguments={"original_cost": 3_000_000_000, "depreciation_years": 10, "seat_count": 7},
                )
            ],
            latency_ms=12.0,
        ),
    )
    res_7 = dispatch_tax_tools(q_7, [_make_hit(CAR_CAP_LAW_TEXT)])
    assert res_7.hint is not None
    assert money_representations(140_000_000) <= res_7.hint.expected_tax_numbers
    assert res_7.hint.expected_tax_label == "140 triệu đồng"
    assert missing_verified_tax_note("Phần khấu hao không được trừ mỗi năm là 140 triệu đồng [1].", res_7.hint) is None

    # 16-seat passenger car -> exempt from the 1.6B cap (0 dong excess, passes missing_verified_tax_note).
    q_16 = "Công ty mua ô tô 16 chỗ ngồi đưa đón công nhân, nguyên giá 3 tỷ đồng, trích khấu hao 10 năm."
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_car_depreciation_cap",
                    arguments={"original_cost": 3_000_000_000, "depreciation_years": 10, "seat_count": 16},
                )
            ],
            latency_ms=11.0,
        ),
    )
    res_16 = dispatch_tax_tools(q_16, [_make_hit(CAR_CAP_LAW_TEXT)])
    assert res_16.hint is not None
    assert res_16.hint.expected_tax_label == "0 đồng"
    assert res_16.hint.expected_tax_numbers == set()
    assert "300 triệu đồng" in res_16.hint.prompt_block
    assert (
        missing_verified_tax_note(
            "Xe 16 chỗ không bị khống chế nguyên giá 1,6 tỷ nên được trừ toàn bộ 300 triệu đồng/năm [1].",
            res_16.hint,
        )
        is None
    )


def test_per_capita_uniform_cap_and_rejects_ungrounded_cap(monkeypatch):
    question = "Công ty có 10 nhân viên, chi đồng phục bằng tiền 80 triệu đồng trong năm thì phần vượt mức là bao nhiêu?"
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_statutory_expense_cap",
                    arguments={
                        "expense_label": "chi đồng phục bằng tiền",
                        "actual_spending": 80_000_000,
                        "unit_count": 10,
                        "statutory_cap_per_unit": 5_000_000,
                    },
                )
            ],
            latency_ms=10.0,
        ),
    )

    result = dispatch_tax_tools(question, [_make_hit(UNIFORM_CAP_LAW_TEXT)])
    assert result.hint is not None
    assert money_representations(30_000_000) <= result.hint.expected_tax_numbers
    assert result.hint.expected_tax_label == "30 triệu đồng"

    # An ungrounded statutory cap (8M/person not in law or question) must be rejected by both guard and tool.
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_statutory_expense_cap",
                    arguments={
                        "expense_label": "chi đồng phục bằng tiền",
                        "actual_spending": 80_000_000,
                        "unit_count": 10,
                        "statutory_cap_per_unit": 8_000_000,
                    },
                )
            ],
            latency_ms=10.0,
        ),
    )
    ungrounded = dispatch_tax_tools(question, [_make_hit(UNIFORM_CAP_LAW_TEXT)])
    assert ungrounded.rejected_hallucinated_tools == ["calc_statutory_expense_cap"]
    assert ungrounded.called_tools == []
    assert ungrounded.hint is None

    # Direct registry execution also enforces the law-grounding invariant.
    registry = build_default_registry()
    ctx = TaxToolContext.from_chunks(question, [_make_hit(UNIFORM_CAP_LAW_TEXT)])
    direct_res = registry.execute_tool_call(
        ToolCall(
            name="calc_statutory_expense_cap",
            arguments={
                "expense_label": "chi đồng phục bằng tiền",
                "actual_spending": 80_000_000,
                "unit_count": 10,
                "statutory_cap_per_unit": 8_000_000,
            },
        ),
        ctx,
    )
    assert direct_res is None


def _expense_result(question, law, label, **args):
    ctx = TaxToolContext.from_chunks(question, [_make_hit(law)])
    call = ToolCall(name="calc_statutory_expense_cap", arguments={
        "expense_label": label, "actual_spending": 12_000_000, **args,
    })
    return build_default_registry().execute_tool_call(call, ctx)


@pytest.mark.parametrize("label", ["trang phục", "điện thoại", "khoản chi"])
def test_single_cap_requires_matching_user_and_source_even_at_same_amount(label):
    question = "Chi điện thoại 12 triệu cho 2 nhân viên."
    law = "Chi trang phục tối đa 2 triệu đồng/người/năm."
    assert _expense_result(question, law, label, statutory_cap_per_unit=2e6) is None


def test_equal_caps_keep_distinct_subjects_and_model_cannot_resolve_conflict():
    question = "Chi điện thoại 12 triệu cho 2 nhân viên."
    law = "Chi đi lại tối đa 2 triệu đồng/người/năm. Chi điện thoại tối đa 2 triệu đồng/người/năm."
    assert _expense_result(question, law, "điện thoại").expected_tax_label == "8 triệu đồng"
    law += " Chi điện thoại tối đa 3 triệu đồng/người/năm."
    assert _expense_result(question, law, "điện thoại", statutory_cap_per_unit=2e6) is None


@pytest.mark.parametrize("details, supplied, missing", [
    ("", {}, ("số người", "số tháng")),
    ("", {"unit_count": 1, "months": 1}, ("số người", "số tháng")),
    ("cho 1 nhân viên", {"months": 1}, ("số tháng",)),
    ("trong 1 tháng", {"unit_count": 1}, ("số người",)),
    ("cho 0 người trong 2 tháng", {}, ("số người",)),
])
def test_monthly_expense_asks_only_for_unverified_dimensions(details, supplied, missing):
    result = _expense_result(f"Chi đồng phục 12 triệu {details}.",
                             "Chi trang phục tối đa 2 triệu đồng/người/tháng.",
                             "trang phục", **supplied)
    assert isinstance(result, MissingFacts)
    assert tuple(" ".join(fact.split()[:2]) for fact in result.facts) == missing


@pytest.mark.parametrize("details, expected", [
    ("cho 1 nhân viên trong 1 tháng", "10 triệu đồng"),
    ("cho 2 người trong 3 tháng", "0 đồng"),
])
def test_expense_uses_explicit_counts_even_when_model_omits_them(details, expected):
    result = _expense_result(f"Chi đồng phục 12 triệu {details}.",
                             "Chi trang phục tối đa 2 triệu đồng/người/tháng.", "trang phục")
    assert result.expected_tax_label == expected


def test_dispatcher_rejects_invented_unit_defaults(monkeypatch):
    call = ToolCall(name="calc_statutory_expense_cap", arguments={
        "expense_label": "trang phục", "actual_spending": 12e6, "unit_count": 1, "months": 1,
    })
    monkeypatch.setattr("app.modules.rag.tools.dispatcher.invoke_ollama_tools",
                        lambda *a, **k: ToolCallResponse(tool_calls=[call], latency_ms=1))
    result = dispatch_tax_tools("Chi trang phục 12 triệu cho nhân viên.",
                                [_make_hit("Chi trang phục tối đa 2 triệu đồng/người/tháng.")])
    assert result.hint is None
    assert result.rejected_hallucinated_tools == [call.name]
    assert isinstance(result.missing_facts, MissingFacts)
    assert len(result.missing_facts.facts) == 2

    explicit = dispatch_tax_tools("Chi trang phục 12 triệu cho một nhân viên trong một tháng.",
                                  [_make_hit("Chi trang phục tối đa 2 triệu đồng/người/tháng.")])
    assert explicit.hint.expected_tax_label == "10 triệu đồng"
    assert explicit.missing_facts is None


@pytest.mark.parametrize("use, exception, expected", [
    ("du lịch", "xe cứu thương", None),
    ("không dùng làm xe cứu thương", "xe cứu thương", None),
    ("phục vụ giám đốc, so với xe cứu thương", "xe cứu thương", None),
    ("dùng làm xe cứu thương", "xe cứu thương", "0 đồng"),
    ("dùng làm xe cứu thương", "xe chở hàng", "200 triệu đồng"),
    ("dùng cho kinh doanh du lịch", "ô tô dùng cho kinh doanh du lịch", "0 đồng"),
    ("phục vụ giám đốc", "ô tô dùng cho kinh doanh du lịch", "200 triệu đồng"),
])
def test_car_exception_depends_on_use_and_same_clause_not_model_flag(use, exception, expected):
    from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint

    text = f"Ô tô từ 7 chỗ ngồi trở xuống có nguyên giá vượt trên 2 tỷ đồng, trừ {exception}."
    question = f"Ô tô 6 chỗ {use}, nguyên giá 3 tỷ, khấu hao 5 năm."
    ctx = TaxToolContext.from_chunks(question, [_make_hit(text)])
    registry = build_default_registry()
    offline = compute_cap_excess_hint(question, ctx.retrieved_chunks)
    assert getattr(offline, "expected_tax_label", None) == expected
    for flag in (True, False):
        result = registry.execute_tool_call(ToolCall(name="calc_car_depreciation_cap", arguments={
            "original_cost": 3e9, "seat_count": 6, "depreciation_years": 5, "is_exempt_business": flag,
        }), ctx)
        if expected is None:
            assert isinstance(result, MissingFacts)
        else:
            assert result == offline


def test_cit_payable_with_non_invoiced_expenses_and_unmodeled_adjustments(monkeypatch):
    question = (
        "Doanh nghiệp có doanh thu 10 tỷ đồng, tổng chi phí 7 tỷ đồng trong đó có 1 tỷ đồng "
        "chi phí không có hóa đơn hợp pháp, áp dụng thuế suất 17% thì thuế TNDN phải nộp là bao nhiêu?"
    )
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_cit_payable",
                    arguments={
                        "revenue": 10_000_000_000,
                        "total_expenses": 7_000_000_000,
                        "non_deductible_expenses": 1_000_000_000,
                        "explicit_rate_pct": 17,
                    },
                )
            ],
            latency_ms=15.0,
        ),
    )

    result = dispatch_tax_tools(question, [_make_hit(CIT_RATE_LAW_TEXT)])
    assert result.hint is not None
    assert result.hint.formula_only is False
    assert "4 tỷ đồng" in result.hint.prompt_block
    assert money_representations(680_000_000) <= result.hint.expected_tax_numbers
    assert result.hint.expected_tax_label == "680 triệu đồng"

    # Complex unmodeled adjustments must yield formula_only=True instead of guessing a final amount.
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_cit_payable",
                    arguments={
                        "revenue": 10_000_000_000,
                        "total_expenses": 7_000_000_000,
                        "has_unmodeled_adjustments": True,
                    },
                )
            ],
            latency_ms=11.0,
        ),
    )
    complex_res = dispatch_tax_tools(
        "Doanh thu 10 tỷ, chi phí 7 tỷ, có chênh lệch tỷ giá và khống chế lãi vay EBITDA.",
        [_make_hit(CIT_RATE_LAW_TEXT)],
    )
    assert complex_res.hint is not None
    assert complex_res.hint.formula_only is True
    assert complex_res.hint.expected_tax_numbers == set()


# ---------------------------------------------------------------------------
# 5. Fast numeric gate & anti-hallucination numeric guard
# ---------------------------------------------------------------------------


def test_fast_numeric_gate_makes_zero_ollama_calls(monkeypatch):
    def fail_if_called(*args, **kwargs):
        raise AssertionError("No Ollama call allowed when query contains no digits")

    monkeypatch.setattr("app.modules.rag.tools.dispatcher.invoke_ollama_tools", fail_if_called)
    result = dispatch_tax_tools(
        "Chi phí phúc lợi cho nhân viên có được tính vào chi phí được trừ không?",
        [_make_hit(WELFARE_LAW_TEXT), _make_hit(CIT_RATE_LAW_TEXT)],
    )
    assert result.available_tools == []
    assert result.called_tools == []
    assert result.hint is None


@pytest.mark.parametrize(
    ("question", "tool_name", "arguments", "law_text", "should_accept"),
    [
        # Hallucinated 15B absent from query mentioning 10B -> rejected.
        (
            "Doanh thu 10 tỷ, chi phí được trừ 6 tỷ, thuế suất 20%.",
            "calc_cit_payable",
            {"revenue": 15_000_000_000, "deductible_expenses": 6_000_000_000},
            CIT_RATE_LAW_TEXT,
            False,
        ),
        # Document number "320" in 320/2025/NĐ-CP is stripped and cannot authorize 320M.
        (
            "Theo Nghị định 320/2025/NĐ-CP, doanh thu 10 tỷ, chi phí được trừ 6 tỷ.",
            "calc_cit_payable",
            {"revenue": 10_000_000_000, "deductible_expenses": 320_000_000},
            CIT_RATE_LAW_TEXT,
            False,
        ),
        # MoneyValue unit conversion: "1,5 tỷ" in query matches {"value": 1500, "unit": "triệu"}.
        (
            "Năm 2024 lỗ 1,5 tỷ đồng, năm 2025 lãi 2 tỷ đồng thì số lỗ được chuyển là bao nhiêu?",
            "calc_loss_carry_forward",
            {
                "loss_year": 2024,
                "loss_amount": {"value": 1500, "unit": "triệu"},
                "incomes": [{"year": 2025, "amount": {"value": 2, "unit": "tỷ"}}],
                "asks_amount": True,
            },
            LOSS_CARRY_LAW_TEXT,
            True,
        ),
        # months=12 allowed when annual marker ("trong năm") exists in question.
        (
            "Công ty có 10 nhân viên, chi trang phục 80 triệu đồng trong năm.",
            "calc_statutory_expense_cap",
            {"expense_label": "trang phục", "actual_spending": 80_000_000, "unit_count": 10, "months": 12},
            UNIFORM_CAP_LAW_TEXT,
            True,
        ),
        # months=12 rejected when neither 12 nor any annual marker is in question.
        (
            "Công ty có 10 nhân viên, chi trang phục 80 triệu đồng.",
            "calc_statutory_expense_cap",
            {"expense_label": "trang phục", "actual_spending": 80_000_000, "unit_count": 10, "months": 12},
            UNIFORM_CAP_LAW_TEXT,
            False,
        ),
    ],
)
def test_anti_hallucination_numeric_guard(
    monkeypatch,
    question: str,
    tool_name: str,
    arguments: dict,
    law_text: str,
    should_accept: bool,
):
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[ToolCall(name=tool_name, arguments=arguments)],
            latency_ms=8.0,
        ),
    )
    result = dispatch_tax_tools(question, [_make_hit(law_text)])
    if should_accept:
        assert result.rejected_hallucinated_tools == []
        assert result.called_tools == [tool_name]
        assert result.hint is not None
    else:
        assert result.rejected_hallucinated_tools == [tool_name]
        assert result.called_tools == []
        assert result.hint is None


# ---------------------------------------------------------------------------
# 6. Multi-tool merging
# ---------------------------------------------------------------------------


def test_multi_tool_merging_combines_hints_and_prioritizes_cit_target(monkeypatch):
    question = (
        "Công ty có lương bình quân tháng 500 triệu, chi phúc lợi 800 triệu; "
        "doanh thu 10 tỷ, chi phí được trừ 6 tỷ, thuế suất 20%."
    )
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_welfare_cap",
                    arguments={"avg_monthly_salary": 500_000_000, "welfare_spending": 800_000_000},
                ),
                ToolCall(
                    name="calc_cit_payable",
                    arguments={
                        "revenue": 10_000_000_000,
                        "deductible_expenses": 6_000_000_000,
                        "explicit_rate_pct": 20,
                    },
                ),
            ],
            latency_ms=19.0,
        ),
    )

    result = dispatch_tax_tools(
        question,
        [_make_hit(WELFARE_LAW_TEXT, point_id="c1"), _make_hit(CIT_RATE_LAW_TEXT, point_id="c2")],
    )
    assert result.called_tools == ["calc_welfare_cap", "calc_cit_payable"]
    assert result.hint is not None
    assert result.hint.prompt_block.count(VERIFIED_HEADER) == 1
    assert "300 triệu đồng" in result.hint.prompt_block
    assert "800 triệu đồng" in result.hint.prompt_block
    assert money_representations(300_000_000) <= result.hint.authorized_numbers
    assert money_representations(800_000_000) <= result.hint.authorized_numbers
    assert result.hint.expected_tax_label == "800 triệu đồng"
    assert money_representations(800_000_000) <= result.hint.expected_tax_numbers
    assert result.hint.expected_result_name == "số thuế TNDN phải nộp"


def test_merge_hints_excludes_formula_only_prompt_when_numeric_hint_exists():
    formula_hint = CitCalcHint(
        prompt_block="HƯỚNG DẪN TÍNH THUẾ: KHÔNG tự tính nhẩm ra số tiền cuối cùng.",
        authorized_numbers={"999"},
        formula_only=True,
    )
    numeric_hint = CitCalcHint(
        prompt_block=f"{VERIFIED_HEADER}\n- Phần chi vượt mức = 300 triệu đồng",
        authorized_numbers={"300"},
        expected_tax_numbers={"300"},
        expected_tax_label="300 triệu đồng",
        expected_result_name="phần chi vượt mức",
        formula_only=False,
    )

    merged = _merge_hints([("calc_cit_payable", formula_hint), ("calc_welfare_cap", numeric_hint)])
    assert merged is not None
    assert merged.formula_only is False
    assert "KHÔNG tự tính nhẩm" not in merged.prompt_block
    assert "300 triệu đồng" in merged.prompt_block
    assert {"999", "300"} <= merged.authorized_numbers


# ---------------------------------------------------------------------------
# 7. Missing facts & 2021-2026 tax debt regression (PR #267)
# ---------------------------------------------------------------------------


def test_dispatcher_returns_missing_facts_when_required_input_is_absent(monkeypatch):
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[ToolCall(name="calc_welfare_cap", arguments={"welfare_spending": 500_000_000})],
            latency_ms=9.0,
        ),
    )

    result = dispatch_tax_tools(
        "Công ty chi phúc lợi 500 triệu đồng thì có được trừ hết không?",
        [_make_hit(WELFARE_LAW_TEXT)],
    )
    assert result.missing_facts is not None
    assert result.hint is None
    assert "lương" in result.missing_facts.message.lower()


def test_generator_tool_calling_missing_facts_and_2021_2026_regression(monkeypatch):
    monkeypatch.setattr(settings, "CALC_TOOL_CALLING_ENABLED", True)

    old_chunk = _make_hit(
        "Giai đoạn từ 2021 đến 2025: Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp 11 tỷ.",
        point_id="old-1",
        doc_number="38/2019/QH14",
        article="Điều 59",
        effective_from="2020-07-01",
        effective_to="2025-12-31",
        score=0.88,
    )
    new_chunk = _make_hit(
        "Từ năm 2026: Mức tính tiền chậm nộp là 0,03%/ngày và áp dụng quy định chuyển tiếp đối với khoản nợ phát sinh trước 2026.",
        point_id="new-1",
        doc_number="108/2025/QH15",
        article="Điều 12",
        effective_from="2026-01-01",
        effective_to=None,
        score=0.90,
    )

    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_late_payment_interest",
                    arguments={"tax_amount": {"value": 11, "unit": "tỷ"}},
                )
            ],
            latency_ms=13.4,
        ),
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

    # Multi-year (2021-2026) bypasses late-payment MissingFacts per PR #267 and records tool trace.
    with request_trace("chat/query", enabled=True, run_id="tool-trace-1") as trace:
        outcome_multi = GroundedGenerator.generate_answer(
            "Tính tiền chậm nộp khoản nợ thuế 11 tỷ đồng kéo dài từ 2021 đến 2026.",
            [old_chunk, new_chunk],
            "2021-01-01 đến 2026-12-31",
        )
        assert trace is not None
        assert "calc_late_payment_interest" in trace.available_tools
        assert trace.called_tools == ["calc_late_payment_interest"]
        assert trace.tool_latency_ms == 13.4
        assert "tool_calling" in trace.timings_ms
        assert len(trace.to_dict()) == 10

    assert outcome_multi["answer_status"] == AnswerStatus.ANSWERED

    # Single-year late-payment without late days still returns NEED_CLARIFICATION.
    outcome_single = GroundedGenerator.generate_answer(
        "Tính tiền chậm nộp khoản nợ thuế 11 tỷ đồng năm 2025.",
        [old_chunk],
        "2025-01-01 đến 2025-12-31",
    )
    assert outcome_single["answer_status"] == AnswerStatus.NEED_CLARIFICATION

    # Missing welfare fact also triggers NEED_CLARIFICATION via GroundedGenerator.
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[ToolCall(name="calc_welfare_cap", arguments={"welfare_spending": 500_000_000})],
            latency_ms=7.0,
        ),
    )
    outcome_welfare = GroundedGenerator.generate_answer(
        "Chi phúc lợi 500 triệu đồng có được trừ hết không?",
        [_make_hit(WELFARE_LAW_TEXT)],
        "2025-01-01 đến 2025-12-31",
    )
    assert outcome_welfare["answer_status"] == AnswerStatus.NEED_CLARIFICATION


# ---------------------------------------------------------------------------
# 8. Timeout / HTTP error fallback
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "exc",
    [
        httpx.TimeoutException("Ollama read timed out"),
        httpx.ConnectError("Connection refused"),
    ],
)
def test_dispatch_tax_tools_timeout_and_http_error_fallback(monkeypatch, exc: Exception):
    def raise_error(*args, **kwargs):
        raise exc

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", raise_error)

    # CIT deterministic fallback: 10B revenue, 6B deductible, 20% rate -> 800M tax.
    cit_result = dispatch_tax_tools(
        "Doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng, thuế suất 20% thì nộp bao nhiêu thuế TNDN?",
        [_make_hit(CIT_RATE_LAW_TEXT)],
    )
    assert cit_result.used_fallback is True
    assert cit_result.hint is not None
    assert money_representations(800_000_000) <= cit_result.hint.expected_tax_numbers

    # Cap deterministic fallback: 500M monthly salary, 800M welfare -> 300M excess.
    cap_result = dispatch_tax_tools(
        "Lương bình quân tháng là 500 triệu đồng, chi phúc lợi cho nhân viên 800 triệu đồng thì vượt mức bao nhiêu?",
        [_make_hit(WELFARE_LAW_TEXT)],
    )
    assert cap_result.used_fallback is True
    assert cap_result.hint is not None
    assert money_representations(300_000_000) <= cap_result.hint.expected_tax_numbers


# ---------------------------------------------------------------------------
# 9. Mock compatibility (fact_extractor & CALC_TOOL_CALLING_ENABLED=False)
# ---------------------------------------------------------------------------


def test_fact_extractor_mock_compatibility_and_structured_fallback(monkeypatch):
    # Path A: when extractor_llm_model is mocked, extract_formula_facts uses the mock.
    mock_json = json.dumps(
        {
            "formula": "filing_deadline",
            "asks_concrete_calculation": True,
            "filing_deadline": {"event_type": "annual", "fiscal_year": 2025},
        }
    )
    monkeypatch.setattr(
        fact_extractor,
        "extractor_llm_model",
        SimpleNamespace(invoke=lambda prompt: SimpleNamespace(content=mock_json)),
    )
    monkeypatch.setattr(
        "app.core.ollama_tools.httpx.post",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("httpx.post must not run when extractor_llm_model is mocked")),
    )
    mocked_out = fact_extractor.extract_formula_facts(
        "Hạn nộp quyết toán năm 2025 là ngày nào?", {"filing_deadline"}
    )
    assert mocked_out is not None
    assert mocked_out.formula == "filing_deadline"
    assert mocked_out.filing_deadline is not None
    assert mocked_out.filing_deadline.fiscal_year == 2025


def test_fact_extractor_uses_structured_ollama_when_not_mocked(monkeypatch):
    # Path B: when extractor_llm_model is untouched, extract_formula_facts uses invoke_ollama_structured.
    monkeypatch.setattr(settings, "LLM_MODEL", "qwen3:8b")
    captured: dict = {}
    structured_json = json.dumps(
        {
            "formula": "late_payment",
            "asks_concrete_calculation": True,
            "late_payment": {
                "tax_amount": {"value": 100, "unit": "triệu"},
                "late_days": 10,
            },
        }
    )

    def fake_post(url: str, *, json: dict, timeout: float):
        captured["format"] = json.get("format")
        captured["think"] = json.get("think")
        return _mock_http_response({"message": {"content": structured_json}})

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", fake_post)
    out = fact_extractor.extract_formula_facts(
        "Nợ thuế 100 triệu chậm nộp 10 ngày thì tiền chậm nộp là bao nhiêu?",
        {"late_payment"},
    )
    assert out is not None
    assert captured["think"] is False
    assert captured["format"] == FormulaExtraction.model_json_schema()
    assert out.formula == "late_payment"
    assert out.late_payment is not None
    assert out.late_payment.late_days == 10


def test_grounded_generator_honors_calc_tool_calling_disabled_default(monkeypatch):
    # Rely on autouse conftest fixture setting CALC_TOOL_CALLING_ENABLED = False.
    assert settings.CALC_TOOL_CALLING_ENABLED is False

    monkeypatch.setattr(
        generator_module,
        "dispatch_tax_tools",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("dispatch_tax_tools must not run when disabled")),
    )
    monkeypatch.setattr(
        "app.core.ollama_tools.httpx.post",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("Ollama tool-calling must not run when disabled")),
    )
    llm_reply = json.dumps(
        {
            "answerable": True,
            "used_sources": [1],
            "conclusion": "Doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng, thuế suất 17% nên số thuế TNDN phải nộp là 680 triệu đồng [1].",
        }
    )
    monkeypatch.setattr(
        generator_module,
        "llm_model",
        SimpleNamespace(invoke=lambda prompt: SimpleNamespace(content=llm_reply)),
    )

    outcome = GroundedGenerator.generate_answer(
        "Doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng thì số thuế TNDN phải nộp là bao nhiêu?",
        [_make_hit(CIT_RATE_LAW_TEXT)],
        "2026-01-01 đến 2026-12-31",
    )
    assert outcome["answer_status"] == AnswerStatus.ANSWERED
    assert "680 triệu" in outcome["answer"]


# ---------------------------------------------------------------------------
# 10. Gate 2 regression tests (MoneyValue guard, tax-year denial, per-unit caps)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("question", "tool_name", "arguments", "law_text", "should_accept"),
    [
        (
            "Công ty có 10 nhân viên, lỗ 500 triệu",
            "calc_loss_carry_forward",
            {"loss_amount": {"value": 500, "unit": "tỷ"}, "asks_amount": True},
            LOSS_CARRY_LAW_TEXT,
            False,
        ),
        (
            "Công ty có 10 nhân viên, lỗ 500 triệu",
            "calc_loss_carry_forward",
            {"loss_amount": {"value": 10, "unit": "tỷ"}, "asks_amount": True},
            LOSS_CARRY_LAW_TEXT,
            False,
        ),
        (
            "Chi phúc lợi 1,5 tỷ",
            "calc_revenue_tax_reduction",
            {"revenue": {"value": 1.5, "unit": "triệu"}},
            REDUCTION_LAW_TEXT,
            False,
        ),
        (
            "Chi phúc lợi 1,5 tỷ",
            "calc_revenue_tax_reduction",
            {"revenue": {"value": 1500, "unit": "triệu"}},
            REDUCTION_LAW_TEXT,
            True,
        ),
    ],
)
def test_money_value_unit_amplification_anti_hallucination_regression(
    monkeypatch,
    question: str,
    tool_name: str,
    arguments: dict,
    law_text: str,
    should_accept: bool,
):
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[ToolCall(name=tool_name, arguments=arguments)],
            latency_ms=6.0,
        ),
    )
    result = dispatch_tax_tools(question, [_make_hit(law_text)])
    if should_accept:
        assert result.rejected_hallucinated_tools == []
        assert result.called_tools == [tool_name]
        assert result.hint is not None
    else:
        assert result.rejected_hallucinated_tools == [tool_name]
        assert result.called_tools == []
        assert result.hint is None


def test_cit_payable_reduction_denied_by_tax_year_does_not_claim_revenue_exceeded(monkeypatch):
    question = (
        "Năm 2025 doanh nghiệp có doanh thu 50 tỷ đồng, chi phí được trừ 40 tỷ đồng, "
        "có được giảm 30% thuế TNDN không và phải nộp bao nhiêu thuế?"
    )
    monkeypatch.setattr(
        "app.modules.rag.tools.dispatcher.invoke_ollama_tools",
        lambda *a, **k: ToolCallResponse(
            tool_calls=[
                ToolCall(
                    name="calc_cit_payable",
                    arguments={
                        "revenue": 50_000_000_000,
                        "deductible_expenses": 40_000_000_000,
                        "asks_reduction": True,
                        "tax_year": 2025,
                    },
                )
            ],
            latency_ms=11.0,
        ),
    )

    result = dispatch_tax_tools(
        question,
        [_make_hit(f"{CIT_RATE_LAW_TEXT} {REDUCTION_LAW_TEXT}")],
    )
    assert result.called_tools == ["calc_cit_payable"]
    assert result.hint is not None
    assert "năm 2025" in result.hint.prompt_block
    assert "KHÔNG được giảm 30%" in result.hint.prompt_block
    assert "vượt 200 tỷ" not in result.hint.prompt_block
    assert result.hint.expected_tax_label == "1,7 tỷ đồng"
    assert money_representations(1_700_000_000) <= result.hint.expected_tax_numbers


def test_parse_per_unit_expense_caps_implied_person_and_comma_separated_clauses():
    single_clause = "Khoản chi trang phục không quá 05 triệu đồng/năm cho người lao động."
    caps_single = parse_per_unit_expense_caps(single_clause)
    assert len(caps_single) == 1
    assert caps_single[0].expense_type == "uniform"
    assert caps_single[0].cap_vnd == 5_000_000.0
    assert caps_single[0].per_person is True
    assert caps_single[0].per_month is False

    registry = build_default_registry()
    ctx = TaxToolContext.from_chunks(
        "Công ty có 10 nhân viên, chi trang phục 80 triệu đồng trong năm.",
        [_make_hit(single_clause)],
    )
    hint = registry.execute_tool_call(
        ToolCall(
            name="calc_statutory_expense_cap",
            arguments={
                "expense_label": "trang phục",
                "actual_spending": 80_000_000,
                "unit_count": 10,
            },
        ),
        ctx,
    )
    assert isinstance(hint, CitCalcHint)
    assert hint.expected_tax_label == "30 triệu đồng"
    assert money_representations(30_000_000) <= hint.expected_tax_numbers

    multi_clause = (
        "Chi trang phục tối đa 05 triệu đồng/người/năm, "
        "chi bảo hiểm hưu trí tự nguyện tối đa 03 triệu đồng/người/tháng."
    )
    caps_multi = parse_per_unit_expense_caps(multi_clause)
    by_type = {cap.expense_type: cap for cap in caps_multi}
    assert set(by_type) == {"uniform", "voluntary_pension"}
    assert by_type["uniform"].cap_vnd == 5_000_000.0
    assert by_type["uniform"].per_person is True
    assert by_type["uniform"].per_month is False
    assert by_type["voluntary_pension"].cap_vnd == 3_000_000.0
    assert by_type["voluntary_pension"].per_person is True
    assert by_type["voluntary_pension"].per_month is True


def test_ollama_tool_and_structured_clients_default_to_settings_num_ctx(monkeypatch):
    captured_payloads: list[dict] = []

    def fake_post(url, json, timeout):
        captured_payloads.append(json)
        if "format" in json:
            content = '{"formula": "none", "asks_concrete_calculation": false}'
            return _mock_http_response({"message": {"content": content}})
        return _mock_http_response({"message": {"content": "", "tool_calls": []}})

    monkeypatch.setattr("app.core.ollama_tools.httpx.post", fake_post)

    invoke_ollama_tools([{"role": "user", "content": "Test"}], [])
    invoke_ollama_structured([{"role": "user", "content": "Test"}], FormulaExtraction)

    assert len(captured_payloads) == 2
    assert captured_payloads[0]["options"]["num_ctx"] == settings.OLLAMA_NUM_CTX
    assert captured_payloads[1]["options"]["num_ctx"] == settings.OLLAMA_NUM_CTX


def test_tool_warnings_do_not_copy_upstream_content_or_arguments(monkeypatch, caplog):
    marker = "fixture-private-06"
    tool = "app.modules.rag.tools.dispatcher.invoke_ollama_tools"
    question = "Doanh thu 10 tỷ, chi phí được trừ 6 tỷ."
    hits = [_make_hit(CIT_RATE_LAW_TEXT)]
    monkeypatch.setattr(tool, MagicMock(side_effect=ValueError(marker)))
    dispatch_tax_tools(question, hits)
    assert "ValueError" in caplog.text
    assert marker not in caplog.text

    caplog.clear()
    monkeypatch.setattr(tool, MagicMock(return_value=ToolCallResponse(
        tool_calls=[ToolCall(name=marker, arguments={"revenue": 123456789})],
        latency_ms=1,
    )))
    dispatch_tax_tools(question, hits)
    assert "ungrounded numeric arguments" in caplog.text
    registry = build_default_registry()
    ctx = TaxToolContext.from_chunks(question, hits)
    for name in [marker, "calc_cit_payable"]:
        registry.execute_tool_call(ToolCall(name=name, arguments={"revenue": marker}), ctx)
    assert "Skipping unknown tool call" in caplog.text
    assert "argument validation failed" in caplog.text
    assert marker not in caplog.text
    assert "123456789" not in caplog.text
