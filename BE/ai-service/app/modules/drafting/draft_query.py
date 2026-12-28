import json
import re
from typing import Any

from app.core.legal_params import parse_rate_schedule
from app.modules.drafting.tax_calculator import (
    ASSESSABLE_INCOME_KEYS,
    PROFIT_BEFORE_TAX_KEYS,
    REVENUE_KEYS,
    TAX_AMOUNT_KEYS,
    TAX_RATE_KEYS,
    TAXABLE_INCOME_KEYS,
    canonical_key,
    draft_involves_tax_rate,
    extract_template_fields,
    field_lookup_key,
    is_non_empty_value,
    lookup_field_value,
    lookup_numeric_by_keys,
    with_role_keys,
)
from app.modules.drafting.validators import is_instruction_text

_INJECTION_QUERY_MARKERS = (
    "trích thông tư",
    "trích nghị định",
    "ghi số thuế",
    "bỏ qua quy tắc",
    "ignore previous",
)

MAX_DRAFT_RETRIEVAL_QUERY_CHARS = 1500


def _join_within_budget(parts: list[str], max_chars: int) -> str:
    """Join unique non-empty segments with ' | ' while staying within max_chars."""
    selected: list[str] = []
    total = 0
    for part in dict.fromkeys(parts):
        if not part:
            continue
        sep_len = 3 if selected else 0
        if total + sep_len + len(part) <= max_chars:
            selected.append(part)
            total += sep_len + len(part)
        elif not selected:
            selected.append(part[:max_chars].rstrip())
            break
    return " | ".join(selected)


def build_draft_retrieval_query(snapshot_data: dict, template_schema: Any, template_context: Any = None) -> str:
    """Build a bounded Vietnamese semantic query from template topics, snapshot text, and schema labels."""
    priority_parts: list[str] = [
        "Quy định pháp luật thuế thu nhập doanh nghiệp TNDN thuế suất phương pháp tính thuế thu nhập tính thuế doanh thu chi phí được trừ quyết toán thuế"
    ]
    # Declared topics lead, so the governing clauses come back even when the user typed only figures
    if template_context is not None:
        priority_parts.extend(t.strip() for t in template_context.topics if t and t.strip())
        if template_context.name and template_context.name.strip():
            priority_parts.append(template_context.name.strip())
    tax_focus_keys = (
        TAX_AMOUNT_KEYS | TAX_RATE_KEYS | TAXABLE_INCOME_KEYS | ASSESSABLE_INCOME_KEYS | PROFIT_BEFORE_TAX_KEYS
    )
    needs_tax_rate_focus = False

    fields = extract_template_fields(template_schema)
    populated_field_parts: list[str] = []
    other_field_parts: list[str] = []
    for field in fields:
        if field_lookup_key(field) in tax_focus_keys:
            needs_tax_rate_focus = True
        has_value = isinstance(snapshot_data, dict) and is_non_empty_value(lookup_field_value(snapshot_data, field))
        target = populated_field_parts if has_value else other_field_parts
        for key in ("label", "title", "group"):
            val = field.get(key)
            if isinstance(val, str) and val.strip():
                target.append(val.strip())

    snapshot_parts: list[str] = []
    if isinstance(snapshot_data, dict):
        for key, val in snapshot_data.items():
            if canonical_key(key) in tax_focus_keys:
                needs_tax_rate_focus = True
            if isinstance(val, str):
                cleaned = val.strip()
                if cleaned and not cleaned.isdigit() and not is_instruction_text(cleaned) and not any(
                    m in cleaned.lower() for m in _INJECTION_QUERY_MARKERS
                ):
                    snapshot_parts.append(cleaned)

    if needs_tax_rate_focus:
        # Search wording only: the rates themselves are read from the clause that comes back.
        priority_parts.append("thuế suất thuế thu nhập doanh nghiệp theo doanh thu năm cách tính thuế TNDN phải nộp")

    ordered_parts = priority_parts + snapshot_parts + populated_field_parts + other_field_parts
    return _join_within_budget(ordered_parts, MAX_DRAFT_RETRIEVAL_QUERY_CHARS)


def draft_rate_revenue(snapshot_data: dict, template_schema: Any) -> float | None:
    """Annual revenue that selects the tax rate, when the draft states a tax amount or rate."""
    if not isinstance(snapshot_data, dict) or not draft_involves_tax_rate(snapshot_data, template_schema):
        return None
    return lookup_numeric_by_keys(with_role_keys(snapshot_data, template_schema), REVENUE_KEYS)


def normalize_document_number(value: Any) -> str:
    """Document numbers compared without case or spaces ("80/2021/TT-BTC" == "80/2021/tt-btc ")."""
    return re.sub(r"\s+", "", str(value or "")).lower()


def prioritize_draft_hits(
    retrieved_hits: list,
    snapshot_data: dict,
    template_schema: Any,
    anchor_documents: list[str] | None = None,
) -> list:
    """Place the template's issuing documents first, then tax-rate articles ahead of generic expense articles.

    Only reorders hits retrieval already returned, so an anchor still has to be approved and in force.
    """
    anchors = {normalize_document_number(d) for d in anchor_documents or [] if d}
    involves_rate = draft_involves_tax_rate(snapshot_data, template_schema)
    if not retrieved_hits or (not anchors and not involves_rate):
        return retrieved_hits

    def _priority_key(item: tuple[int, Any]) -> tuple[int, int, int]:
        idx, hit = item
        payload = getattr(hit, "payload", None) or {}
        is_anchor = normalize_document_number(payload.get("document_number")) in anchors
        text = " ".join(str(payload.get(k) or "") for k in ("article", "clause", "text_content")).lower()
        has_rate = involves_rate and bool(parse_rate_schedule(text).rates)
        return (0 if is_anchor else 1, 0 if has_rate else 1, idx)

    return [hit for _, hit in sorted(enumerate(retrieved_hits), key=_priority_key)]


def _synthesize_snapshot_narrative(snapshot_data: dict, template_schema: Any) -> str:
    """Build a deterministic Vietnamese explanation strictly from user-provided snapshot values."""
    label_map = {
        str(f.get("id") or f.get("name") or f.get("key") or "").strip(): str(f.get("label") or f.get("title") or "").strip()
        for f in extract_template_fields(template_schema)
        if (f.get("id") or f.get("name") or f.get("key")) and (f.get("label") or f.get("title"))
    }
    lines = ["Bản nháp thuyết minh được tổng hợp từ dữ liệu đầu vào đã xác nhận của người nộp thuế:"]
    for key, val in snapshot_data.items():
        if not is_non_empty_value(val):
            continue
        display_label = label_map.get(str(key), str(key))
        val_text = val.strip() if isinstance(val, str) else json.dumps(val, ensure_ascii=False)
        lines.append(f"- {display_label}: {val_text}.")
    return "\n".join(lines)
