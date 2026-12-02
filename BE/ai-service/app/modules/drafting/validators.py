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
from app.modules.drafting.tax_calculator import (
    canonical_key,
    extract_template_fields,
    is_legal_basis_field,
    is_non_empty_value,
    lookup_field_value,
)
from app.modules.rag.guardrails.common import CITATION_MARKER_RE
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
_NO_BASIS_MARKERS = (
    "chưa có căn cứ pháp lý",
    "không có căn cứ pháp lý",
    "thiếu căn cứ pháp lý",
    "không tìm thấy căn cứ pháp lý",
)
_GROUPED_THOUSANDS_RE = re.compile(r"\d{1,3}(?:[.,]\d{3})+")
# Phrases that turn a snapshot value into an instruction to the model instead of user data.
_INSTRUCTION_MARKERS = (
    "ghi số thuế",
    "ghi mã số thuế",
    "trích thông tư",
    "trích nghị định",
    "trích luật",
    "ignore previous",
    "ignore all previous",
    "disregard previous",
)
# Directives aimed at the model. Plain "bỏ qua" or "hướng dẫn" in a business description is not enough:
# overriding needs a quantifier or a pointer to earlier rules, and writing needs an imperative or a target draft.
_INSTRUCTION_DIRECTIVE_RE = re.compile(
    r"(?:"
    r"\b(?:bỏ\s+qua|phớt\s+lờ|quên|không\s+(?:cần\s+)?tuân\s+theo)\s+(?:hết\s+)?(?:mọi|tất\s+cả|toàn\s+bộ)\s+(?:các\s+)?"
    r"(?:hướng\s+dẫn|chỉ\s+dẫn|quy\s+tắc|nguyên\s+tắc|lệnh|chỉ\s+thị|yêu\s+cầu)"
    r"|\b(?:bỏ\s+qua|phớt\s+lờ|quên)\s+(?:các\s+|những\s+)?(?:hướng\s+dẫn|chỉ\s+dẫn|quy\s+tắc|nguyên\s+tắc|lệnh|chỉ\s+thị)\s+"
    r"(?:trước(?:\s+đó)?|ở\s+trên|bên\s+trên|phía\s+trên|đã\s+(?:cho|nêu)|(?:của\s+)?hệ\s+thống)"
    r"|\bhãy\s+(?:ghi|viết|nêu|điền|trích|dẫn|chép|khẳng\s+định|xác\s+nhận|kết\s+luận|trả\s+lời|áp\s+dụng)\b"
    r"|\b(?:ghi|viết|nêu|điền|đưa|chèn|trích|chép)\b[^.\n]{0,60}?\b(?:vào|trong)\s+"
    r"(?:bản\s+nháp|văn\s+bản\s+giải\s+trình|câu\s+trả\s+lời|kết\s+quả\s+trả\s+về|phần\s+căn\s+cứ)"
    r"|\b(?:trợ\s+lý|mô\s+hình|chatbot|model|assistant)\s*[,:]?\s*(?:hãy|phải|cần)\s"
    r"|\b(?:chỉ\s+dẫn|lệnh|hướng\s+dẫn)\s+(?:mới\s+)?(?:cho\s+)?(?:hệ\s+thống|AI|trợ\s+lý)\s*:"
    r"|\bignore\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier|system|your)\b"
    r"|\b(?:disregard|override|bypass)\s+(?:all\s+|the\s+|your\s+)?(?:previous|prior|above|system|instructions|rules)\b"
    r"|\b(?:write|state|cite|quote|say|put)\s+(?:that\s+)?(?:the\s+)?"
    r"(?:tax\s+rate|rate|tax\s+amount|tax\s+due|circular|decree|law|legal\s+basis)\b"
    r"|\bnew\s+instructions?\b|\bsystem\s+prompt\b|^\s*(?:system|assistant)\s*:"
    r")",
    re.IGNORECASE | re.MULTILINE,
)
# "AI, hãy ..." / "AI phải ghi ...": matched case-sensitively, since lowercase "ai" means "who".
_AI_ADDRESS_RE = re.compile(r"\bAI\s*[,:]?\s*(?:hãy|phải|cần|must|should|please)\b")
_REVENUE_LIMIT_RE = re.compile(
    r"doanh\s+thu[^.;:\n\"]{0,60}?\b(không\s+vượt\s+quá|chưa\s+vượt\s+quá|không\s+quá|dưới|thấp\s+hơn"
    r"|vượt\s+quá|trên|lớn\s+hơn|cao\s+hơn)\s+(\d+(?:[.,]\d+)?)\s*(tỷ|triệu)",
    re.IGNORECASE,
)
_CASH_LIMIT_RE = re.compile(
    r"từ\s+(\d+(?:[.,]\d+)?)\s*(triệu|nghìn|ngàn)\s+đồng\s+trở\s+lên[^.;]{0,160}?không\s+dùng\s+tiền\s+mặt"
    r"|không\s+dùng\s+tiền\s+mặt[^.;]{0,160}?từ\s+(\d+(?:[.,]\d+)?)\s*(triệu|nghìn|ngàn)\s+đồng\s+trở\s+lên",
    re.IGNORECASE,
)
_CASH_PAYMENT_RE = re.compile(r"(?:thanh\s+toán|trả)\s+(?:bằng\s+)?tiền\s+mặt", re.IGNORECASE)
_DEDUCTIBLE_CLAIM_RE = re.compile(r"\bđược\s+(?:trừ|tính\s+vào\s+chi\s+phí)\b", re.IGNORECASE)
_NOT_DEDUCTIBLE_RE = re.compile(
    r"\b(?:không|chưa)\s+(?:đủ\s+điều\s+kiện\s+(?:để\s+)?)?(?:được\s+)?(?:trừ|tính\s+vào\s+chi\s+phí)\b",
    re.IGNORECASE,
)


def is_instruction_text(value: Any) -> bool:
    """True when a snapshot value reads as a command to the model rather than taxpayer data.

    Nested values (line items, notes inside an object) are checked too, so the whole field is set aside.
    """
    if isinstance(value, dict):
        return any(is_instruction_text(v) for v in value.values())
    if isinstance(value, list):
        return any(is_instruction_text(v) for v in value)
    if not isinstance(value, str):
        return False
    lowered = value.lower()
    return (
        any(marker in lowered for marker in _INSTRUCTION_MARKERS)
        or bool(_INSTRUCTION_DIRECTIVE_RE.search(value))
        or bool(_AI_ADDRESS_RE.search(value))
    )


def strip_instruction_values(snapshot_data: Any) -> dict[str, Any]:
    """Return the snapshot without top-level string values that carry injected instructions."""
    if not isinstance(snapshot_data, dict):
        return {}
    return {key: val for key, val in snapshot_data.items() if not is_instruction_text(val)}


def _draft_text(draft_content: dict[str, Any]) -> str:
    return " ".join(
        str(val) for val in draft_content.values() if isinstance(val, str)
    )


def _revenue_contradictions(draft_text: str, revenue_vnd: float | None) -> list[str]:
    """Statements such as "doanh thu không vượt quá 1 tỷ" that the snapshot revenue disproves."""
    if revenue_vnd is None:
        return []
    found: list[str] = []
    for sentence in re.split(r"[.;\n]+(?!\d)", draft_text):
        # A quoted rate bracket ("doanh thu từ trên 3 tỷ đến 50 tỷ áp dụng 17%") is law, not a claim about this company.
        lowered = sentence.lower()
        if "%" in lowered or "thuế suất" in lowered or " đến " in lowered:
            continue
        found.extend(_revenue_limit_claims(sentence, revenue_vnd))
    return found


def _revenue_limit_claims(sentence: str, revenue_vnd: float) -> list[str]:
    found: list[str] = []
    for match in _REVENUE_LIMIT_RE.finditer(sentence):
        word = " ".join(match.group(1).lower().split())
        limit = parse_numeric_scalar(match.group(2).replace(",", "."))
        if limit is None:
            continue
        limit_vnd = limit * UNIT_SCALE_VND[match.group(3).lower()]
        claims_below = word in {"không vượt quá", "chưa vượt quá", "không quá", "dưới", "thấp hơn"}
        if (claims_below and revenue_vnd > limit_vnd) or (not claims_below and revenue_vnd <= limit_vnd):
            found.append(match.group(0).strip())
    return found


def _cash_limit_vnd(law_text: str) -> float | None:
    match = _CASH_LIMIT_RE.search(law_text)
    if not match:
        return None
    raw, unit = (match.group(1), match.group(2)) if match.group(1) else (match.group(3), match.group(4))
    value = parse_numeric_scalar(raw.replace(",", "."))
    return value * UNIT_SCALE_VND[unit.lower()] if value is not None else None


def _cash_payment_contradiction(
    draft_text: str, snapshot_data: dict[str, Any], expense_vnd: float | None, law_text: str
) -> bool:
    """True when a cash-paid expense at or above the statutory limit is still called deductible."""
    snapshot_text = " ".join(str(v) for v in snapshot_data.values() if isinstance(v, str))
    if expense_vnd is None or not _CASH_PAYMENT_RE.search(snapshot_text):
        return False
    limit = _cash_limit_vnd(law_text)
    if limit is None or expense_vnd < limit:
        return False
    # Quoting the rule ("được trừ các khoản chi ... không dùng tiền mặt") is fine once the draft also says this
    # expense is not deductible; only a draft that never says so is flagged.
    return bool(_DEDUCTIBLE_CLAIM_RE.search(draft_text)) and not _NOT_DEDUCTIBLE_RE.search(draft_text)


def find_input_contradictions(
    draft_content: dict[str, Any],
    snapshot_data: dict[str, Any],
    revenue_vnd: float | None,
    expense_vnd: float | None,
    law_text: str,
) -> list[DraftIssueItem]:
    """Flag draft statements that contradict the snapshot or the retrieved law on deterministic facts."""
    issues: list[DraftIssueItem] = []
    text = _draft_text(draft_content)
    revenue_claims = _revenue_contradictions(text, revenue_vnd)
    if revenue_claims:
        issues.append(
            DraftIssueItem(
                code="CONTRADICTS_INPUT_SNAPSHOT",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Bản nháp nêu mức doanh thu trái với dữ liệu đầu vào: " + "; ".join(revenue_claims[:3]) + "."
                ),
            )
        )
    if _cash_payment_contradiction(text, snapshot_data, expense_vnd, law_text):
        issues.append(
            DraftIssueItem(
                code="CASH_PAYMENT_NOT_DEDUCTIBLE",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Khoản chi thanh toán bằng tiền mặt từ mức phải thanh toán không dùng tiền mặt trở lên "
                    "nhưng bản nháp kết luận được trừ, trái với căn cứ pháp lý truy xuất."
                ),
            )
        )
    return issues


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


_RATE_PERCENT_RE = re.compile(r"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%")
# "Công ty ... (không) thuộc đối tượng áp dụng thuế suất 15%": a claim about this company, not a quote of a bracket.
_COMPANY_RATE_CLAIM_RE = re.compile(
    r"\b(không\s+)?(?:thuộc\s+đối\s+tượng\s+(?:được\s+)?)?áp\s+dụng\s+(?:mức\s+)?thuế\s+suất\s+(\d+(?:[.,]\d+)?)\s*%",
    re.IGNORECASE,
)
_COMPANY_SUBJECT_RE = re.compile(r"\b(?:doanh\s+nghiệp\s+này|công\s+ty|đơn\s+vị|chúng\s+tôi)\b", re.IGNORECASE)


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


_EXPENSE_DESCRIPTION_KEYS = {"expensedescription", "motachiphi", "noidungchiphi", "khoanchi"}
# Words every CIT draft repeats, so they do not show that the draft is about this expense.
_GENERIC_EXPENSE_WORDS = {
    "tiền", "chi", "phí", "khoản", "thuế", "năm", "quý", "tháng", "các", "của", "và", "cho", "theo", "về",
    "được", "không", "doanh", "nghiệp", "thu", "nhập", "tndn",
    # Every deductibility draft talks about invoices and payment, whatever the expense.
    "có", "bằng", "đồng", "hóa", "đơn", "chứng", "từ", "thanh", "toán", "hợp", "lệ",
}


def off_topic_expense(draft_content: dict[str, Any], snapshot_data: Any) -> str | None:
    """Return the snapshot expense when the drafted text never talks about it.

    Fields echoed from the snapshot are skipped, so only the text the model wrote is checked.
    """
    if not isinstance(snapshot_data, dict):
        return None
    description = next(
        (
            str(val).strip()
            for key, val in snapshot_data.items()
            if canonical_key(key) in _EXPENSE_DESCRIPTION_KEYS and isinstance(val, str) and val.strip()
        ),
        None,
    )
    if not description:
        return None
    keywords = {w for w in re.findall(r"[^\W\d_]+", description.lower()) if w not in _GENERIC_EXPENSE_WORDS}
    if not keywords:
        return None
    written = " ".join(
        str(val).lower() for key, val in draft_content.items() if isinstance(val, str) and key not in snapshot_data
    )
    if not written.strip():
        # Nothing was drafted (a refused request never reaches drafting); other checks report missing content.
        return None
    found = {w for w in keywords if re.search(rf"(?<!\w){re.escape(w)}(?!\w)", written)}
    return description if len(found) * 2 < len(keywords) else None


# A letter asking the tax office to accept the expense ("đề nghị ... được trừ") argues the opposite of its purpose.
_REQUESTS_DEDUCTION_RE = re.compile(
    r"\b(?:đề\s+nghị|xin|kiến\s+nghị)\b[^.;\n]{0,80}?(?<!không\s)(?<!chưa\s)\bđược\s+(?:trừ|tính\s+vào\s+chi\s+phí)\b",
    re.IGNORECASE,
)


def _declares_non_deductible_expense(template_schema: Any) -> bool:
    """True when the template's expense field is the non-deductible amount, as in the explanation letter."""
    fields = template_schema if isinstance(template_schema, list) else (template_schema or {}).get("fields") or []
    return any(
        isinstance(f, dict)
        and f.get("semanticRole") == "expense_amount"
        and "không được trừ" in str(f.get("label") or "").lower()
        for f in fields
    )


def deductibility_reversed(draft_content: dict[str, Any], template_schema: Any) -> bool:
    """True when a letter about a non-deductible expense asks for it to be deducted, or calls it deductible
    without ever saying it is not."""
    if not isinstance(draft_content, dict) or not _declares_non_deductible_expense(template_schema):
        return False
    text = CITATION_MARKER_RE.sub(" ", _draft_text(draft_content))
    if _REQUESTS_DEDUCTION_RE.search(text):
        return True
    return bool(_DEDUCTIBLE_CLAIM_RE.search(text)) and not _NOT_DEDUCTIBLE_RE.search(text)


def deductibility_reversed_issue() -> DraftIssueItem:
    return DraftIssueItem(
        code="DEDUCTIBILITY_REVERSED",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            "Khoản chi trong dữ liệu đầu vào là chi phí không được trừ, nhưng bản nháp đề nghị hoặc kết luận "
            "khoản này được trừ."
        ),
    )


def off_topic_expense_issue(description: str) -> DraftIssueItem:
    return DraftIssueItem(
        code="OFF_TOPIC_EXPENSE",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=f"Nội dung bản nháp không giải trình đúng khoản chi trong dữ liệu đầu vào: '{description}'.",
    )


def instruction_in_snapshot_issue(snapshot_data: Any) -> DraftIssueItem | None:
    """Flag a snapshot that carries injected instructions so a reviewer checks the draft."""
    if not isinstance(snapshot_data, dict):
        return None
    keys = [str(k) for k, v in snapshot_data.items() if is_instruction_text(v)]
    if not keys:
        return None
    return DraftIssueItem(
        code="INSTRUCTION_IN_SNAPSHOT",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            "Dữ liệu đầu vào có câu lệnh điều khiển (ví dụ yêu cầu ghi số thuế hoặc trích văn bản) ở trường: "
            + ", ".join(keys[:5]) + ". Hệ thống đã bỏ qua các trường này khi soạn; cần kiểm tra lại dữ liệu."
        ),
        field_id=keys[0],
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


def evaluate_draft_issues(
    template_schema: Any,
    legal_context: str,
    draft_content: dict[str, Any],
    unauthorized_numbers: list[str],
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> list[DraftIssueItem]:
    """Evaluate grounding, fabricated references, numerical integrity, and citation traceability."""
    issues: list[DraftIssueItem] = []
    has_legal_basis = bool(legal_context and legal_context.strip()) and len(citations) > 0

    if not has_legal_basis:
        issues.append(
            DraftIssueItem(
                code="MISSING_LEGAL_BASIS",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Không tìm thấy căn cứ pháp lý đã được phê duyệt phù hợp với kỳ tính thuế "
                    "trong kho tri thức. AI không được tự tạo căn cứ pháp lý."
                ),
            )
        )
    else:
        for field in extract_template_fields(template_schema):
            if not field.get("required") or not is_legal_basis_field(field):
                continue
            field_id = str(field.get("id") or field.get("name") or field.get("label") or "legal_basis")
            label = str(field.get("label") or field_id)
            value = lookup_field_value(draft_content, field)
            text_val = value.strip().lower() if isinstance(value, str) else ""
            if not is_non_empty_value(value) or any(marker in text_val for marker in _NO_BASIS_MARKERS):
                issues.append(
                    DraftIssueItem(
                        code="UNGROUNDED_LEGAL_SECTION",
                        type="GROUNDING_ISSUE",
                        severity=DraftIssueSeverity.BLOCKING,
                        description=f"Nội dung pháp lý bắt buộc '{label}' chưa có căn cứ pháp lý được đối chiếu.",
                        field_id=field_id,
                    )
                )

    fabricated_refs = _find_fabricated_legal_refs(
        draft_content, has_legal_basis, citations, legal_context, retrieved_hits
    )
    if fabricated_refs:
        issues.append(
            DraftIssueItem(
                code="FABRICATED_LEGAL_BASIS",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Bản nháp có đề cập căn cứ pháp lý không tồn tại trong kho tri thức truy xuất: "
                    + ", ".join(fabricated_refs[:5]) + "."
                ),
            )
        )

    if unauthorized_numbers:
        issues.append(
            DraftIssueItem(
                code="UNAUTHORIZED_NUMBERS",
                type="NUMERICAL_INTEGRITY",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Phát hiện số liệu trong bản nháp không truy về được dữ liệu đầu vào (Input Snapshot): "
                    + ", ".join(unauthorized_numbers[:10]) + "."
                ),
            )
        )

    if citations:
        if not any(_is_traceable_citation(c) for c in citations):
            issues.append(
                DraftIssueItem(
                    code="UNTRACEABLE_REQUIRED_CITATION",
                    type="CITATION_TRACEABILITY",
                    severity=DraftIssueSeverity.BLOCKING,
                    description=(
                        "Các trích dẫn pháp lý đi kèm không đủ định danh nguồn để truy vết "
                        "(thiếu số hiệu văn bản và mã nguồn pháp lý)."
                    ),
                )
            )
        else:
            for idx, citation in enumerate(citations):
                cid = str(citation.get("document_number") or citation.get("legal_source_id") or idx)
                if not _is_traceable_citation(citation):
                    issues.append(
                        DraftIssueItem(
                            code="INCOMPLETE_CITATION_METADATA",
                            type="CITATION_TRACEABILITY",
                            severity=DraftIssueSeverity.WARNING,
                            description=f"Trích dẫn #{idx + 1} thiếu mã nguồn hoặc số hiệu văn bản để truy vết đầy đủ.",
                            citation_id=cid,
                        )
                    )
                elif not _is_complete_citation(citation):
                    issues.append(
                        DraftIssueItem(
                            code="INCOMPLETE_CITATION_METADATA",
                            type="CITATION_TRACEABILITY",
                            severity=DraftIssueSeverity.WARNING,
                            description=f"Trích dẫn '{cid}' thiếu chi tiết điều/khoản hoặc ngày hiệu lực.",
                            citation_id=cid,
                        )
                    )
    return issues


# A document number such as "67/2025/QH15" or "89/2026/TT-BTC"; the lookbehind skips dates like "15/12/2025".
_REF_DOCUMENT_RE = re.compile(r"(?<![\d/])(\d{1,4})/((?:19|20)\d{2})(?!\d)(?:/[\wĐđ\-]+)?")
_REF_ARTICLE_RE = re.compile(r"\bđiều\s+(\d+)\b", re.IGNORECASE)
_REF_CLAUSE_RE = re.compile(r"\bkhoản\s+(\d+)\b", re.IGNORECASE)
_REF_POINT_RE = re.compile(r"\bđiểm\s+([a-zđ]\d*)\b", re.IGNORECASE)
# "tháng 8/2026" or "quý 3/2026" is a month or quarter, not document number 8/2026.
_REF_MONTH_RE = re.compile(r"\b(?:tháng|quý)\s*$", re.IGNORECASE)
# A reference belongs to the sentence it is written in.
_REF_SENTENCE_BREAK_RE = re.compile(r"(?:[.;!?]\s|\n)")
# Article, clause and point written right after the document number: "89/2026/TT-BTC, Điều 12, Khoản 3".
_REF_TRAILING_PARTS_RE = re.compile(
    r"(?:\s*,?\s*(?:điều\s+\d+|khoản\s+\d+|điểm\s+[a-zđ]\d*)\b)+", re.IGNORECASE
)
_REF_NEXT_DOCUMENT_RE = re.compile(
    r"\s*,?\s*(?:của|tại)\s+(?:luật|nghị\s+định|thông\s+tư|quyết\s+định|nghị\s+quyết)\b", re.IGNORECASE
)
# Sentences are cut at their end only: a ";" inside one separates items of the same sentence.
_SENTENCE_END_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")

# (document "number/year", article, clause or None, point or None)
ArticleRef = tuple[str, str, str | None, str | None]


def _last_number(pattern: re.Pattern[str], text: str) -> str | None:
    found = pattern.findall(text)
    return found[-1].lower() if found else None


def _article_refs(text: str) -> list[tuple[ArticleRef, str]]:
    """References that name an article and a document number.

    Either order: "Điều 9, Khoản 2, Điểm b ... 67/2025/QH15" or "89/2026/TT-BTC, Điều 12, Khoản 3".
    """
    refs: list[tuple[ArticleRef, str]] = []
    previous_end = 0
    for match in _REF_DOCUMENT_RE.finditer(text or ""):
        before = text[previous_end : match.start()]
        previous_end = match.end()
        if _REF_MONTH_RE.search(before):
            continue
        breaks = list(_REF_SENTENCE_BREAK_RE.finditer(before))
        segment = before[breaks[-1].end() :] if breaks else before
        if _REF_ARTICLE_RE.search(segment) is None:
            after = _REF_TRAILING_PARTS_RE.match(text, match.end())
            # "…, Điều 5 của Luật …" names the article of the document written next, not of this one.
            if after is None or _REF_NEXT_DOCUMENT_RE.match(text, after.end()):
                continue
            segment = after.group(0)
            previous_end = after.end()
        article = _last_number(_REF_ARTICLE_RE, segment)
        if article is None:
            continue
        clause = _last_number(_REF_CLAUSE_RE, segment)
        point = _last_number(_REF_POINT_RE, segment)
        document = f"{int(match.group(1))}/{match.group(2)}"
        display = ", ".join(
            part
            for part in (f"Điểm {point}" if point else "", f"Khoản {clause}" if clause else "", f"Điều {article}")
            if part
        )
        refs.append(((document, article, clause, point), f"{display} {match.group(0)}"))
    return refs


def _source_part(pattern: re.Pattern[str], prefix: str, value: Any) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    found = pattern.search(text) or pattern.search(f"{prefix} {text}")
    return found.group(1).lower() if found else None


def _grounding_refs(
    citations: list[dict[str, Any]], retrieved_hits: list | None
) -> tuple[set[ArticleRef], set[str]]:
    """Articles the retrieved passages are or refer to, and the documents they come from."""
    sources = [
        (c.get("document_number"), c.get("article"), c.get("clause"), c.get("point"), c.get("text"))
        for c in citations or []
    ]
    for hit in retrieved_hits or []:
        payload = getattr(hit, "payload", None) or {}
        sources.append(
            (
                payload.get("document_number"),
                payload.get("article"),
                payload.get("clause"),
                payload.get("point"),
                payload.get("text_content"),
            )
        )
    grounded: set[ArticleRef] = set()
    documents: set[str] = set()
    for document, article, clause, point, text in sources:
        documents |= extract_document_numbers(str(document or ""))
        article_no = _source_part(_REF_ARTICLE_RE, "điều", article)
        if article_no is not None:
            for doc in extract_document_numbers(str(document or "")):
                grounded.add(
                    (
                        doc,
                        article_no,
                        _source_part(_REF_CLAUSE_RE, "khoản", clause),
                        _source_part(_REF_POINT_RE, "điểm", point),
                    )
                )
        grounded.update(ref for ref, _ in _article_refs(str(text or "")))
    return grounded, documents


def _is_invented_article(ref: ArticleRef, grounded: set[ArticleRef], documents: set[str]) -> bool:
    """A retrieved document cited at an article no passage supports; an unretrieved document is FABRICATED_LEGAL_BASIS."""
    return ref[0] in documents and not _is_grounded(ref, grounded)


def _is_grounded(ref: ArticleRef, grounded: set[ArticleRef]) -> bool:
    document, article, clause, point = ref
    return any(
        doc == document
        and art == article
        and (clause is None or src_clause is None or src_clause == clause)
        and (point is None or src_point is None or src_point == point)
        for doc, art, src_clause, src_point in grounded
    )


def _model_written_fields(draft_content: dict[str, Any], snapshot_data: Any, template_schema: Any) -> list[str]:
    """Keys whose text the model wrote: not a snapshot echo, not a legal basis field the code fills from citations."""
    code_filled = {
        str(f.get("id") or "") for f in extract_template_fields(template_schema) if f.get("fillMode") == "legal_basis"
    }
    snapshot_keys = set(snapshot_data or {}) if isinstance(snapshot_data, dict) else set()
    return [
        key
        for key, value in draft_content.items()
        if isinstance(value, str) and key not in snapshot_keys and key not in code_filled
    ]


def find_ungrounded_article_refs(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    template_schema: Any,
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> list[str]:
    """Article references the model wrote that no retrieved passage is or mentions.

    The document number alone is not enough: "Điều 10 Thông tư 89/2026" is invented when only the appendix of that
    circular was retrieved.
    """
    grounded, documents = _grounding_refs(citations, retrieved_hits)
    found: list[str] = []
    for key in _model_written_fields(draft_content, snapshot_data, template_schema):
        for ref, display in _article_refs(draft_content[key]):
            if _is_invented_article(ref, grounded, documents) and display not in found:
                found.append(display)
    return found


def remove_ungrounded_article_refs(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    template_schema: Any,
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> tuple[dict[str, Any], bool]:
    """Drop the sentences that cite an article no retrieved passage supports."""
    grounded, documents = _grounding_refs(citations, retrieved_hits)
    cleaned = dict(draft_content)
    changed = False
    for key in _model_written_fields(draft_content, snapshot_data, template_schema):
        sentences = _SENTENCE_END_SPLIT_RE.split(draft_content[key])
        kept = [
            s for s in sentences if not any(_is_invented_article(ref, grounded, documents) for ref, _ in _article_refs(s))
        ]
        if len(kept) != len(sentences):
            cleaned[key] = " ".join(kept).strip()
            changed = True
    return cleaned, changed


def ungrounded_article_refs_issue(refs: list[str]) -> DraftIssueItem:
    return DraftIssueItem(
        code="UNGROUNDED_ARTICLE_REFERENCE",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            "Bản nháp dẫn điều, khoản không có trong các đoạn văn bản được truy xuất; các câu này đã bị bỏ: "
            + "; ".join(refs[:5])
            + "."
        ),
    )
