import re
from typing import Any

from app.core.cit_math import UNIT_SCALE_VND, parse_numeric_scalar
from app.modules.drafting.tax_calculator import canonical_key
from app.modules.rag.guardrails.common import CITATION_MARKER_RE
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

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
_EXPENSE_DESCRIPTION_KEYS = {"expensedescription", "motachiphi", "noidungchiphi", "khoanchi"}
# Words every CIT draft repeats, so they do not show that the draft is about this expense.
_GENERIC_EXPENSE_WORDS = {
    "tiền", "chi", "phí", "khoản", "thuế", "năm", "quý", "tháng", "các", "của", "và", "cho", "theo", "về",
    "được", "không", "doanh", "nghiệp", "thu", "nhập", "tndn",
    # Every deductibility draft talks about invoices and payment, whatever the expense.
    "có", "bằng", "đồng", "hóa", "đơn", "chứng", "từ", "thanh", "toán", "hợp", "lệ",
}
# A letter asking the tax office to accept the expense ("đề nghị ... được trừ") argues the opposite of its purpose.
_REQUESTS_DEDUCTION_RE = re.compile(
    r"\b(?:đề\s+nghị|xin|kiến\s+nghị)\b[^.;\n]{0,80}?(?<!không\s)(?<!chưa\s)\bđược\s+(?:trừ|tính\s+vào\s+chi\s+phí)\b",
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
