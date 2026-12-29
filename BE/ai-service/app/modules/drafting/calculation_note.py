"""The calculation section the code writes into a form draft, so its figures and gaps never depend on the model."""

import re
from typing import Any

from app.core.legal_params import parse_rate_schedule
from app.core.cit_math import parse_numeric_scalar
from app.modules.drafting.tax_calculator import (
    COMPUTED,
    TAX_AMOUNT_KEYS,
    TAX_RATE_KEYS,
    USER_INPUT,
    extract_template_fields,
    field_lookup_key,
    is_non_empty_value,
    lookup_numeric_by_keys,
    with_role_keys,
)

_IDENTIFIER_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_OPERATORS = {"*": "×", "/": ":"}


def _money(value: float) -> str:
    return f"{int(round(value)):,}".replace(",", ".")


def _plain(value: float) -> str:
    return f"{value:g}".replace(".", ",")


def _field_value(field: dict[str, Any], snapshot: dict[str, Any]) -> str | None:
    """The operand as written in the formula line; a blank optional input counts as 0, as workflow computes it."""
    value = parse_numeric_scalar(snapshot.get(str(field.get("id") or "")))
    if value is None:
        if field.get("required", True) and field.get("fillMode") != COMPUTED:
            return None
        value = 0.0
    return _money(value) if field.get("type") == "money" else _plain(value)


def _formula_lines(fields: list[dict[str, Any]], snapshot: dict[str, Any]) -> list[str]:
    """One line per computed field the snapshot carries: label: formula with the input values = result."""
    by_id = {str(f.get("id") or ""): f for f in fields if f.get("id")}
    lines: list[str] = []
    for field in fields:
        formula = str(field.get("formula") or "").strip()
        result = parse_numeric_scalar(snapshot.get(str(field.get("id") or "")))
        if field.get("fillMode") != COMPUTED or not formula or result is None:
            continue
        parts: list[str] = []
        for token in re.findall(r"[A-Za-z_][A-Za-z0-9_]*|\d+(?:[.,]\d+)?|[-+*/()]", formula):
            if _IDENTIFIER_RE.fullmatch(token):
                operand = by_id.get(token)
                shown = _field_value(operand, snapshot) if operand else None
                if shown is None:
                    break
                parts.append(shown)
            else:
                parts.append(_OPERATORS.get(token, token))
        else:
            label = str(field.get("label") or field.get("id"))
            lines.append(f"- {label}: {' '.join(parts)} = {_money(result)} đồng.")
    return lines


def _missing_inputs(fields: list[dict[str, Any]], snapshot: dict[str, Any]) -> list[str]:
    return [
        str(f.get("label") or f.get("id"))
        for f in fields
        if f.get("fillMode") == USER_INPUT and not is_non_empty_value(snapshot.get(str(f.get("id") or "")))
    ]


def build_calculation_note(
    snapshot_data: dict[str, Any],
    template_schema: Any,
    derived_tax_info: dict[str, Any] | None,
    rate_clause: str | None,
    revenue_vnd: float | None,
    law_text: str = "",
) -> str | None:
    """Formula lines, an estimated tax when the user chose no rate, and the inputs still missing.

    None when the draft has nothing to compute (a letter rather than a form).
    """
    snapshot = snapshot_data if isinstance(snapshot_data, dict) else {}
    fields = extract_template_fields(template_schema)
    lines = _formula_lines(fields, snapshot)

    derived = derived_tax_info or {}
    rate = derived.get("applicable_tax_rate_percent")
    tax = derived.get("calculated_tax_amount")
    has_tax_line = any(field_lookup_key(f) in TAX_AMOUNT_KEYS and f.get("formula") for f in fields) and any(
        field_lookup_key(f) in TAX_AMOUNT_KEYS and is_non_empty_value(snapshot.get(str(f.get("id") or "")))
        for f in fields
    )
    chosen_rate = lookup_numeric_by_keys(with_role_keys(snapshot, template_schema), TAX_RATE_KEYS)
    conditions: list[str] = []
    if rate is not None and tax is not None and not has_tax_line:
        taxable = derived.get("calculated_taxable_income")
        line = f"- Thuế TNDN tạm tính: {_money(taxable)} × {_plain(rate)}% = {_money(tax)} đồng"
        if rate_clause:
            line += f", thuế suất {_plain(rate)}% theo {rate_clause}"
        if chosen_rate is None and revenue_vnd is not None and any(
            bracket.rate == rate and bracket.covers(revenue_vnd)
            for bracket in parse_rate_schedule(law_text).brackets
        ):
            line += f", xác định theo tổng doanh thu năm {_money(revenue_vnd)} đồng nếu doanh nghiệp đủ điều kiện"
            conditions.append(
                f"điều kiện áp dụng thuế suất {_plain(rate)}% (doanh thu năm trước liền kề, quan hệ liên kết)"
            )
        lines.append(line + "; chưa trừ ưu đãi, giảm thuế.")
    if not lines:
        return None

    missing = _missing_inputs(fields, snapshot) + conditions
    note = ["Phần tính toán do hệ thống lập từ dữ liệu đầu vào:", *lines]
    if missing:
        note.append("- Dữ liệu chưa có, cần bổ sung hoặc xác nhận trước khi nộp: " + "; ".join(missing) + ".")
    note.append("Số liệu trên là tạm tính, chưa phải tờ khai hoàn tất.")
    return "\n".join(note)
