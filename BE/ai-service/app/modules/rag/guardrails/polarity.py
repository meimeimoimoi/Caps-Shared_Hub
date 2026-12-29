"""Polarity reversal checks for caps, deductibility, and legal conclusions."""

import re
from enum import Enum

from app.core.cit_math import UNIT_SCALE_VND, VND_AMOUNT_PATTERN, parse_numeric_scalar
from app.core.legal_params import parse_per_unit_expense_caps
from app.modules.rag.guardrails.common import (
    CITATION_MARKER_RE,
    _CLAUSE_SPLIT_RE,
    _DEDUCTIBLE_RE,
    _EXCESS_PORTION_RE,
    _NON_DEDUCTIBLE_RE,
    _QUESTION_SYNONYMS,
    _chunks_text,
    _topic_phrases,
)


_NOT_EXCEEDING_RE = re.compile(
    r"\b(?:không|chưa)\s+(?:bị\s+|được\s+)?vượt(?:\s+(?:quá|mức|trên))?\b",
    re.IGNORECASE,
)


def has_reversed_cap_polarity(conclusion: str, used_chunks: list) -> bool:
    """Detect when a cited cap states excess is non-deductible, but the conclusion calls excess deductible."""
    source_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in used_chunks
    )
    if not ("vượt" in source_text.lower() and _NON_DEDUCTIBLE_RE.search(source_text)):
        return False
    for clause in _CLAUSE_SPLIT_RE.split(conclusion or ""):
        clean_clause = _NOT_EXCEEDING_RE.sub(" trong giới hạn ", clause)
        if (
            _EXCESS_PORTION_RE.search(clean_clause)
            and _DEDUCTIBLE_RE.search(clean_clause)
            and not _NON_DEDUCTIBLE_RE.search(clean_clause)
        ):
            return True
    return False


# Verb phrases whose meaning flips with a leading negation: (topic label, phrase pattern).
_POLARITY_PHRASES = (
    (
        "được trừ",
        re.compile(
            r"(?:được\s+)?tính\s+vào\s+chi\s+phí\s+được\s+trừ|được\s+trừ", re.IGNORECASE
        ),
    ),
    ("được miễn", re.compile(r"được\s+miễn", re.IGNORECASE)),
    ("phải nộp", re.compile(r"phải\s+nộp", re.IGNORECASE)),
    ("được chuyển", re.compile(r"được\s+chuyển", re.IGNORECASE)),
)
_POLARITY_NEGATOR_RE = re.compile(
    r"\b(?:không|chưa|chẳng)\s+(?:còn\s+)?$", re.IGNORECASE
)
# "số thuế phải nộp", "thuế TNDN phải nộp" name an amount, not an obligation.
_PAYABLE_NOUN_RE = re.compile(r"\b(?:thuế|tndn|nghiệp|tiền)\s+$", re.IGNORECASE)
# A clause that restricts or conditions the phrase ("chỉ được trừ", "được trừ nếu …") is not a plain reversal.
_POLARITY_QUALIFIER_RE = re.compile(
    r"\b(?:chỉ|nếu|khi(?!\s+xác\s+định)|với\s+điều\s+kiện|trường\s+hợp|tối\s+đa|không\s+vượt|trong\s+giới\s+hạn|phần\s+(?:không\s+)?vượt|"
    r"trên\s+mức|ngoài\s+(?:định\s+mức|mức|phạm\s+vi)|trừ\s+khi(?!\s+xác\s+định)|đáp\s+ứng|đủ\s+điều\s+kiện)\b",
    re.IGNORECASE,
)
_POLARITY_CLAUSE_SPLIT_RE = re.compile(
    r"[.;:\n!?]+|,\s*(?:nhưng|còn|riêng)\b|\b(?:nhưng|tuy\s+nhiên)\b", re.IGNORECASE
)
_MAX_POLARITY_QUOTE = 200
# An article title in the chunk breadcrumb ("Điều 9. Các khoản chi được trừ và không được trừ ...") names both sides.
_ARTICLE_TITLE_SPAN_RE = re.compile(
    r"Điều\s+\d+[a-z]?\.\s+[^\n>—]*?(?=\s*(?:->|—|\n|$))", re.IGNORECASE
)


def _law_body(hit) -> str:
    return _ARTICLE_TITLE_SPAN_RE.sub(
        " ", str((hit.payload or {}).get("text_content") or "")
    )


def _phrase_polarities(clause: str, pattern: re.Pattern, label: str) -> set[bool]:
    """Polarities (True = affirmative) of every occurrence of the phrase in one clause."""
    found: set[bool] = set()
    for match in pattern.finditer(clause):
        before = clause[max(0, match.start() - 20) : match.start()]
        if label == "phải nộp" and _PAYABLE_NOUN_RE.search(before):
            continue
        found.add(not _POLARITY_NEGATOR_RE.search(before))
    return found


def _clauses(text: str) -> list[str]:
    return [
        c.strip()
        for c in _POLARITY_CLAUSE_SPLIT_RE.split(text or "")
        if c and c.strip()
    ]


def reversed_conclusion_polarity(conclusion: str, used_chunks: list) -> str | None:
    """Return a retry note when the conclusion states the opposite of what the cited law says.

    For each phrase pair ("được trừ" / "không được trừ", "được miễn", "phải nộp", "được chuyển"), the cited
    chunks must use one direction only; a law that states both directions for different cases is not checked.
    The conclusion is flagged only when it states the opposite direction in a plain, unconditioned clause and
    never the law's own direction.
    """
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    law_clauses = [c for hit in used_chunks or [] for c in _clauses(_law_body(hit))]
    for label, pattern in _POLARITY_PHRASES:
        law_sides: dict[bool, str] = {}
        conditional_law = False
        for clause in law_clauses:
            sides = _phrase_polarities(clause, pattern, label)
            # "chỉ được trừ khi …" flips with the facts of the case, so either answer can be right.
            conditional_law = conditional_law or bool(
                sides and _POLARITY_QUALIFIER_RE.search(clause)
            )
            for side in sides:
                law_sides.setdefault(side, clause)
        if len(law_sides) != 1 or conditional_law:
            continue
        law_side, law_clause = next(iter(law_sides.items()))
        answer_sides: set[bool] = set()
        plain_opposite = False
        for clause in _clauses(body):
            sides = _phrase_polarities(clause, pattern, label)
            answer_sides |= sides
            if (
                (not law_side) in sides
                and law_side not in sides
                and not _POLARITY_QUALIFIER_RE.search(clause)
            ):
                plain_opposite = True
        if plain_opposite and law_side not in answer_sides:
            quote = (
                law_clause
                if len(law_clause) <= _MAX_POLARITY_QUOTE
                else law_clause[:_MAX_POLARITY_QUOTE].rsplit(" ", 1)[0] + " ..."
            )
            stated = label if not law_side else f"không {label}"
            expected = label if law_side else f"không {label}"
            return (
                f'Kết luận trước nói "{stated}", ngược với đoạn căn cứ đã trích: "{quote}". '
                f'Theo đoạn căn cứ là "{expected}"; hãy sửa kết luận theo đúng chiều của đoạn căn cứ.'
            )
    return None


_DEDUCTIBILITY_QUESTION_RE = re.compile(
    r"\b(?:được\s+trừ|tính\s+(?:vào\s+)?chi\s+phí|chi\s+phí\s+được\s+trừ)\b",
    re.IGNORECASE,
)
_AFFIRMS_DEDUCTIBLE_RE = re.compile(
    r"\b(?:được\s+(?:trừ|tính\s+(?:vào\s+)?chi\s+phí)|tính\s+vào\s+chi\s+phí\s+được\s+trừ)\b",
    re.IGNORECASE,
)
_DENIES_DEDUCTIBLE_RE = re.compile(
    r"\bkhông\s+(?:được\s+(?:trừ|tính)|tính\s+vào\s+chi\s+phí)|\bchỉ\s+được\s+(?:trừ|tính)|\bphần\s+vượt\b",
    re.IGNORECASE,
)
# The article title in the chunk breadcrumb, not "Trừ các khoản chi không được trừ ..." inside the article body.
_NON_DEDUCTIBLE_HEADING_RE = re.compile(
    r"\bĐiều\s+\d+\.\s+Các\s+khoản\s+chi\s+không\s+được\s+trừ\b", re.IGNORECASE
)
_YES_NO_DEDUCTIBLE_RE = re.compile(
    r"\bcó\s+(?:được|phải)\b.*\bkhông\b|\bkhông\s*\?", re.IGNORECASE
)
# A cap item ("phần chi vượt mức ...") is partly deductible; has_reversed_cap_polarity handles it.
_PARTIAL_CAP_ITEM_RE = re.compile(
    r"\b(?:phần|khoản)\s+(?:chi\s+)?(?:trả\s+)?vượt\b|\bvượt\s+(?:mức|trên)\b",
    re.IGNORECASE,
)
_LIST_ITEM_SPLIT_RE = re.compile(r";|\n|\s(?=[a-zđ]\d?\)\s)|\s(?=\d{1,2}\.\s)")

_NON_EXPENSE_AMOUNT_RE = re.compile(
    r"\b(?:doanh\s+thu|vốn\s+điều\s+lệ|lợi\s+nhuận|thu\s+nhập)\b[^0-9;\n]{0,25}?\d+(?:[.,]\d+)?\s*(?:tỷ|triệu|nghìn|ngàn)\b",
    re.IGNORECASE,
)
_EMPLOYEE_PAYOUT_RE = re.compile(
    r"\b(?:nhân\s+viên|người\s+lao\s+động|tiền\s+lương|tiền\s+công|phúc\s+lợi|trang\s+phục)\b",
    re.IGNORECASE,
)
class PaymentMethod(Enum):
    CASH = "tiền mặt"
    TRANSFER = "chuyển khoản"


def _payment_methods(text: str) -> set[PaymentMethod]:
    return {method for method in PaymentMethod if method.value in text}


_CASH_THRESHOLD_RE = re.compile(VND_AMOUNT_PATTERN + r"(?:\s+đồng)?\s+trở\s+lên", re.I)


def _cash_threshold(chunks: list) -> float | None:
    """Bind the threshold to the payment requirement within one source clause."""
    limits = set()
    for hit in chunks or []:
        text = str((hit.payload or {}).get("text_content") or "")
        for clause in re.split(r"[;\n]|(?<!\d)\.|\.(?!\d)", text.lower()):
            if "không dùng tiền mặt" not in " ".join(clause.split()):
                continue
            limits.update(_vnd(*match.groups()) for match in _CASH_THRESHOLD_RE.finditer(clause))
    return limits.pop() if len(limits) == 1 else None


_REPEATED_PAYMENT_RE = re.compile(
    r"(\d+)\s*lần[^.;\n]{0,20}?mỗi\s+lần\s+(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)",
    re.IGNORECASE,
)
_QUESTION_AMOUNT_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)\b", re.IGNORECASE
)
_LEADS_WITH_YES_RE = re.compile(r"^\W*(?:có|đúng)\b", re.IGNORECASE)


def _vnd(raw: str, unit: str) -> float | None:
    value = parse_numeric_scalar(
        raw.replace(",", ".") if re.fullmatch(r"\d+,\d+", raw) else raw
    )
    return value * UNIT_SCALE_VND[unit.lower()] if value is not None else None


def _non_deductible_items(chunk_text: str) -> tuple[list[str], str]:
    """List items of a retrieved chunk that the law marks as wholly non-deductible, plus their intro lines."""
    under_heading = bool(_NON_DEDUCTIBLE_HEADING_RE.search(chunk_text))
    lines = chunk_text.split("\n", 1)
    # Drop the "Document — Điều N. Title — Khoản M" breadcrumb line so its words do not match the question.
    body = lines[1] if len(lines) == 2 and " — " in lines[0] else chunk_text
    items, intros = [], []
    for item in _LIST_ITEM_SPLIT_RE.split(body):
        item = item.strip()
        # An intro such as "Chi khấu hao ... thuộc một trong các trường hợp sau:" is not an item.
        if item.endswith(":"):
            intros.append(item)
            continue
        if len(item) < 20 or _PARTIAL_CAP_ITEM_RE.search(item):
            continue
        # Skip explicit exceptions inside a non-deductible clause (e.g. "... vẫn được tính vào chi phí được trừ").
        item_low = item.lower()
        if "vẫn được tính vào chi phí được trừ" in item_low or (
            item_low.startswith("trừ trường hợp")
            and "được tính vào chi phí được trừ" in item_low
        ):
            continue
        if under_heading or _NON_DEDUCTIBLE_RE.search(item):
            items.append(item)
    return items, " ".join(intros)


def contradicts_non_deductible_rule(
    question: str, conclusion: str, retrieved_chunks: list
) -> str | None:
    """Return a retry note when the conclusion calls an expense deductible against a retrieved rule.

    The rule can list the expense as non-deductible, set a cash-payment threshold that the question's payments
    add up past, or set a per-person yearly cap that the question's amount exceeds.
    """
    q_low = (question or "").lower()
    for word, law_word in _QUESTION_SYNONYMS:
        q_low = q_low.replace(word, law_word)
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    if not _DEDUCTIBILITY_QUESTION_RE.search(q_low):
        return None
    if not _AFFIRMS_DEDUCTIBLE_RE.search(body) or _DENIES_DEDUCTIBLE_RE.search(body):
        return None
    q_trigrams, q_bigrams = _topic_phrases(q_low, 3), _topic_phrases(q_low, 2)

    if _YES_NO_DEDUCTIBLE_RE.search(q_low):
        for hit in retrieved_chunks or []:
            text = str((hit.payload or {}).get("text_content") or "")
            items, intro = _non_deductible_items(text)
            for item in items:
                # The shared phrase must name this case, not the intro all cases share (such as "khấu hao tài sản cố định").
                if (q_trigrams & _topic_phrases(item, 3)) - _topic_phrases(intro, 3):
                    quote = (
                        item
                        if len(item) <= 220
                        else item[:220].rsplit(" ", 1)[0] + " ..."
                    )
                    return (
                        "Kết luận trước nói khoản chi được trừ, nhưng đoạn căn cứ liệt kê khoản này là KHÔNG được trừ: "
                        f'"{quote}". Hãy kết luận không được trừ, trích đúng đoạn căn cứ đó.'
                    )

    law_text = _chunks_text(retrieved_chunks)
    law_low = law_text.lower()

    q_expense_text = _NON_EXPENSE_AMOUNT_RE.sub(" ", q_low)
    amounts = [
        _vnd(raw, unit) for raw, unit in _QUESTION_AMOUNT_RE.findall(q_expense_text)
    ]
    asked = max((a for a in amounts if a is not None), default=None)
    has_headcount = bool(
        re.search(r"\b\d+\s*(?:nhân\s+viên|người\s+lao\s+động|lao\s+động)\b", q_low)
    ) and not re.search(r"\b(?:mỗi|0?1)\s+người\b|/\s*người\b", q_low)

    if asked is not None and not has_headcount:
        limits = {
            (rule.cap_vnd, rule.per_month)
            for hit in retrieved_chunks or []
            for rule in parse_per_unit_expense_caps(str((hit.payload or {}).get("text_content") or ""))
            if rule.per_person and rule.applies_to(q_low)
        }
        if len(limits) == 1:
            cap, monthly = limits.pop()
            period = "tháng" if monthly else "năm"
            if asked > cap and (f"/{period}" in q_low or f"mỗi {period}" in q_low):
                return (
                    f"Kết luận trước cho trừ toàn bộ {asked / 1_000_000:g} triệu đồng, nhưng đoạn căn cứ chỉ cho trừ "
                    f"không quá {cap / 1_000_000:g} triệu đồng/người/{period}. Hãy nêu mức được trừ tối đa và phần vượt "
                    "không được trừ."
                )

    buys_from_seller = bool(
        re.search(r"\b(?:người\s+bán|hóa\s+đơn)\b", q_low)
        or _REPEATED_PAYMENT_RE.search(q_low)
        or (
            re.search(r"\b(?:đối\s+tác|mua\s+hàng|mua\s+dịch\s+vụ|hợp\s+đồng)\b", q_low)
            and not _EMPLOYEE_PAYOUT_RE.search(q_low)
        )
    )
    methods = _payment_methods(q_low)
    has_mixed_payment = PaymentMethod.TRANSFER in methods and not _REPEATED_PAYMENT_RE.search(q_low)
    if (
        buys_from_seller
        and PaymentMethod.CASH in methods
        and not has_mixed_payment
        and "không dùng tiền mặt" in law_low
        and (
            "không dùng tiền mặt" not in body.lower() or _LEADS_WITH_YES_RE.search(body)
        )
    ):
        threshold = _cash_threshold(retrieved_chunks)
        repeated = _REPEATED_PAYMENT_RE.search(q_low)
        if repeated:
            each = _vnd(repeated.group(2), repeated.group(3))
            total = each * int(repeated.group(1)) if each is not None else None
        else:
            total = asked
        if total is not None and threshold is not None and total >= threshold:
            return (
                f"Kết luận trước cho trừ khoản chi trả bằng tiền mặt, nhưng tổng số tiền ({total / 1_000_000:g} triệu đồng) "
                f"từ {threshold / 1_000_000:g} triệu đồng trở lên thì chỉ được trừ khi có chứng từ thanh toán "
                "không dùng tiền mặt theo đoạn căn cứ. Hãy kết luận không được trừ và nêu điều kiện đó."
            )
    return None

