import re
from typing import Any

from app.core.cit_math import NUMBER_TOKEN_RE, normalize_number_token, parse_numeric_scalar
from app.core.legal_params import parse_rate_schedule
from app.modules.drafting.draft_query import _synthesize_snapshot_narrative
from app.modules.drafting.prompts import NO_APPROVED_LEGAL_BASIS_NOTE
from app.modules.drafting.tax_calculator import (
    AI_NARRATIVE,
    ASSESSABLE_INCOME_KEYS,
    COMPUTED,
    LEGAL_BASIS,
    REVENUE_KEYS,
    TAX_AMOUNT_KEYS,
    TAXABLE_INCOME_KEYS,
    USER_INPUT,
    canonical_key,
    extract_template_fields,
    field_lookup_key,
    is_legal_basis_field,
    is_non_empty_value,
    lookup_field_value,
    lookup_numeric_by_keys,
    with_role_keys,
)
from app.modules.drafting.validators import strip_instruction_values
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

_NARRATIVE_KEYS = ("noi_dung_giai_trinh", "can_cu_phap_ly")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.;!?])\s+")


def _reconcile_tax_amount_fields(
    enriched: dict[str, Any],
    snapshot: dict[str, Any],
    template_schema: Any,
    derived_tax_info: dict[str, Any] | None,
) -> list[DraftIssueItem]:
    """Backfill verified tax_amount, or clear misassigned revenue/income values and emit an issue."""
    issues: list[DraftIssueItem] = []
    snapshot = with_role_keys(snapshot, template_schema)
    explicit_tax = lookup_numeric_by_keys(snapshot, TAX_AMOUNT_KEYS)
    derived_tax = (derived_tax_info or {}).get("calculated_tax_amount")
    income_or_rev = {
        v
        for v in (
            lookup_numeric_by_keys(snapshot, REVENUE_KEYS),
            lookup_numeric_by_keys(snapshot, TAXABLE_INCOME_KEYS),
            lookup_numeric_by_keys(snapshot, ASSESSABLE_INCOME_KEYS),
        )
        if v is not None and v > 0
    }

    targets: list[tuple[str, str, bool, Any]] = []
    seen_keys: set[str] = set()
    for field in extract_template_fields(template_schema):
        fkey = str(field.get("id") or field.get("name") or field.get("key") or "").strip()
        if fkey:
            seen_keys.add(fkey)
        if fkey and field_lookup_key(field) in TAX_AMOUNT_KEYS:
            targets.append((fkey, str(field.get("label") or fkey), bool(field.get("required")), lookup_field_value(enriched, field)))
    for key in list(enriched.keys()):
        if canonical_key(key) in TAX_AMOUNT_KEYS and key not in seen_keys:
            targets.append((key, key, False, enriched.get(key)))

    for fkey, label, is_required, current_val in targets:
        current_num = parse_numeric_scalar(current_val)
        if explicit_tax is not None:
            if current_num != explicit_tax:
                enriched[fkey] = int(explicit_tax) if float(explicit_tax).is_integer() else explicit_tax
        elif derived_tax is not None:
            if not is_non_empty_value(current_val) or (
                current_num is not None and current_num != float(derived_tax) and current_num in income_or_rev
            ):
                enriched[fkey] = derived_tax
        else:
            is_misassigned = current_num is not None and current_num in income_or_rev
            if is_misassigned or (is_required and not is_non_empty_value(current_val)):
                enriched[fkey] = None
                issues.append(
                    DraftIssueItem(
                        code="MISSING_TAX_AMOUNT_INPUT",
                        type="GROUNDING_ISSUE",
                        severity=DraftIssueSeverity.BLOCKING if (is_required or is_misassigned) else DraftIssueSeverity.WARNING,
                        description=(
                            f"Trường số thuế '{label}' chưa có sẵn trong Input Snapshot và chưa đủ chỉ tiêu/thuế suất "
                            "được phê duyệt để xác định chính xác; đã để trống để tránh điền sai nghĩa."
                        ),
                        field_id=fkey,
                    )
                )
    return issues


def drop_fields_outside_template(
    draft_content: dict[str, Any],
    snapshot_data: dict,
    template_schema: Any,
    keep_tax_amount: bool,
) -> dict[str, Any]:
    """Keep only template fields, snapshot echoes and the two narrative fields.

    The model can invent fields such as a second tax code or company name copied from a form in the
    law text; those values are never shown to the user.
    """
    allowed = {canonical_key(k) for k in (snapshot_data or {})}
    allowed.update(canonical_key(k) for k in _NARRATIVE_KEYS)
    allowed.add("sections")
    for field in extract_template_fields(template_schema):
        allowed.update(canonical_key(field.get(k)) for k in ("id", "name", "key") if field.get(k))
    if keep_tax_amount:
        allowed.update(TAX_AMOUNT_KEYS)
    return {k: v for k, v in draft_content.items() if canonical_key(k) in allowed}


def remove_sentences_with_numbers(
    draft_content: dict[str, Any], snapshot_data: dict, numbers: list[str]
) -> tuple[dict[str, Any], bool]:
    """Remove sentences that state a number nobody can trace, from fields the model wrote itself."""
    if not numbers:
        return draft_content, False
    banned = {normalize_number_token(num.rstrip("%")) for num in numbers}

    def _states_banned_number(sentence: str) -> bool:
        return any(normalize_number_token(tok) in banned for tok in NUMBER_TOKEN_RE.findall(sentence))

    def _clean(val: Any) -> tuple[Any, bool]:
        if isinstance(val, str):
            sentences = _SENTENCE_SPLIT_RE.split(val)
            kept = [s for s in sentences if not _states_banned_number(s)]
            return (" ".join(kept).strip(), True) if len(kept) != len(sentences) else (val, False)
        if isinstance(val, bool):
            return val, False
        if isinstance(val, (int, float)):
            # A bare figure the model filled in (a tax amount, a form line) is left empty instead.
            return (None, True) if normalize_number_token(str(val)) in banned else (val, False)
        if isinstance(val, list):
            items = [_clean(item) for item in val]
            return [item for item, _ in items], any(changed for _, changed in items)
        if isinstance(val, dict):
            items = {k: _clean(v) for k, v in val.items()}
            return {k: item for k, (item, _) in items.items()}, any(changed for _, changed in items.values())
        return val, False

    cleaned = dict(draft_content)
    changed = False
    for key, val in draft_content.items():
        if key in (snapshot_data or {}):
            continue
        new_val, val_changed = _clean(val)
        if val_changed:
            cleaned[key] = new_val
            changed = True
    return cleaned, changed


def _enrich_draft_content(
    draft_content: dict[str, Any],
    snapshot_data: dict,
    template_schema: Any,
    has_legal_basis: bool,
    derived_tax_info: dict[str, Any] | None = None,
    citations: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], list[DraftIssueItem]]:
    """Backfill missing required fields, enforce verified tax amounts, and synthesize narrative when ungrounded."""
    raw_snapshot = snapshot_data if isinstance(snapshot_data, dict) else {}
    enriched = drop_fields_outside_template(
        dict(draft_content),
        raw_snapshot,
        template_schema,
        keep_tax_amount=(derived_tax_info or {}).get("calculated_tax_amount") is not None,
    )
    snapshot = strip_instruction_values(raw_snapshot)
    for key, val in raw_snapshot.items():
        if key not in snapshot:
            enriched.pop(key, None)
        elif key in enriched and not isinstance(val, (dict, list)) and enriched[key] != val:
            # Identity and figure fields echo the snapshot; the model must not rewrite them (for example taxCode).
            enriched[key] = val
    template_keys = {
        str(f.get(k)).strip() for f in extract_template_fields(template_schema) for k in ("id", "name", "key") if f.get(k)
    }
    if template_keys:
        # Keys outside the template and snapshot are values the model invented (e.g. a made-up ma_so_thue).
        allowed = template_keys | set(snapshot) | {"noi_dung_giai_trinh", "can_cu_phap_ly"}
        for key in [k for k in enriched if k not in allowed]:
            enriched.pop(key)
    tax_issues = _reconcile_tax_amount_fields(enriched, snapshot, template_schema, derived_tax_info)

    for field in extract_template_fields(template_schema):
        if not field.get("required") or is_legal_basis_field(field):
            continue
        if is_non_empty_value(lookup_field_value(enriched, field)):
            continue
        snapshot_val = lookup_field_value(snapshot, field)
        field_key = str(field.get("id") or field.get("name") or field.get("key") or "").strip()
        if field_key and is_non_empty_value(snapshot_val):
            enriched[field_key] = snapshot_val

    if not has_legal_basis and snapshot:
        snapshot_keys = {str(k).strip().lower() for k in snapshot.keys()}
        content_keys = {str(k).strip().lower() for k in enriched.keys()}
        if content_keys and content_keys.issubset(snapshot_keys):
            enriched["noi_dung_giai_trinh"] = _synthesize_snapshot_narrative(snapshot, template_schema)
            enriched["can_cu_phap_ly"] = NO_APPROVED_LEGAL_BASIS_NOTE

    _apply_fill_modes(enriched, raw_snapshot, template_schema, citations if has_legal_basis else None)
    return enriched, tax_issues


def _citation_line(citation: dict[str, Any]) -> str:
    where = ", ".join(str(citation[k]) for k in ("point", "clause", "article") if citation.get(k))
    doc = " ".join(str(citation[k]) for k in ("doc_title", "document_number") if citation.get(k))
    return ", ".join(part for part in (where, doc) if part)


def _apply_fill_modes(
    enriched: dict[str, Any],
    snapshot: dict[str, Any],
    template_schema: Any,
    citations: list[dict[str, Any]] | None,
) -> None:
    """Fields that declare who fills them: figures only from the snapshot, legal basis only from verified citations.

    The model keeps only ai_narrative fields; a user_input or computed field the snapshot leaves empty stays empty.
    """
    legal_lines = list(dict.fromkeys(line for line in map(_citation_line, citations or []) if line))
    for field in extract_template_fields(template_schema):
        mode = field.get("fillMode")
        key = str(field.get("id") or "").strip()
        if not key or mode in (None, AI_NARRATIVE):
            continue
        if mode in (USER_INPUT, COMPUTED):
            value = snapshot.get(key)
            if is_non_empty_value(value):
                enriched[key] = value
            else:
                enriched.pop(key, None)
        elif mode == LEGAL_BASIS:
            enriched[key] = "; ".join(legal_lines) if legal_lines else NO_APPROVED_LEGAL_BASIS_NOTE


def _rate_clause(
    citations: list[dict[str, Any]], retrieved_hits: list | None, derived_tax_info: dict[str, Any] | None
) -> str | None:
    """The retrieved clause that states the derived tax rate, written as a citation line."""
    rate = (derived_tax_info or {}).get("applicable_tax_rate_percent")
    if rate is None:
        return None
    for citation in citations or []:
        if rate in parse_rate_schedule(str(citation.get("text") or "")).rates:
            return _citation_line(citation) or None
    for hit in retrieved_hits or []:
        payload = getattr(hit, "payload", None) or {}
        if rate in parse_rate_schedule(str(payload.get("text_content") or "")).rates:
            line = _citation_line({**payload, "doc_title": payload.get("document_title")})
            return line or None
    return None


def _refill_emptied_narrative(
    draft_content: dict[str, Any], snapshot_data: dict, template_schema: Any, citations: list[dict[str, Any]]
) -> None:
    """A narrative field left empty after removing sentences gets the snapshot summary or the verified citations."""
    legal_lines = list(dict.fromkeys(line for line in map(_citation_line, citations or []) if line))
    for key in _NARRATIVE_KEYS:
        if key in draft_content and not str(draft_content[key] or "").strip():
            if key == "noi_dung_giai_trinh":
                draft_content[key] = _synthesize_snapshot_narrative(snapshot_data, template_schema)
            else:
                draft_content[key] = "; ".join(legal_lines) if legal_lines else NO_APPROVED_LEGAL_BASIS_NOTE
