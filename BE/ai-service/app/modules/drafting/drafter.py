import hashlib
import json
import logging
import re
import time
from typing import Any

from app.core.cit_math import NUMBER_TOKEN_RE, normalize_number_token, parse_numeric_scalar
from app.core.debug_trace import record_attempt, record_verdict
from app.core.legal_params import parse_rate_schedule
from app.core.models import draft_llm_model as llm_model
from app.modules.drafting.calculation_note import build_calculation_note
from app.modules.drafting.draft_json import parse_draft_reply
from app.modules.drafting.prompts import NO_APPROVED_LEGAL_BASIS_NOTE, build_draft_prompt
from app.modules.drafting.tax_calculator import (
    ASSESSABLE_INCOME_KEYS,
    EXPENSE_AMOUNT_KEYS,
    PROFIT_BEFORE_TAX_KEYS,
    REVENUE_KEYS,
    TAX_AMOUNT_KEYS,
    TAX_RATE_KEYS,
    TAXABLE_INCOME_KEYS,
    AI_NARRATIVE,
    COMPUTED,
    LEGAL_BASIS,
    USER_INPUT,
    canonical_key,
    derive_cit_calculation,
    draft_involves_tax_rate,
    extract_template_fields,
    field_lookup_key,
    is_legal_basis_field,
    is_non_empty_value,
    lookup_field_value,
    lookup_numeric_by_keys,
    with_role_keys,
)
from app.modules.drafting.validators import (
    deductibility_reversed,
    deductibility_reversed_issue,
    evaluate_draft_issues,
    find_contradicted_tax_rate,
    find_injected_values_in_draft,
    find_input_contradictions,
    find_missing_tax_rate,
    find_ungrounded_article_refs,
    find_unauthorized_draft_numbers,
    find_ungrounded_draft_rates,
    instruction_in_snapshot_issue,
    is_instruction_text,
    off_topic_expense,
    off_topic_expense_issue,
    remove_ungrounded_article_refs,
    strip_instruction_values,
    ungrounded_article_refs_issue,
)
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

logger = logging.getLogger(__name__)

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
    return lookup_numeric_by_keys(snapshot_data, REVENUE_KEYS)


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
        if fkey and field_lookup_key(field) in TAX_AMOUNT_KEYS:
            seen_keys.add(fkey)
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


def normalize_document_number(value: Any) -> str:
    """Document numbers compared without case or spaces ("80/2021/TT-BTC" == "80/2021/tt-btc ")."""
    return re.sub(r"\s+", "", str(value or "")).lower()


_NARRATIVE_KEYS = ("noi_dung_giai_trinh", "can_cu_phap_ly")
_INVALID_JSON_NOTE = (
    "bản nháp trước không phải JSON hợp lệ. Chỉ trả về đúng một đối tượng JSON hợp lệ theo Cấu trúc mẫu biểu (Template), "
    "không kèm chữ nào ngoài JSON."
)
_TRUNCATED_JSON_NOTE = (
    "bản nháp trước quá dài nên bị cắt giữa chừng. Trả về JSON ngắn gọn: chỉ các trường có trong Cấu trúc mẫu biểu (Template) "
    "và Input Snapshot, không chép lại các dòng chỉ tiêu của mẫu tờ khai, nội dung giải trình tối đa 5 câu."
)
_AI_DRAFT_UNAVAILABLE = DraftIssueItem(
    code="AI_DRAFT_UNAVAILABLE",
    type="GROUNDING_ISSUE",
    severity=DraftIssueSeverity.BLOCKING,
    description=(
        "AI không tạo được nội dung bản nháp hợp lệ sau khi thử lại; bản nháp chỉ gồm dữ liệu đầu vào. "
        "Vui lòng tạo lại bản nháp hoặc chuyển Chuyên gia soạn."
    ),
)
_AI_DRAFT_TRUNCATED = DraftIssueItem(
    code="AI_DRAFT_TRUNCATED",
    type="TEMPLATE_COMPLETENESS",
    severity=DraftIssueSeverity.WARNING,
    description="Bản nháp của AI bị cắt giữa chừng; chỉ giữ các trường đã viết đầy đủ. Kiểm tra các trường còn trống.",
)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.;!?])\s+")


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


class DocumentDrafter:
    @staticmethod
    def generate_draft(
        snapshot_data: dict,
        template_schema: Any,
        legal_context: str,
        citations: list[dict[str, Any]] | None = None,
        retrieved_hits: list | None = None,
        template_context: Any = None,
    ) -> dict:
        resolved_citations = citations or []
        raw_snapshot = snapshot_data if isinstance(snapshot_data, dict) else {}
        # The model never sees snapshot values that carry injected instructions.
        snapshot_data = strip_instruction_values(raw_snapshot)
        has_legal_basis = bool(legal_context and legal_context.strip()) and len(resolved_citations) > 0
        # Figures are looked up by declared role first; the prompt still gets the snapshot as the user sent it
        figures = with_role_keys(snapshot_data, template_schema)
        derived_tax_info = (
            derive_cit_calculation(figures, legal_context, retrieved_hits)
            if has_legal_basis
            else {}
        )

        law_text = " ".join(
            [legal_context or ""]
            + [str((getattr(hit, "payload", None) or {}).get("text_content") or "") for hit in retrieved_hits or []]
        )
        retry_note: str | None = None
        off_topic: str | None = None
        rate_issue: DraftIssueItem | None = None
        draft_content: dict | None = None
        unauthorized: list[str] = []
        tax_issues: list[DraftIssueItem] = []
        output_issue: DraftIssueItem | None = None
        truncated_reply: dict | None = None
        for attempt in range(2):
            prompt = build_draft_prompt(
                snapshot_data=snapshot_data,
                template_schema=template_schema,
                legal_context=legal_context,
                derived_tax_info=derived_tax_info or None,
                retry_note=retry_note,
                template_context=template_context,
            )
            llm_started = time.perf_counter()
            res = llm_model.invoke(prompt)
            record_attempt(
                attempt + 1, str(res.content or ""), (time.perf_counter() - llm_started) * 1000, retry_note=retry_note
            )
            reply = parse_draft_reply(res.content)
            raw_draft_content = reply.content
            if raw_draft_content is None or reply.truncated:
                record_verdict(
                    attempt + 1,
                    "truncated_json" if reply.truncated else "invalid_json",
                    "Draft was cut off" if reply.truncated else "Draft was not valid JSON",
                )
                if reply.truncated:
                    truncated_reply = raw_draft_content
                if draft_content is not None:
                    # An invalid redraft must not fail the request; the first draft keeps its flags.
                    logger.info("Redraft was not valid JSON; keeping the first draft")
                    break
                if attempt == 0:
                    # A malformed or cut-off first reply gets one more try instead of a 502.
                    logger.info("Draft was not valid JSON (truncated=%s); drafting again", reply.truncated)
                    retry_note = _TRUNCATED_JSON_NOTE if reply.truncated else _INVALID_JSON_NOTE
                    continue
                if truncated_reply is None:
                    # The model repeats itself at temperature 0: flag the draft rather than fail with 502.
                    logger.warning("Draft was not valid JSON after retrying; returning the snapshot only")
                    output_issue = _AI_DRAFT_UNAVAILABLE
                    break
                logger.info("Draft was cut off after retrying; keeping its complete fields")
                raw_draft_content = truncated_reply
                output_issue = _AI_DRAFT_TRUNCATED

            draft_content, tax_issues = _enrich_draft_content(
                draft_content=raw_draft_content,
                snapshot_data=raw_snapshot,
                template_schema=template_schema,
                has_legal_basis=has_legal_basis,
                derived_tax_info=derived_tax_info or None,
                citations=resolved_citations,
            )

            # Fields dropped as outside the template still count: an invented figure keeps the draft flagged.
            dropped = {
                k: v for k, v in raw_draft_content.items() if k not in draft_content and k not in raw_snapshot
            }
            unauthorized = find_unauthorized_draft_numbers(
                draft_content={**dropped, **draft_content},
                snapshot_data=snapshot_data,
                derived_tax_info=derived_tax_info or None,
                citations=resolved_citations,
                legal_context=legal_context,
                retrieved_hits=retrieved_hits,
            )
            # A "%" rate needs a source of its own: the bare number may come from "Điều 10".
            for rate in find_ungrounded_draft_rates(draft_content, snapshot_data, derived_tax_info or None, law_text):
                if rate not in unauthorized:
                    unauthorized.append(rate)
            off_topic = off_topic_expense(draft_content, snapshot_data)
            rate_issue = find_contradicted_tax_rate(draft_content, derived_tax_info or None)
            reversed_claim = deductibility_reversed(draft_content, template_schema)
            ungrounded_refs = find_ungrounded_article_refs(
                draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
            )
            for code, reason in (
                ("unauthorized_numbers", ", ".join(unauthorized) if unauthorized else None),
                ("off_topic_expense", off_topic),
                ("contradicted_tax_rate", rate_issue.description if rate_issue is not None else None),
                ("deductibility_reversed", "asks for a non-deductible expense to be deducted" if reversed_claim else None),
                ("ungrounded_article_refs", "; ".join(ungrounded_refs) if ungrounded_refs else None),
            ):
                record_verdict(attempt + 1, code, reason, passed=not reason)
            if (
                not unauthorized and not off_topic and rate_issue is None and not reversed_claim and not ungrounded_refs
            ) or attempt == 1:
                break
            notes: list[str] = []
            if unauthorized:
                # The model can copy a sample tax code or revenue from an example in the law text.
                logger.info("Draft has numbers outside the snapshot %s; drafting again", unauthorized)
                # Numbers from injected snapshot instructions never reach the prompt.
                raw_text = json.dumps(raw_snapshot, ensure_ascii=False)
                listed = [num for num in unauthorized if num not in raw_text]
                notes.append(
                    "bản nháp trước có số liệu không có trong Input Snapshot"
                    + (": " + ", ".join(listed) if listed else "")
                    + ". Bỏ các số này; tên, mã số thuế và số liệu của doanh nghiệp chỉ lấy từ Input Snapshot."
                )
            if off_topic:
                # A draft can drift to a different topic than the expense in the snapshot.
                logger.info("Draft does not explain the snapshot expense; drafting again")
                notes.append(
                    f"bản nháp trước không giải trình khoản chi trong Input Snapshot: '{off_topic}'. "
                    "Nội dung giải trình và căn cứ pháp lý phải nói đúng về khoản chi này, "
                    "chỉ dùng đoạn luật quy định về khoản chi đó."
                )
            if rate_issue is not None:
                logger.info("Draft states a tax rate that contradicts the derived rate; drafting again")
                notes.append(
                    "bản nháp trước nêu sai thuế suất của doanh nghiệp. Thuế suất áp dụng là "
                    f"{derived_tax_info.get('applicable_tax_rate_percent')}% theo doanh thu trong Input Snapshot; "
                    "chỉ nêu thuế suất này cho doanh nghiệp."
                )
            if reversed_claim:
                logger.info("Draft asks for a non-deductible expense to be deducted; drafting again")
                notes.append(
                    "bản nháp trước đề nghị hoặc kết luận khoản chi được trừ. Khoản chi trong Input Snapshot là "
                    "chi phí KHÔNG được trừ: công văn giải trình vì sao khoản này không được trừ, không xin được trừ."
                )
            if ungrounded_refs:
                logger.info("Draft cites articles no retrieved passage supports %s; drafting again", ungrounded_refs)
                notes.append(
                    "bản nháp trước dẫn điều, khoản không có trong Căn cứ pháp lý được cung cấp: "
                    + "; ".join(ungrounded_refs)
                    + ". Chỉ dẫn đúng điều, khoản, điểm của các đoạn luật được cung cấp."
                )
            retry_note = " ".join(notes)
        if draft_content is None:
            draft_content = {
                **snapshot_data,
                "noi_dung_giai_trinh": _synthesize_snapshot_narrative(snapshot_data, template_schema),
                "can_cu_phap_ly": NO_APPROVED_LEGAL_BASIS_NOTE,
            }
        # Checked before flagged sentences are removed, so a followed injection stays reported.
        injected_issue = find_injected_values_in_draft(
            draft_content, raw_snapshot, [law_text, derived_tax_info, resolved_citations]
        )
        if unauthorized:
            # Redrafting did not remove them: drop the sentences rather than show invented figures.
            # The numbers stay reported, so the draft remains blocked until a reviewer checks it.
            draft_content, removed = remove_sentences_with_numbers(draft_content, raw_snapshot, unauthorized)
            if removed:
                for key in _NARRATIVE_KEYS:
                    if key in draft_content and not str(draft_content[key] or "").strip():
                        draft_content[key] = (
                            _synthesize_snapshot_narrative(snapshot_data, template_schema)
                            if key == "noi_dung_giai_trinh"
                            else NO_APPROVED_LEGAL_BASIS_NOTE
                        )
        ungrounded_refs = find_ungrounded_article_refs(
            draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
        )
        if ungrounded_refs:
            # The citation stays reported, so the draft remains blocked until a reviewer checks it.
            draft_content, _ = remove_ungrounded_article_refs(
                draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
            )
            _refill_emptied_narrative(draft_content, snapshot_data, template_schema, resolved_citations)
        revenue_vnd = lookup_numeric_by_keys(figures, REVENUE_KEYS)
        calculation = build_calculation_note(
            snapshot_data,
            template_schema,
            derived_tax_info or None,
            _rate_clause(resolved_citations, retrieved_hits, derived_tax_info),
            revenue_vnd,
        )
        if calculation:
            narrative = str(draft_content.get("noi_dung_giai_trinh") or "").strip()
            draft_content["noi_dung_giai_trinh"] = calculation + (f"\n\n{narrative}" if narrative else "")
        check_issues = find_input_contradictions(
            draft_content,
            snapshot_data,
            revenue_vnd=revenue_vnd,
            expense_vnd=lookup_numeric_by_keys(figures, EXPENSE_AMOUNT_KEYS),
            law_text=law_text,
        )
        for extra in (
            find_missing_tax_rate(draft_content, derived_tax_info or None),
            rate_issue,
            instruction_in_snapshot_issue(raw_snapshot),
            injected_issue,
            output_issue,
            off_topic_expense_issue(off_topic) if off_topic else None,
            deductibility_reversed_issue() if deductibility_reversed(draft_content, template_schema) else None,
            ungrounded_article_refs_issue(ungrounded_refs) if ungrounded_refs else None,
        ):
            if extra is not None:
                check_issues.append(extra)
        issues = tax_issues + check_issues + evaluate_draft_issues(
            template_schema=template_schema,
            legal_context=legal_context,
            draft_content=draft_content,
            unauthorized_numbers=unauthorized,
            citations=resolved_citations,
            retrieved_hits=retrieved_hits,
        )
        content_hash = hashlib.sha256(
            json.dumps(draft_content, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        ).hexdigest()

        return {
            "content": draft_content,
            "content_hash": content_hash,
            "has_unauthorized_numbers": len(unauthorized) > 0,
            "unauthorized_numbers": unauthorized,
            "has_grounding_issues": any(i.type == "GROUNDING_ISSUE" for i in issues),
            "issues": issues,
        }
