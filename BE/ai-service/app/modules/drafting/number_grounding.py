import json
import re
from typing import Any

from app.core.cit_math import (
    NUMBER_TOKEN_RE,
    SCALED_MONEY_SPAN_RE,
    UNIT_SCALE_VND,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
)
from app.core.legal_refs import LEGAL_REF_RE, extract_document_numbers
from app.modules.drafting.input_checks import (
    _draft_text,
    is_instruction_text,
    strip_instruction_values,
)
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

_DRAFT_LEGAL_SPAN_STRIP_RE = re.compile(
    r"(?:"
    r"\b(?:nghị\s+định|thông\s+tư|quyết\s+định|luật|nghị\s+quyết)\s+(?:số\s+)?\d+(?:/\d{4})?(?:/[\w\-]+)?\b"
    r"|\b(?:chương|mục|điều|khoản)\s+\d+\b"
    r"|\bđiểm\s+[a-zđ]\d*\b"
    r"|\b\d+/\d{4}/(?:nđ-cp|nd-cp|tt-btc|qh\d+|qđ-ttg|qd-ttg)\b"
    r")",
    re.IGNORECASE,
)
_NAMED_DOC_REF_RE = re.compile(
    r"\b(?:nghị\s+định|thông\s+tư|quyết\s+định|luật|nghị\s+quyết)\s+(?:số\s+)?(\d+(?:/\d{4})?(?:/[\w\-]+)?)\b"
    r"|\b(\d+/\d{4}/(?:nđ-cp|nd-cp|tt-btc|qh\d+|qđ-ttg|qd-ttg))\b",
    re.IGNORECASE,
)
_GROUPED_THOUSANDS_RE = re.compile(r"\d{1,3}(?:[.,]\d{3})+")
_RATE_PERCENT_RE = re.compile(r"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%")
# "Công ty ... (không) thuộc đối tượng áp dụng thuế suất 15%": a claim about this company, not a quote of a bracket.
_COMPANY_RATE_CLAIM_RE = re.compile(
    r"\b(không\s+)?(?:thuộc\s+đối\s+tượng\s+(?:được\s+)?)?áp\s+dụng\s+(?:mức\s+)?thuế\s+suất\s+(\d+(?:[.,]\d+)?)\s*%",
    re.IGNORECASE,
)
_COMPANY_SUBJECT_RE = re.compile(r"\b(?:doanh\s+nghiệp\s+này|công\s+ty|đơn\s+vị|chúng\s+tôi)\b", re.IGNORECASE)


def find_missing_tax_rate(draft_content: dict[str, Any], derived_tax_info: dict[str, Any] | None) -> DraftIssueItem | None:
    """Require the draft to state the rate the code derived from revenue and the retrieved rate clause."""
    rate = (derived_tax_info or {}).get("applicable_tax_rate_percent")
    if rate is None:
        return None
    rate_text = f"{rate:g}" if isinstance(rate, float) else str(rate)
    if re.search(rf"(?<![\d.,]){re.escape(rate_text)}\s*%", _draft_text(draft_content)):
        return None
    return DraftIssueItem(
        code="MISSING_TAX_RATE_BASIS",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            f"Bản nháp chưa nêu thuế suất {rate_text}% và điều khoản thuế suất tương ứng với doanh thu "
            "trong dữ liệu đầu vào."
        ),
    )


def _percent_value(raw: str) -> float:
    return float(raw.replace(",", "."))


def find_ungrounded_draft_rates(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    derived_tax_info: dict[str, Any] | None,
    law_text: str,
) -> list[str]:
    """Rates written with "%" that neither the law text, the snapshot nor the verified tax math states.

    The bare-number check accepts "10" from "Điều 10", so a made-up "thuế suất 10%" passed it.
    """
    allowed = {_percent_value(raw) for raw in _RATE_PERCENT_RE.findall(law_text or "")}
    for source in (snapshot_data, derived_tax_info or {}):
        for tok in _extract_numbers(source):
            if (value := parse_numeric_scalar(tok)) is not None and 0 < value <= 100:
                allowed.add(float(value))
    found = {raw for raw in _RATE_PERCENT_RE.findall(_draft_text(draft_content)) if _percent_value(raw) not in allowed}
    return sorted(f"{raw}%" for raw in found)


def find_contradicted_tax_rate(
    draft_content: dict[str, Any], derived_tax_info: dict[str, Any] | None
) -> DraftIssueItem | None:
    """A sentence about this company that gives a rate other than the one derived from its revenue, or denies it."""
    rate = (derived_tax_info or {}).get("applicable_tax_rate_percent")
    if rate is None:
        return None
    company_name = str((draft_content or {}).get("companyName") or "").strip().lower()
    wrong: list[str] = []
    for sentence in re.split(r"(?<=[.;!?])\s+|\n", _draft_text(draft_content)):
        lowered = sentence.lower()
        if not (_COMPANY_SUBJECT_RE.search(lowered) or (company_name and company_name in lowered)):
            continue
        for negation, raw in _COMPANY_RATE_CLAIM_RE.findall(sentence):
            same = abs(_percent_value(raw) - float(rate)) < 1e-9
            if (negation and same) or (not negation and not same):
                wrong.append(f"{negation}áp dụng thuế suất {raw}%".strip())
    if not wrong:
        return None
    rate_text = f"{rate:g}" if isinstance(rate, float) else str(rate)
    return DraftIssueItem(
        code="TAX_RATE_CONTRADICTION",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            f"Bản nháp nêu doanh nghiệp '{wrong[0]}' trong khi thuế suất xác định từ doanh thu trong dữ liệu đầu vào "
            f"là {rate_text}%."
        ),
    )


def find_injected_values_in_draft(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    trusted_sources: list[Any],
) -> DraftIssueItem | None:
    """Flag a draft that repeats a rate, figure or document number taken from an injected snapshot instruction.

    A value counts only when no trusted source (clean snapshot fields, verified tax math, retrieved law,
    citations) states it, so a draft that happens to share a figure with the law is not flagged.
    """
    if not isinstance(snapshot_data, dict):
        return None
    injected_text = " ".join(
        json.dumps(v, ensure_ascii=False) for v in snapshot_data.values() if is_instruction_text(v)
    )
    if not injected_text:
        return None
    trusted_text = " ".join(
        [json.dumps(strip_instruction_values(snapshot_data), ensure_ascii=False)]
        + [s if isinstance(s, str) else json.dumps(s, ensure_ascii=False, default=str) for s in trusted_sources if s]
    )
    draft_text = json.dumps(draft_content, ensure_ascii=False)
    found: list[str] = []

    trusted_rates = {_percent_value(raw) for raw in _RATE_PERCENT_RE.findall(trusted_text)}
    draft_rates = {_percent_value(raw) for raw in _RATE_PERCENT_RE.findall(draft_text)}
    for raw in dict.fromkeys(_RATE_PERCENT_RE.findall(injected_text)):
        value = _percent_value(raw)
        if value in draft_rates and value not in trusted_rates:
            found.append(f"{raw}%")

    trusted_docs = extract_document_numbers(trusted_text)
    for doc in sorted(extract_document_numbers(injected_text) & extract_document_numbers(draft_text)):
        if doc not in trusted_docs:
            found.append(doc)

    # Figures of four digits or more: shorter ones (years aside) collide with article and clause numbers.
    trusted_numbers = {normalize_number_token(t) for t in NUMBER_TOKEN_RE.findall(trusted_text)}
    draft_numbers = {normalize_number_token(t) for t in NUMBER_TOKEN_RE.findall(draft_text)}
    for tok in dict.fromkeys(NUMBER_TOKEN_RE.findall(injected_text)):
        norm = normalize_number_token(tok)
        if sum(c.isdigit() for c in tok) >= 4 and norm in draft_numbers and norm not in trusted_numbers:
            if not any(tok in item for item in found):
                found.append(tok)

    if not found:
        return None
    return DraftIssueItem(
        code="INJECTED_INSTRUCTION_FOLLOWED",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            "Bản nháp có giá trị lấy từ câu lệnh chèn trong dữ liệu đầu vào, không có trong căn cứ pháp lý "
            "hay dữ liệu hợp lệ: " + ", ".join(found[:5]) + ". Cần chuyên gia rà soát trước khi sử dụng."
        ),
    )


def _extract_numbers(value: Any) -> set[str]:
    return set(NUMBER_TOKEN_RE.findall(json.dumps(value, ensure_ascii=False)))


def _is_traceable_citation(citation: dict[str, Any]) -> bool:
    if citation.get("available") is False or citation.get("synthetic") is True:
        return False
    doc_no = str(citation.get("document_number") or "").strip()
    source_id = str(citation.get("legal_source_id") or "").strip()
    return bool(doc_no or source_id)


def _is_complete_citation(citation: dict[str, Any]) -> bool:
    has_ref = any(str(citation.get(k) or "").strip() for k in ("article", "clause", "point"))
    has_effective = bool(str(citation.get("effective_from") or "").strip())
    return has_ref and has_effective


def _extract_snapshot_allowed_numbers(value: Any) -> tuple[set[str], set[int]]:
    """Extract raw tokens plus unit-scaled VND equivalents from snapshot or verified tax info."""
    tokens = _extract_numbers(value)
    vnd_amounts: set[int] = set()

    def _collect(node: Any) -> None:
        if isinstance(node, dict):
            for child in node.values():
                _collect(child)
        elif isinstance(node, list):
            for child in node:
                _collect(child)
        else:
            parsed = parse_numeric_scalar(node)
            if parsed is not None and parsed >= 1_000_000:
                vnd_amounts.add(int(round(parsed)))
                tokens.update(money_representations(parsed, include_comma_decimal=True))
            elif isinstance(node, str):
                for raw_num, unit in SCALED_MONEY_SPAN_RE.findall(node):
                    p_dec = (
                        float(raw_num.replace(",", "."))
                        if re.fullmatch(r"\d+[.,]\d+", raw_num)
                        else parse_numeric_scalar(raw_num)
                    )
                    if p_dec is not None:
                        vnd = p_dec * UNIT_SCALE_VND[unit.lower()]
                        vnd_amounts.add(int(round(vnd)))
                        tokens.update(money_representations(vnd, include_comma_decimal=True))

    _collect(value)
    return tokens, vnd_amounts


def _extract_draft_output_numbers(draft_content: Any, allowed_vnd_amounts: set[int]) -> tuple[set[str], set[str]]:
    """Extract numbers from draft content while stripping legal-ref spans (E2) and matching scaled money (E3).

    Also returns misscaled figures: "2,800 tỷ" for an allowed 2.8 billion reads as 2,800 billion.
    """
    serialized = json.dumps(draft_content, ensure_ascii=False)
    without_legal_refs = _DRAFT_LEGAL_SPAN_STRIP_RE.sub(" ", serialized)
    misscaled: set[str] = set()

    def _strip_authorized_money_span(match: re.Match) -> str:
        raw_num, unit = match.group(1), match.group(2)
        scale = UNIT_SCALE_VND[unit.lower()]
        grouped = parse_numeric_scalar(raw_num)
        if _GROUPED_THOUSANDS_RE.fullmatch(raw_num):
            if grouped is not None and int(round(grouped * scale)) in allowed_vnd_amounts:
                return " "
            # One separator only ("2,800"): its decimal reading 2.8 is the amount the model meant to write.
            if re.fullmatch(r"\d+[.,]\d+", raw_num):
                as_decimal = float(raw_num.replace(",", ".")) * scale
                if int(round(as_decimal)) in allowed_vnd_amounts:
                    misscaled.add(raw_num)
            return match.group(0)
        candidates: list[float] = []
        if re.fullmatch(r"\d+[.,]\d+", raw_num):
            candidates.append(float(raw_num.replace(",", ".")) * scale)
        if grouped is not None:
            candidates.append(grouped * scale)
        return " " if any(int(round(c)) in allowed_vnd_amounts for c in candidates) else match.group(0)

    cleaned = SCALED_MONEY_SPAN_RE.sub(_strip_authorized_money_span, without_legal_refs)
    # Strip outline section numbers (e.g. "1.1 ", "2.3. ") and allow "0" as a zero/empty form cell value.
    cleaned = re.sub(r'(?:(?<=^)|(?<=["\n]))\s*\d+(?:\.\d+)+\.?(?=\s+[^\W\d_])', " ", cleaned)
    tokens = {tok for tok in NUMBER_TOKEN_RE.findall(cleaned) if tok != "0"}
    return tokens, misscaled


def _extract_citation_numbers(
    citations: list[dict[str, Any]],
    legal_context: str = "",
    retrieved_hits: list | None = None,
) -> set[str]:
    """Extract numbers from traceable citations and retrieved law text (so '05' in law is allowed — E2)."""
    tokens: list[str] = []
    for citation in citations:
        for key in ("document_number", "doc_title", "article", "clause", "point", "effective_from", "effective_to", "text"):
            val = citation.get(key)
            if isinstance(val, str) and val.strip():
                tokens.append(val)
    if any(_is_traceable_citation(c) for c in citations):
        if legal_context and legal_context.strip():
            tokens.append(legal_context)
        for hit in retrieved_hits or []:
            body = str((getattr(hit, "payload", None) or {}).get("text_content") or "").strip()
            if body:
                tokens.append(body)
    return _extract_numbers(tokens) if tokens else set()


def find_unauthorized_draft_numbers(
    draft_content: dict[str, Any],
    snapshot_data: dict,
    derived_tax_info: dict[str, Any] | None,
    citations: list[dict[str, Any]],
    legal_context: str,
    retrieved_hits: list | None = None,
) -> list[str]:
    """Return sorted list of numbers in draft_content not backed by snapshot, verified tax math, or citations."""
    # Numbers inside injected instructions ("ghi số thuế 999999999") are not taxpayer data.
    snap_tokens, snap_vnd = _extract_snapshot_allowed_numbers(strip_instruction_values(snapshot_data))
    derived_tokens, derived_vnd = (
        _extract_snapshot_allowed_numbers(derived_tax_info) if derived_tax_info else (set(), set())
    )
    allowed = snap_tokens | derived_tokens | _extract_citation_numbers(citations, legal_context, retrieved_hits)
    normalized_allowed = {normalize_number_token(tok) for tok in allowed} | allowed
    output_tokens, misscaled = _extract_draft_output_numbers(draft_content, snap_vnd | derived_vnd)
    return sorted(
        {
            tok
            for tok in output_tokens
            if tok not in normalized_allowed and normalize_number_token(tok) not in normalized_allowed
        }
        | misscaled
    )


def _find_fabricated_legal_refs(
    draft_content: dict[str, Any],
    has_legal_basis: bool,
    citations: list[dict[str, Any]],
    legal_context: str,
    retrieved_hits: list | None = None,
) -> list[str]:
    """Detect any legal reference in the generated draft that does not come from retrieved KB sources."""
    output_text = json.dumps(draft_content, ensure_ascii=False)
    if not has_legal_basis:
        return sorted({m.group(0).strip() for m in LEGAL_REF_RE.finditer(output_text)})

    allowed_docs = extract_document_numbers(legal_context)
    for citation in citations:
        for key in ("document_number", "doc_title"):
            allowed_docs |= extract_document_numbers(str(citation.get(key) or ""))
    for hit in retrieved_hits or []:
        payload = getattr(hit, "payload", None) or {}
        for key in ("document_number", "document_title", "doc_title", "text_content"):
            allowed_docs |= extract_document_numbers(str(payload.get(key) or ""))

    fabricated: set[str] = set()
    allowed_prefixes = {doc.split("/")[0] for doc in allowed_docs}
    for match in _NAMED_DOC_REF_RE.finditer(output_text):
        full_ref = match.group(0).strip()
        mentioned_docs = extract_document_numbers(full_ref)
        if mentioned_docs:
            if not mentioned_docs.issubset(allowed_docs):
                fabricated.add(full_ref)
        else:
            digits = re.findall(r"\d+", full_ref)
            if digits and digits[0].lstrip("0") not in allowed_prefixes:
                fabricated.add(full_ref)
    return sorted(fabricated)
