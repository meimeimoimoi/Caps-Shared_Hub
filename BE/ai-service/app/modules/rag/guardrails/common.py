"""Shared regex patterns and low-level helpers for RAG guardrails."""

import re

from app.core.business_metadata import metadata

from app.core.cit_math import (
    NUMBER_TOKEN_RE,
    UNIT_SCALE_VND,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
)
from app.core.legal_refs import extract_document_numbers

_PERCENT_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*%")

# One bracket may cite several sources: "[1]", "[1, 3]", "[1; 3]" or a range "[1-3]".
CITATION_MARKER_RE = re.compile(r"\[(\d{1,3}(?:\s*[,;\u2013-]\s*\d{1,3})*)\]")
_MAX_CITATION_RANGE = 20
# Calendar dates ("ngày 31 tháng 03 năm 2027", "31/03/2027", "tháng 8/2026") are not durations.
_DATE_SPAN_RE = re.compile(
    r"\b(?:ngày\s+)?\d{1,2}\s+tháng\s+\d{1,2}(?:\s+năm\s+\d{4})?"
    r"|\b(?:ngày\s+)?\d{1,2}/\d{1,2}/\d{4}"
    r"|\b(?:tháng|quý)\s+\d{1,2}(?:/\d{4}|\s+năm\s+\d{4})",
    re.IGNORECASE,
)
# Strip markdown and inline list prefixes while keeping delimiters intact and guarding against scalar units.
_LIST_PREFIX_RE = re.compile(
    r"(?m)(?:(?:^|(?<=[\n;:]))\s*|(?<=\.)\s+)"
    r"(?:"
    r"(?:[-*]\s+)?\*\*(?:bước\s+)?\d{1,2}[.)]\*\*"
    r"|(?:[-*]\s+)?(?:bước\s+)?\d{1,2}[.)]"
    r"|(?:[-*]\s+)?(?:\*\*)?\(\d{1,2}\)(?:\*\*)?"
    r")\s+"
    r"(?!\s*(?:%|phần\s+trăm|tỷ|triệu|nghìn|ngàn|đồng|vnđ|vnd|năm|tháng|ngày|giờ|lần|người))",
    re.IGNORECASE,
)


def citation_indexes(text: str | None) -> set[int]:
    """Return every source index cited in the text, expanding lists and short ranges inside one bracket."""
    indexes: set[int] = set()
    for group in CITATION_MARKER_RE.findall(text or ""):
        for part in re.split(r"\s*[,;]\s*", group):
            bounds = [int(x) for x in re.split(r"\s*[\u2013-]\s*", part) if x]
            if (
                len(bounds) == 2
                and bounds[0] <= bounds[1]
                and bounds[1] - bounds[0] < _MAX_CITATION_RANGE
            ):
                indexes.update(range(bounds[0], bounds[1] + 1))
            else:
                indexes.update(bounds)
    return indexes


_RATE_OR_DURATION_RE = re.compile(
    # (?!\w) instead of \b: a trailing \b never matches after "%", which silently skipped every rate.
    r"\b(\d+(?:[.,]\d+)?)\s*(%|phần\s+trăm|năm|tháng|ngày)(?!\w)",
    re.IGNORECASE,
)
_DOC_NUMBER_SPAN_RE = re.compile(
    r"(?<![\d/])\d{1,4}/(?:19|20)\d{2}(?:/[\w\-]+)?", re.IGNORECASE
)
_STRUCTURAL_REF_ITEM = r"(?:[ivxlcdm]+|\d{1,3})\b"
_STRUCTURAL_REF_ITEM_GUARD = (
    r"(?!\s*(?:%|phần\s+trăm|tỷ|triệu|nghìn|ngàn|đồng|vnđ|vnd|usd|eur|jpy|gbp|cny|đô|"
    r"năm|tháng|quý|tuần|ngày|giờ|phút|giây|lần|người|cái|chiếc|bộ|tờ|bản|trang|bậc|mức|"
    r"hồ\s+sơ|hợp\s+đồng|chứng\s+từ|hóa\s+đơn|đến\s+\d|tới\s+\d|[.,/\-–]\d|[-–]\s*\d))"
)
_STRUCTURAL_REF_LEGAL_TAIL = (
    r"chương|mục|điều|khoản|điểm|của|tại|trong|thuộc|nêu|trên|dưới|sau|này|đó|đối\s+với|"
    r"quy\s+định|nghị\s+định|thông\s+tư|luật|pháp\s+lệnh|về|áp\s+dụng|"
    r"được\s+(?:áp\s+dụng|quy\s+định|nêu|hướng\s+dẫn|sửa\s+đổi|bổ\s+sung)|"
    r"(?:và|hoặc)\s+(?:các\s+)?(?:chương|mục|điều|khoản|điểm)"
)
_STRUCTURAL_REF_CONJ_END = (
    rf"(?=\s*(?:$|[,.;:)\]\[]|[-–](?!\s*\d)|(?:{_STRUCTURAL_REF_LEGAL_TAIL})\b))"
)
_STRUCTURAL_REF_COMMA_END = (
    rf"(?=\s*(?:$|,(?!\s*\d)|[.;:)\]\[]|[-–](?!\s*\d)|(?:{_STRUCTURAL_REF_LEGAL_TAIL})\b))"
)
# Match single or multi-item structural references (e.g. "các khoản 2, 3 và 5") without consuming amounts, dates, or ranges.
_STRUCTURAL_REF_RE = re.compile(
    r"\b(?:các\s+)?(?:chương|mục|điều|khoản|điểm)\s+[ivxlcdm\d]+\b"
    r"(?:"
    rf"(?:\s*,\s*{_STRUCTURAL_REF_ITEM}{_STRUCTURAL_REF_ITEM_GUARD})*"
    rf"\s+(?:và|hoặc)\s+{_STRUCTURAL_REF_ITEM}{_STRUCTURAL_REF_ITEM_GUARD}{_STRUCTURAL_REF_CONJ_END}"
    rf"|(?:\s*,\s*{_STRUCTURAL_REF_ITEM}{_STRUCTURAL_REF_ITEM_GUARD})+{_STRUCTURAL_REF_COMMA_END}"
    r")?",
    re.IGNORECASE,
)
_SCALED_SOURCE_AMOUNT_RE = re.compile(
    r"\b(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)\b", re.IGNORECASE
)
# Exclude bare "năm" because "năm" means "year" in tax law and would falsely authorize "5".
_VIETNAMESE_NUMBER_UNIT_RE = re.compile(
    r"\b(một|hai|ba|bốn|sáu|bảy|tám|chín|mười)\s+(?:năm|tháng|ngày|triệu|tỷ)\b",
    re.IGNORECASE,
)
_VIETNAMESE_NUMBER_WORDS = {
    "một": "1",
    "hai": "2",
    "ba": "3",
    "bốn": "4",
    "sáu": "6",
    "bảy": "7",
    "tám": "8",
    "chín": "9",
    "mười": "10",
}
_NEGATION_MARKERS = (
    "không đúng",
    "chưa đúng",
    "sai",
    "không phải",
    "không có quy định",
    "không quy định",
    "không giới hạn",
    "không áp dụng",
    "không bị giới hạn",
    "không được trừ",
    "không được tính",
)
_CLAUSE_SPLIT_RE = re.compile(
    r"[.;\n]+|\b(?:nhưng|tuy\s+nhiên|mặt\s+khác|còn\s+lại|ngoài\s+ra)\b", re.IGNORECASE
)
_EXCESS_PORTION_RE = re.compile(
    r"(?:"
    r"\b(?:phần|khoản|mức|chi\s+phí|khấu\s+hao)[^.;\n]{0,60}\bvượt\b"
    r"|\bvượt\s+(?:mức|trên|quá)\b"
    r"|\bphần\s+(?:trên|vượt)\b"
    r"|\b(?:từ|trên)\s+\d+(?:[.,]\d+)?\s*(?:tỷ|triệu)?\s*(?:–|-|đến)\s*\d+"
    r")",
    re.IGNORECASE,
)
_NON_DEDUCTIBLE_RE = re.compile(
    r"\bkhông\s+(?:được\s+trừ|tính\s+vào\s+chi\s+phí\s+được\s+trừ|được\s+tính\s+vào\s+chi\s+phí)\b",
    re.IGNORECASE,
)
_DEDUCTIBLE_RE = re.compile(
    r"\b(?:được\s+trừ|tính\s+vào\s+chi\s+phí\s+được\s+trừ)\b", re.IGNORECASE
)


def is_negated_clause(clause: str) -> bool:
    lowered = clause.lower()
    return any(marker in lowered for marker in _NEGATION_MARKERS)


def allowed_document_numbers_from_chunks(used_chunks: list) -> set[str]:
    """Collect normalized legal document numbers strictly from the chunks actually cited."""
    allowed: set[str] = set()
    for hit in used_chunks:
        payload = hit.payload or {}
        for key in ("document_number", "document_title", "doc_title", "text_content"):
            allowed |= extract_document_numbers(str(payload.get(key) or ""))
    return allowed


def _source_numeric_values(used_chunks: list) -> set[str]:
    """Extract substantive numeric values from used chunk bodies, excluding structural Điều/Khoản labels."""
    combined = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in used_chunks
    ).lower()
    combined = _STRUCTURAL_REF_RE.sub(" ", _DOC_NUMBER_SPAN_RE.sub(" ", combined))

    values = {normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(combined)}
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(combined):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            values |= money_representations(parsed * UNIT_SCALE_VND[unit.lower()])
    for word in _VIETNAMESE_NUMBER_UNIT_RE.findall(combined):
        if digit := _VIETNAMESE_NUMBER_WORDS.get(word.lower()):
            values.add(digit)
    return values


def _nearby_years(period_numbers: set[str]) -> set[str]:
    """Years a grounded answer may derive from the period: filing deadlines and loss carry-forward (up to 5 years)."""
    years = [
        int(tok) for tok in period_numbers if len(tok) == 4 and 1900 <= int(tok) <= 2100
    ]
    if not years:
        return set()
    return {str(y) for y in range(min(years) - 5, max(years) + 6)}



def _chunks_text(*chunk_lists: list | None) -> str:
    return " ".join(
        str((hit.payload or {}).get("text_content") or "")
        for chunks in chunk_lists
        for hit in (chunks or [])
    )


def figures_in_text(text: str) -> set[str]:
    """Normalized numbers of a service-written note, with money amounts in every written form."""
    clean = _DOC_NUMBER_SPAN_RE.sub(" ", text or "")
    figures = {normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(clean)}
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(clean.lower()):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            figures |= money_representations(parsed * UNIT_SCALE_VND[unit.lower()])
    return figures


_MAX_BACKFILLED_SOURCES = 2



def _same_lead_word(conclusion: str, hit, figure: str) -> bool:
    """True when the word right before the figure in the conclusion also precedes it in the chunk.

    "là 20%" in the answer matches "là 20%" in the rate clause, but "giảm 20%" does not, so a wrong
    figure is not accepted just because the same number appears elsewhere in the context.
    """
    strip_leading_zero = lambda s: re.sub(r"\b0+(\d)", r"\1", s)
    chunk = strip_leading_zero(
        " ".join(str((hit.payload or {}).get("text_content") or "").lower().split())
    )
    norm_fig = strip_leading_zero(figure.lower())
    # Stop only at a longer number ("20" in "20,5" or "20.5"), not at a sentence-ending period ("là 20%.").
    leads = re.findall(
        r"(\w+)\s+" + re.escape(norm_fig) + r"(?!\d|[.,]\d)",
        strip_leading_zero(" ".join(conclusion.lower().split())),
    )
    return any(f"{lead} {norm_fig}" in chunk for lead in leads)


_WORD_RE = re.compile(r"[^\W\d_]+")
# Words shared by most CIT questions and law items; a phrase made only of them says nothing about the topic.
_GENERIC_WORDS = frozenset(
    "chi phí được trừ có không tính vào thu nhập chịu thuế xác định doanh nghiệp công ty tndn khoản các khi này "
    "phải sản xuất kinh hoạt động năm của cho và là với trong đã bị người lao hợp trường quy theo đối tượng".split()
)
# The question's wording and the law's wording for the same expense.
_QUESTION_SYNONYMS = tuple(metadata.term_aliases.items())


def canonical_terms(text: str) -> str:
    """Normalize known equivalent terms without changing source quotes or numbers."""
    value = " ".join(text.lower().split())
    for alias, term in _QUESTION_SYNONYMS:
        value = re.sub(r"(?<!\w)" + re.escape(alias) + r"(?!\w)", lambda _: term, value)
    return value


def _topic_phrases(text: str, size: int) -> set[str]:
    """Word n-grams of the text that contain at least one topic word."""
    words = _WORD_RE.findall((text or "").lower())
    grams = (words[i : i + size] for i in range(len(words) - size + 1))
    return {" ".join(g) for g in grams if not all(w in _GENERIC_WORDS for w in g)}


