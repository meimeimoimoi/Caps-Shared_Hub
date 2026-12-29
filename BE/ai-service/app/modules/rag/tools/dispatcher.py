"""Single-pass Ollama tax tool dispatcher with numeric gating and anti-hallucination guard."""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any

from app.core.cit_math import (
    NUMBER_TOKEN_RE,
    UNIT_SCALE_VND,
    VND_AMOUNT_RE,
    stated_vnd,
    parse_numeric_scalar,
)
from app.core.concurrency import get_request_deadline
from app.core.legal_params import PerUnitExpenseCap, parse_per_unit_expense_caps
from app.core.ollama_tools import ToolCall, invoke_ollama_tools
from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint
from app.modules.rag.calculation.cit_calculator import (
    CitCalcHint,
    EXPLICIT_CIT_RATE_RE,
    compute_chat_cit_hint,
)
from app.modules.rag.calculation.fact_extractor import (
    MoneyValue,
    money_to_vnd,
    parse_iso_date,
)
from app.modules.rag.calculation.formula_math import VERIFIED_HEADER, MissingFacts
from app.modules.rag.guardrails.common import _DOC_NUMBER_SPAN_RE
from app.modules.rag.tools.cap_tools import MONTHS_PER_YEAR, register_cap_tools, stated_expense_counts
from app.modules.rag.tools.cit_tools import register_cit_tools
from app.modules.rag.tools.formula_tools import register_formula_tools
from app.modules.rag.tools.registry import TaxToolContext, ToolRegistry

logger = logging.getLogger(__name__)

_ORIG_INVOKE_OLLAMA_TOOLS = invoke_ollama_tools

_FOUR_DIGIT_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_PERCENT_VALUE_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(?:%|phần\s+trăm)", re.IGNORECASE
)
_DISPATCHER_UNIT_SCALE = UNIT_SCALE_VND
_DISPATCHER_MONEY_RE = VND_AMOUNT_RE
_IGNORED_STRING_KEYS = frozenset({"expense_label", "unit", "event_type"})
_DATE_FIELD_KEYS = frozenset(
    {
        "decision_date",
        "fiscal_year_end",
        "proposed_deadline",
        "due_date",
        "paid_date",
    }
)
_RATE_FRACTION_KEYS = frozenset({"explicit_rate_pct", "annual_rate_pct"})
_ALT_VERIFIED_HEADER = (
    "KẾT QUẢ TÍNH THUẾ ĐÃ KIỂM TOÁN BẰNG CODE "
    "(BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):"
)

_TOOL_SYSTEM_PROMPT = (
    "Bạn là bộ điều phối công cụ tính toán thuế TNDN Việt Nam. "
    "CHỈ gọi công cụ khi câu hỏi yêu cầu tính số liệu cụ thể, kiểm tra điều kiện số học, "
    "hoặc tính thời hạn cụ thể dựa trên các con số được nêu trong câu hỏi của người dùng.\n"
    "Quy tắc bắt buộc:\n"
    "1. KHÔNG bịa đặt hay suy đoán số liệu không có trong câu hỏi; trường nào thiếu thì để null.\n"
    "2. Với trường số tiền kiểu số (float VND), quy đổi ra đơn vị đồng "
    "(VND unit scale: 1 nghìn = 1000, 1 triệu = 1000000, 1 tỷ = 1000000000; "
    "e.g. 80 triệu = 80000000, 1.5 tỷ = 1500000000). Copy exact user numbers.\n"
    "3. Với trường MoneyValue ({value, unit}), giữ nguyên số và đơn vị từ câu hỏi.\n"
    "4. Nếu câu hỏi chỉ hỏi quy định/nguyên tắc chung và không có số liệu cần tính, không gọi công cụ nào."
)


@dataclass
class ToolDispatchResult:
    """Result returned by the native tool-calling dispatcher."""

    hint: CitCalcHint | None = None
    missing_facts: MissingFacts | None = None
    available_tools: list[str] = field(default_factory=list)
    called_tools: list[str] = field(default_factory=list)
    tool_latency_ms: float = 0.0
    used_fallback: bool = False
    rejected_hallucinated_tools: list[str] = field(default_factory=list)


def build_default_registry() -> ToolRegistry:
    """Create the default registry containing all cap, CIT, and formula tools."""
    registry = ToolRegistry()
    register_cap_tools(registry)
    register_cit_tools(registry)
    register_formula_tools(registry)
    return registry


@dataclass(frozen=True)
class _QuestionNumericInventory:
    raw_scalars: tuple[float, ...]
    vnd_amounts: tuple[float, ...]
    percent_values: tuple[float, ...]
    cit_rates: tuple[float, ...]
    question_years: frozenset[int]
    period_years: frozenset[int]
    annual_period: bool
    expense_counts: dict[str, int | None]
    law_caps: tuple[PerUnitExpenseCap, ...]


def _build_numeric_inventory(
    question: str, period_str: str, law_text: str
) -> _QuestionNumericInventory:
    clean_q = _DOC_NUMBER_SPAN_RE.sub(" ", question or "")
    q_lower = clean_q.lower()
    question_years = frozenset(int(y) for y in _FOUR_DIGIT_YEAR_RE.findall(clean_q))
    period_years = frozenset(
        int(y) for y in _FOUR_DIGIT_YEAR_RE.findall(period_str or "")
    )

    scalars: list[float] = []
    for tok in NUMBER_TOKEN_RE.findall(clean_q):
        parsed = parse_numeric_scalar(tok)
        if parsed is not None:
            scalars.append(parsed)
    for year in period_years:
        scalars.append(float(year))

    vnd_amounts: list[float] = []
    for raw_amt, unit in _DISPATCHER_MONEY_RE.findall(clean_q):
        parsed = parse_numeric_scalar(raw_amt)
        scale = _DISPATCHER_UNIT_SCALE.get(unit.lower())
        if parsed is not None and scale is not None:
            vnd_amounts.append(parsed * scale)

    percent_values = [
        parsed
        for raw in _PERCENT_VALUE_RE.findall(clean_q)
        if (parsed := parse_numeric_scalar(raw)) is not None
    ]

    return _QuestionNumericInventory(
        raw_scalars=tuple(scalars),
        vnd_amounts=tuple(vnd_amounts),
        percent_values=tuple(percent_values),
        cit_rates=tuple(float(m[1].replace(",", ".")) for m in EXPLICIT_CIT_RATE_RE.finditer(clean_q)),
        question_years=question_years,
        period_years=period_years,
        expense_counts=stated_expense_counts(clean_q),
        annual_period=bool(re.search(r"(?:/|\b(?:trong|mỗi|hàng|hằng)\s+)năm\b", q_lower)),
        law_caps=tuple(parse_per_unit_expense_caps(law_text)),
    )


def _matches_scalar(value: float, allowed: tuple[float, ...]) -> bool:
    return any(abs(value - ref) <= max(1e-6, abs(ref) * 1e-6) for ref in allowed)


def _matches_vnd(value: float, allowed_vnd: tuple[float, ...]) -> bool:
    return any(abs(value - ref) <= max(1.0, abs(ref) * 1e-6) for ref in allowed_vnd)


def _is_money_dict_grounded(
    val: dict[str, Any], inv: _QuestionNumericInventory
) -> bool:
    raw_value = val.get("value")
    raw_unit = val.get("unit")
    if isinstance(raw_value, bool) or raw_value is None:
        return False
    parsed_num = parse_numeric_scalar(raw_value)
    if parsed_num is None:
        return False
    if parsed_num == 0.0:
        return True
    if raw_unit is None:
        unit_str = "đồng"
    elif isinstance(raw_unit, str):
        unit_str = raw_unit
    else:
        return False

    try:
        mv = MoneyValue(value=parsed_num, unit=unit_str)
    except Exception:
        return False
    vnd = money_to_vnd(mv)
    if vnd is None:
        return False
    if _matches_vnd(vnd, inv.vnd_amounts) or _matches_vnd(vnd, inv.raw_scalars):
        return True
    # Allow raw scalar matching only when the MoneyValue unit is unscaled (scale == 1.0).
    if abs(vnd - parsed_num) <= max(1e-6, abs(parsed_num) * 1e-6):
        return _matches_scalar(parsed_num, inv.raw_scalars)
    return False


def _is_date_string_grounded(raw: str, inv: _QuestionNumericInventory) -> bool:
    parsed_date = parse_iso_date(raw)
    if parsed_date is None:
        for tok in NUMBER_TOKEN_RE.findall(raw):
            scalar = parse_numeric_scalar(tok)
            if scalar is not None and not _matches_scalar(scalar, inv.raw_scalars):
                return False
        return True

    year_ok = (
        parsed_date.year in inv.question_years
        or parsed_date.year in inv.period_years
        or _matches_scalar(float(parsed_date.year), inv.raw_scalars)
    )
    if not year_ok:
        return False
    if (
        parsed_date.month == 12
        and parsed_date.day == 31
        and parsed_date.year in inv.question_years
    ):
        return True
    return _matches_scalar(
        float(parsed_date.month), inv.raw_scalars
    ) and _matches_scalar(float(parsed_date.day), inv.raw_scalars)


def _is_scalar_grounded(
    num: float,
    tool_name: str,
    key: str | None,
    inv: _QuestionNumericInventory,
) -> bool:
    if key == "explicit_rate_pct" and tool_name == "calc_cit_payable":
        return len(inv.cit_rates) == 1 and _matches_scalar(num, inv.cit_rates)
    if tool_name == "calc_welfare_cap" and key == "payroll_months":
        return num == inv.expense_counts["months"]
    if tool_name == "calc_statutory_expense_cap" and key in inv.expense_counts:
        # A yearly allowance does not consume a month count. Never infer duration for monthly caps.
        if (key == "months" and num == MONTHS_PER_YEAR and inv.annual_period
                and inv.law_caps and not any(cap.per_month for cap in inv.law_caps)):
            return True
        return num == inv.expense_counts[key]
    if num == 0.0:
        return True
    if (
        tool_name == "calc_statutory_expense_cap"
        and key == "statutory_cap_per_unit"
        and any(abs(cap.cap_vnd - num) <= 1.0 for cap in inv.law_caps)
    ):
        return True
    if (
        key in _RATE_FRACTION_KEYS
        and 0.0 < num < 1.0
        and any(abs(num * 100.0 - pct) <= 1e-4 for pct in inv.percent_values)
    ):
        return True
    return _matches_scalar(num, inv.raw_scalars) or _matches_vnd(num, inv.vnd_amounts)


def _is_node_grounded(
    node: Any,
    tool_name: str,
    key: str | None,
    inv: _QuestionNumericInventory,
) -> bool:
    if node is None or isinstance(node, bool):
        return True
    if isinstance(node, dict):
        if "value" in node and "unit" in node:
            return _is_money_dict_grounded(node, inv)
        return all(
            _is_node_grounded(child, tool_name, child_key, inv)
            for child_key, child in node.items()
        )
    if isinstance(node, list):
        return all(_is_node_grounded(item, tool_name, key, inv) for item in node)
    if isinstance(node, str):
        if key in _IGNORED_STRING_KEYS:
            return True
        if key in _DATE_FIELD_KEYS or parse_iso_date(node) is not None:
            return _is_date_string_grounded(node, inv)
        scalar = parse_numeric_scalar(node)
        if scalar is not None:
            return _is_scalar_grounded(scalar, tool_name, key, inv)
        return True
    if isinstance(node, (int, float)):
        return _is_scalar_grounded(float(node), tool_name, key, inv)
    return True


def _is_tool_call_grounded(call: ToolCall, inv: _QuestionNumericInventory) -> bool:
    args = call.arguments if isinstance(call.arguments, dict) else {}
    return _is_node_grounded(args, call.name, None, inv)


def _strip_hint_header(prompt_block: str) -> list[str]:
    lines: list[str] = []
    for line in (prompt_block or "").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if stripped in {VERIFIED_HEADER, _ALT_VERIFIED_HEADER}:
            continue
        lines.append(line)
    return lines


def _merge_hints(hints: list[tuple[str, CitCalcHint]]) -> CitCalcHint | None:
    if not hints:
        return None
    if len(hints) == 1:
        return hints[0][1]

    has_non_formula_only = any(not hint.formula_only for _, hint in hints)
    included = (
        [(name, hint) for name, hint in hints if not hint.formula_only]
        if has_non_formula_only
        else hints
    )
    all_formula_only = all(hint.formula_only for _, hint in hints)

    authorized_numbers = set().union(*(hint.authorized_numbers for _, hint in hints))
    authorized_dates = set().union(*(hint.authorized_dates for _, hint in hints))

    if all_formula_only:
        prompt_block = "\n".join(
            dict.fromkeys(hint.prompt_block for _, hint in included if hint.prompt_block)
        )
    else:
        step_lines: list[str] = []
        for _, hint in included:
            step_lines.extend(_strip_hint_header(hint.prompt_block))
        prompt_block = VERIFIED_HEADER + "\n" + "\n".join(step_lines)

    cit_non_formula = [
        hint for name, hint in included if name == "calc_cit_payable"
    ]
    if cit_non_formula:
        target = cit_non_formula[-1]
        expected_tax_numbers = set(target.expected_tax_numbers)
        expected_tax_label = target.expected_tax_label
        expected_result_name = target.expected_result_name
    else:
        expected_tax_numbers = set().union(
            *(hint.expected_tax_numbers for _, hint in included)
        )
        labels = [
            hint.expected_tax_label for _, hint in included if hint.expected_tax_label
        ]
        names = [
            hint.expected_result_name
            for _, hint in included
            if hint.expected_result_name
        ]
        expected_tax_label = "; ".join(dict.fromkeys(labels)) if labels else None
        expected_result_name = "; ".join(dict.fromkeys(names)) if names else "kết quả"

    return CitCalcHint(
        prompt_block=prompt_block,
        authorized_numbers=authorized_numbers,
        expected_tax_numbers=expected_tax_numbers,
        expected_tax_label=expected_tax_label,
        expected_result_name=expected_result_name,
        formula_only=all_formula_only,
        authorized_dates=authorized_dates,
    )


def _deterministic_fallback(
    question: str,
    retrieved_chunks: list,
    *,
    revenue_tier: str | None,
    available_names: list[str],
) -> ToolDispatchResult:
    tax_hint = compute_chat_cit_hint(
        question, retrieved_chunks, revenue_tier=revenue_tier
    )
    has_computed_tax = bool(tax_hint and not tax_hint.formula_only)
    cap_hint = (
        None
        if has_computed_tax
        else compute_cap_excess_hint(question, retrieved_chunks)
    )
    fallback_hint = tax_hint if has_computed_tax else (cap_hint or tax_hint)
    return ToolDispatchResult(
        hint=fallback_hint,
        available_tools=available_names,
        used_fallback=True,
    )


def dispatch_tax_tools(
    question: str,
    retrieved_chunks: list,
    *,
    period_str: str = "",
    revenue_tier: str | None = None,
    is_multi_year: bool = False,
    registry: ToolRegistry | None = None,
    timeout_seconds: float | None = None,
    deadline: float | None = None,
) -> ToolDispatchResult:
    """Dispatch tax tools via a single Ollama tool-calling pass with deterministic fallbacks."""
    if not re.search(r"\d", question or ""):
        return ToolDispatchResult()

    active_registry = registry or build_default_registry()
    ctx = TaxToolContext.from_chunks(
        question,
        retrieved_chunks,
        period_str=period_str,
        revenue_tier=revenue_tier,
        is_multi_year=is_multi_year,
    )
    available_specs = active_registry.filter_available(ctx)
    available_names = [spec.name for spec in available_specs]
    if not available_specs:
        return ToolDispatchResult(available_tools=[])

    ollama_tools = active_registry.to_ollama_tools(available_specs)
    user_parts = [f"Câu hỏi: {question}"]
    if period_str:
        user_parts.append(f"Kỳ tính thuế tham chiếu: {period_str}")
    if revenue_tier:
        user_parts.append(f"Phân loại doanh thu doanh nghiệp: {revenue_tier}")
    messages = [
        {"role": "system", "content": _TOOL_SYSTEM_PROMPT},
        {"role": "user", "content": "\n".join(user_parts)},
    ]

    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Tax tool-calling deadline exceeded.")

    try:
        if invoke_ollama_tools is _ORIG_INVOKE_OLLAMA_TOOLS and effective_deadline is not None:
            response = invoke_ollama_tools(
                messages,
                ollama_tools,
                timeout_seconds=timeout_seconds,
                deadline=effective_deadline,
            )
        else:
            response = invoke_ollama_tools(
                messages,
                ollama_tools,
                timeout_seconds=timeout_seconds,
            )
    except TimeoutError:
        raise
    except Exception as exc:
        logger.warning(
            "Tax tool-calling failed (%s); falling back to deterministic calculators.",
            type(exc).__name__,
        )
        return _deterministic_fallback(
            question,
            retrieved_chunks,
            revenue_tier=revenue_tier,
            available_names=available_names,
        )

    inventory = _build_numeric_inventory(question, period_str, ctx.law_text)
    allowed_set = set(available_names)
    called_tools: list[str] = []
    rejected_tools: list[str] = []
    hints: list[tuple[str, CitCalcHint]] = []
    first_missing: MissingFacts | None = None

    # Account for independent subquestions only after their own tool has succeeded.
    independent = [part for part in question.split(";") if stated_vnd(part)]
    for call in sorted(response.tool_calls, key=lambda item: item.name == "calc_cit_payable"):
        if not _is_tool_call_grounded(call, inventory):
            logger.warning("Rejected tool call with ungrounded numeric arguments")
            rejected_tools.append(call.name)
            # An invented count must not suppress a legitimate request for missing facts.
            if call.name == "calc_statutory_expense_cap" and first_missing is None:
                remaining = {k: v for k, v in call.arguments.items() if k not in inventory.expense_counts}
                stripped = ToolCall(name=call.name, arguments=remaining)
                if _is_tool_call_grounded(stripped, inventory):
                    clarification = active_registry.execute_tool_call(stripped, ctx, allowed_names=allowed_set)
                    if isinstance(clarification, MissingFacts):
                        first_missing = clarification
            continue

        result = active_registry.execute_tool_call(
            call, ctx, allowed_names=allowed_set
        )
        if result is None:
            continue
        called_tools.append(call.name)
        if isinstance(result, MissingFacts):
            if first_missing is None:
                first_missing = result
        elif isinstance(result, CitCalcHint):
            hints.append((call.name, result))
            if call.name != "calc_cit_payable" and not result.formula_only and len(independent) > 1:
                inputs = [v for v in call.arguments.values() if type(v) in (float, int)]
                matches = [part for part in independent if sorted(stated_vnd(part)) == sorted(inputs)]
                if len(matches) == 1:
                    ctx.independent_amounts += tuple(stated_vnd(matches[0]))
                    independent.remove(matches[0])

    return ToolDispatchResult(
        hint=_merge_hints(hints),
        missing_facts=first_missing,
        available_tools=available_names,
        called_tools=called_tools,
        tool_latency_ms=response.latency_ms,
        used_fallback=False,
        rejected_hallucinated_tools=rejected_tools,
    )
