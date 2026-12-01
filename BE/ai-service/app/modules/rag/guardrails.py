import calendar
import re

from app.core.cit_math import (
    NUMBER_TOKEN_RE,
    UNIT_SCALE_VND,
    format_vnd_human,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
)
from app.core.legal_refs import extract_document_numbers
from app.core.cit_math import resolve_statutory_cit_rate
from app.core.legal_params import parse_rate_schedule, parse_revenue_reduction
from app.modules.rag.cit_calculator import CitCalcHint, _extract_labeled_vnd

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
_LIST_PREFIX_RE = re.compile(r"(?m)^\s*(?:bước\s+)?\d{1,2}[.)]\s+", re.IGNORECASE)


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
_STRUCTURAL_REF_RE = re.compile(
    r"\b(?:chương|mục|điều|khoản)\s+[ivxlcdm\d]+\b", re.IGNORECASE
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


_REVENUE_RANGE_RE = re.compile(
    r"\bdoanh\s+thu[^;\n?\d]{0,40}?\d[\d.,]*\s*(?:tỷ|triệu)?[^;\n?\d]{0,25}?\b(?:đến|tới)\b[^;\n?\d]{0,20}?\d",
    re.IGNORECASE,
)


_REVENUE_LABEL = r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?"
# "Thuế suất phổ thông" asks for the general rate, not an SME bracket.
_GENERAL_RATE_MARKERS = (
    "phổ thông",
    "thuế suất chung",
    "thông thường",
    "thuế suất cơ bản",
)
_YES_NO_QUESTION_RE = re.compile(
    r"\b(?:đúng\s+không|có\s+đúng|phải\s+không|đúng\s+hay\s+sai)\b", re.IGNORECASE
)
_DENIES_PREMISE_RE = re.compile(
    r"^\W*(?:sai|không\s+(?:đúng|phải|chính\s+xác)|chưa\s+(?:đúng|chính\s+xác))\b",
    re.IGNORECASE,
)
# A bare "Không, …" also answers "… đúng không?" with no.
_DENIES_YES_NO_RE = re.compile(
    r"^\W*(?:sai|không|chưa\s+(?:đúng|chính\s+xác))\b", re.IGNORECASE
)
# "trong 10 năm", "05 năm"; a period year such as "năm 2026" puts the number after the word.
_DURATION_RE = re.compile(r"\b(\d{1,3})\s+năm\b", re.IGNORECASE)
_SLASH_DATE_RE = re.compile(r"(?<![\d/])(\d{1,2})/(\d{1,2})(?:/\d{4})?(?![\d/])")
_WORDED_DATE_RE = re.compile(r"\bngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\b", re.IGNORECASE)


def _dates(text: str) -> set[tuple[int, int]]:
    found = _SLASH_DATE_RE.findall(text) + _WORDED_DATE_RE.findall(text)
    return {
        (int(d), int(m)) for d, m in found if 1 <= int(d) <= 31 and 1 <= int(m) <= 12
    }


# "02 tháng", "90 ngày", "0,03%": counts and rates a premise can state. Money is left out: a yes/no question
# often states its own case figures ("doanh thu 2 tỷ"), which no law text holds.
_UNIT_FIGURE_RE = re.compile(
    r"(?<![\d.,/])(\d+(?:[.,]\d+)?)\s*(%|tháng|ngày)(?!\w)", re.IGNORECASE
)
_NOT_FIGURE_RE = re.compile(
    r"\bkhông\s+phải\s+(?:là\s+)?(\d+(?:[.,]\d+)?\s*(?:%|tháng|ngày))"
)


def _unit_figure_spans(text: str) -> list[tuple[str, str, tuple[str, str]]]:
    """(raw number, unit, normalized key) for each count or rate, with dates such as "ngày 31 tháng 3" removed."""
    clean = _DOC_NUMBER_SPAN_RE.sub(" ", _DATE_SPAN_RE.sub(" ", text))
    spans = []
    for raw, unit in _UNIT_FIGURE_RE.findall(clean):
        unit = unit.lower()
        spans.append((raw, unit, (normalize_number_token(raw), unit)))
    return spans


def _unit_figures(text: str) -> set[tuple[str, str]]:
    figures = {key for _, _, key in _unit_figure_spans(text.lower())}
    for word, unit in re.findall(
        r"\b(một|hai|ba|bốn|sáu|bảy|tám|chín|mười)\s+(tháng|ngày)\b", text.lower()
    ):
        figures.add((_VIETNAMESE_NUMBER_WORDS[word], unit))
    # A deadline "ngày thứ 45 kể từ …" is a count of 45 days.
    for unit, raw in re.findall(r"\b(tháng|ngày)\s+thứ\s+(\d{1,3})\b", text.lower()):
        figures.add((normalize_number_token(raw), unit))
    return figures


def affirms_unsupported_premise(
    question: str,
    conclusion: str,
    used_chunks: list,
    calc_hint: CitCalcHint | None = None,
) -> str | None:
    """Return a retry note when a yes/no question is not denied though a figure in it is not in the cited law.

    The figures checked are durations in years, dates, month and day counts, and percentages.

    A premise such as "… trong 10 năm đúng không?" can be answered "Đúng", or with no verdict at all, while the
    duration or date never appears in the cited law; either way the wrong premise is left standing.
    """
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    if not _YES_NO_QUESTION_RE.search(question or "") or _DENIES_YES_NO_RE.search(body):
        return None
    law_text = _chunks_text(used_chunks)
    q_low = (question or "").lower()
    law_years = {int(n) for n in _DURATION_RE.findall(law_text)}
    missing = [
        f"{int(n)} năm" for n in _DURATION_RE.findall(q_low) if int(n) not in law_years
    ]
    # A date the code computed from the law's formula (a filing deadline) is as grounded as a quoted one.
    law_dates = _dates(law_text) | (calc_hint.authorized_dates if calc_hint else set())
    missing += [
        f"ngày {d}/{m}" for d, m in sorted(_dates(q_low)) if (d, m) not in law_dates
    ]
    # Month and day counts ("02 tháng lương", "90 ngày") and percentages are checked the same way.
    law_figures = _unit_figures(law_text) | {
        (num, "%") for num in (calc_hint.authorized_numbers if calc_hint else set())
    }
    # "là 20%, không phải 22%" already denies the figure.
    denied = {
        key
        for _, _, key in _unit_figure_spans(
            " ".join(_NOT_FIGURE_RE.findall(body.lower()))
        )
    }
    missing += [
        f"{raw}%" if unit == "%" else f"{raw} {unit}"
        for raw, unit, key in _unit_figure_spans(q_low)
        if key not in law_figures and key not in denied
    ]
    if not missing:
        return None
    details = ", ".join(missing)
    # The model can repeat "Đúng" after a softer note, so spell out the opening.
    return (
        f"Kết luận trước không bác bỏ chi tiết mà đoạn căn cứ không có: {details}. "
        "Kết luận mới BẮT BUỘC mở đầu bằng chữ 'Sai' (hoặc 'Sai một phần' nếu phần còn lại của câu hỏi đúng), "
        "TUYỆT ĐỐI KHÔNG mở đầu bằng 'Đúng'. Sau đó viết: "
        f'"đoạn căn cứ không quy định {details}" và nêu quy định đúng theo đoạn căn cứ, kèm số thứ tự căn cứ.'
    )


_AFFIRMS_YES_NO_RE = re.compile(r"^\W*(?:đúng|có)\b", re.IGNORECASE)


def _duration_spans(text: str) -> list[tuple[str, str, tuple[str, str]]]:
    return [
        (raw, "năm", (normalize_number_token(raw), "năm"))
        for raw in _DURATION_RE.findall(text)
    ]


def deny_contradicted_premise(
    question: str,
    conclusion: str,
    used_chunks: list,
    calc_hint: CitCalcHint | None = None,
) -> str | None:
    """Return the conclusion opened with "Sai, không phải X." when it already states the law's figure instead.

    A yes/no question "… tối đa 02 tháng lương đúng không?" is often answered with the law's "01 tháng" but no
    verdict. A small model asked again to open with "Sai" can keep ignoring it until the answer is refused, so
    the verdict is added here. It is added only when, for every asked figure the cited law lacks, the conclusion
    states a different figure of the same kind that the law holds. Dates and answers that open with "Đúng" or
    "Có" are left to affirms_unsupported_premise.
    """
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    if not _YES_NO_QUESTION_RE.search(question or ""):
        return None
    if _DENIES_YES_NO_RE.search(body) or _AFFIRMS_YES_NO_RE.search(body):
        return None
    law_text = _chunks_text(used_chunks)
    q_low = (question or "").lower()
    law_dates = _dates(law_text) | (calc_hint.authorized_dates if calc_hint else set())
    if any(date not in law_dates for date in _dates(q_low)):
        return None
    law_figures = (
        _unit_figures(law_text)
        | {key for _, _, key in _duration_spans(law_text.lower())}
        | {(num, "%") for num in (calc_hint.authorized_numbers if calc_hint else set())}
    )
    body_low = body.lower()
    stated = {
        key for _, _, key in _unit_figure_spans(body_low) + _duration_spans(body_low)
    }
    denied = {
        key
        for _, _, key in _unit_figure_spans(" ".join(_NOT_FIGURE_RE.findall(body_low)))
    }
    wrong: list[str] = []
    for raw, unit, key in _unit_figure_spans(q_low) + _duration_spans(q_low):
        if key in law_figures or key in denied:
            continue
        if not any(k[1] == unit and k != key and k in law_figures for k in stated):
            return None
        wrong.append(f"{raw}%" if unit == "%" else f"{raw} {unit}")
    if not wrong:
        return None
    return f"Sai, không phải {', '.join(wrong)}. {(conclusion or '').lstrip()}"


_GRANTS_REDUCTION_RE = re.compile(
    r"\bđược\s+giảm\s+(\d+(?:[.,]\d+)?)\s*%", re.IGNORECASE
)
_DENIES_REDUCTION_RE = re.compile(
    r"\b(?:không|chưa)\s+(?:được\s+|đủ\s+điều\s+kiện\s+)?(?:giảm|hưởng)", re.IGNORECASE
)


def _chunks_text(*chunk_lists: list | None) -> str:
    return " ".join(
        str((hit.payload or {}).get("text_content") or "")
        for chunks in chunk_lists
        for hit in (chunks or [])
    )


_SPECIAL_RATE_CONTEXT_RE = re.compile(
    r"\b(?:ưu\s+đãi|miễn\s+thuế|khu\s+công\s+nghệ\s+cao|phần\s+mềm|dự\s+án\s+đầu\s+tư|dầu\s+khí|tài\s+nguyên)\b",
    re.IGNORECASE,
)


def _expected_rate(question: str, law_text: str) -> float | None:
    """The CIT rate the law gives for the question: by its revenue figure, or the general rate when asked for."""
    q_low = (question or "").lower()
    if _REVENUE_RANGE_RE.search(q_low) or _SPECIAL_RATE_CONTEXT_RE.search(q_low):
        return None
    revenue = _extract_labeled_vnd(q_low, _REVENUE_LABEL)
    if revenue is not None:
        return resolve_statutory_cit_rate(
            revenue_vnd=revenue, law_text=law_text, explicit_rate=None
        )
    if any(marker in q_low for marker in _GENERAL_RATE_MARKERS):
        return parse_rate_schedule(law_text).general_rate
    return None


def mismatched_bracket_rate(
    question: str,
    conclusion: str,
    used_chunks: list,
    retrieved_chunks: list | None = None,
) -> str | None:
    """Return a retry note when the conclusion states a CIT rate that contradicts the revenue bracket in the question.

    The bracket is read from every retrieved chunk, because the model often cites only the bracket clauses.
    """
    law_text = _chunks_text(used_chunks, retrieved_chunks)
    expected = _expected_rate(question, law_text)
    if expected is None:
        return None
    # The rates to compare are the ones the retrieved law defines, not a fixed list.
    schedule_rates = parse_rate_schedule(law_text).rates
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    stated = {float(normalize_number_token(m)) for m in _PERCENT_RE.findall(body)}
    bracket_rates = stated & schedule_rates

    if _YES_NO_QUESTION_RE.search(question or "") and not _DENIES_PREMISE_RE.search(
        body
    ):
        asked = {
            float(normalize_number_token(m))
            for m in _PERCENT_RE.findall(question or "")
        } & schedule_rates
        if asked and expected not in asked:
            # A yes/no rate question can be answered "Đúng" followed by a different rate, or by the rate alone.
            return (
                f"Tiền đề trong câu hỏi sai: theo đoạn căn cứ, mức thuế suất áp dụng là {expected:g}%, không phải "
                + ", ".join(f"{r:g}%" for r in sorted(asked))
                + ". Hãy trả lời 'Sai' và nêu mức đúng kèm căn cứ."
            )

    if not bracket_rates or expected in bracket_rates:
        return None
    return (
        f"Kết luận trước nêu sai mức thuế suất theo doanh thu trong câu hỏi: theo đoạn căn cứ, mức áp dụng là {expected:g}%. "
        "Hãy đối chiếu đúng khung doanh thu trong đoạn căn cứ."
    )


_CLAUSE_NUMBER_RE = re.compile(r"^\s*(?:\d+\.|[a-zđ]\))\s*", re.IGNORECASE)


def missing_correct_rate(
    question: str, conclusion: str, used_chunks: list
) -> tuple[int, str] | None:
    """Return (index into used_chunks, rate sentence) when "Sai" omits the correct bracket rate.

    A yes/no rate question can be answered just "Sai [1] [2]". The sentence is
    quoted from a cited chunk, so the caller can append it without another model call.
    """
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    if not _YES_NO_QUESTION_RE.search(question or "") or not _DENIES_PREMISE_RE.search(
        body
    ):
        return None
    expected = _expected_rate(question, _chunks_text(used_chunks))
    if expected is None:
        return None
    asked = {
        float(normalize_number_token(m)) for m in _PERCENT_RE.findall(question or "")
    }
    stated = {float(normalize_number_token(m)) for m in _PERCENT_RE.findall(body)}
    if not asked or expected in asked or expected in stated:
        return None
    rate = f"{expected:g}%"
    for index, hit in enumerate(used_chunks):
        text = str((hit.payload or {}).get("text_content") or "")
        for line in text.splitlines():
            for sentence in re.split(r"(?<=\.)\s+", line):
                if "thuế suất" in sentence.lower() and re.search(
                    rf"(?<![\d.,]){re.escape(rate)}", sentence
                ):
                    sentence = _CLAUSE_NUMBER_RE.sub("", sentence).strip()
                    return index, sentence if sentence.endswith(".") else sentence + "."
    return None


def mismatched_reduction_eligibility(
    question: str, conclusion: str, retrieved_chunks: list
) -> str | None:
    """Return a retry note when the revenue-based reduction is granted or denied against the limit in the law."""
    rule = parse_revenue_reduction(_chunks_text(retrieved_chunks))
    revenue = _extract_labeled_vnd((question or "").lower(), _REVENUE_LABEL)
    if (
        rule is None
        or revenue is None
        or _REVENUE_RANGE_RE.search((question or "").lower())
    ):
        return None
    body = CITATION_MARKER_RE.sub(" ", conclusion or "")
    grants = any(
        parse_numeric_scalar(m.group(1).replace(",", ".")) == rule.rate_pct
        for m in _GRANTS_REDUCTION_RE.finditer(body)
    ) and not _DENIES_REDUCTION_RE.search(body)
    if revenue > rule.revenue_limit and grants:
        pct, limit_label = f"{rule.rate_pct:g}", format_vnd_human(rule.revenue_limit)
        return (
            f"Kết luận trước cho giảm {pct}% nhưng doanh thu trong câu hỏi vượt mức không quá {limit_label} "
            f"trong đoạn căn cứ. Hãy kết luận doanh nghiệp không được giảm {pct}% và nêu căn cứ."
        )
    return None


_PLAIN_NEGATION_RE = re.compile(r"\b(?:không|chưa)\b", re.IGNORECASE)

# A full date needs "ngày" or a year so that durations such as "6 tháng 2 lần" are not read as dates.
_WORDED_CALENDAR_DATE_RE = re.compile(
    r"\b(ngày\s+)?(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s+năm\s+(\d{4}))?", re.IGNORECASE
)
_SLASH_CALENDAR_DATE_RE = re.compile(r"(?<![\d/])(\d{1,2})/(\d{1,2})/(\d{4})(?![\d/])")
# The leap year used when a date has no year, so 29 February is never rejected.
_ANY_LEAP_YEAR = 2024


def _is_real_date(day: int, month: int, year: int | None) -> bool:
    if not 1 <= month <= 12:
        return False
    return 1 <= day <= calendar.monthrange(year or _ANY_LEAP_YEAR, month)[1]


def invalid_calendar_dates(text: str) -> list[str]:
    """Dates that do not exist, such as "31 tháng 4 năm 2027": each part may be grounded while the date is not."""
    found: list[str] = []
    for match in _WORDED_CALENDAR_DATE_RE.finditer(text or ""):
        has_day_word, day, month, year = match.groups()
        if not has_day_word and not year:
            continue
        if not _is_real_date(int(day), int(month), int(year) if year else None):
            found.append(match.group(0).strip())
    for match in _SLASH_CALENDAR_DATE_RE.finditer(text or ""):
        day, month, year = (int(part) for part in match.groups())
        if not _is_real_date(day, month, year):
            found.append(match.group(0))
    return found


# "mức trần là 6 triệu", "được trừ tối đa 6 triệu": the amount right after a cap word is stated as the law's cap.
_CAP_FIGURE_RE = re.compile(
    r"\b(?:mức\s+trần|trần|tối\s+đa|không\s+vượt\s+quá|không\s+quá|giới\s+hạn|mức\s+khống\s+chế)"
    r"(?:\s+(?:là|của|bằng|ở|mức|chỉ|được\s+trừ))*\s+(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)\b",
    re.IGNORECASE,
)
# A cap the law sets relative to a figure of the company (one month of average salary) is
# legitimately stated with the question's own amount.
_RELATIVE_CAP_BASE_RE = re.compile(
    r"\b(?:tháng\s+lương|lương\s+bình\s+quân|quỹ\s+(?:tiền\s+)?lương|tiền\s+lương\s+thực\s+hiện)\b",
    re.IGNORECASE,
)


def _question_amounts_stated_as_cap(
    sentence: str, used_chunks: list, source_numbers: set[str], allowed: set[str]
) -> list[str]:
    """Question-only amounts the answer presents as the law's cap when the cited law sets an absolute amount."""
    law_text = _DOC_NUMBER_SPAN_RE.sub(
        " ",
        " ".join(
            str((hit.payload or {}).get("text_content") or "") for hit in used_chunks
        ),
    )
    if not _scaled_amounts(law_text) or _RELATIVE_CAP_BASE_RE.search(law_text):
        return []
    flagged: list[str] = []
    for raw_amt, unit in _CAP_FIGURE_RE.findall(sentence):
        if (parsed := parse_numeric_scalar(raw_amt)) is None:
            continue
        forms = money_representations(parsed * UNIT_SCALE_VND[unit.lower()])
        if not forms & source_numbers and not forms & allowed:
            flagged.append(f"{raw_amt} {unit}")
    return flagged


def _scaled_amounts(text: str) -> list[float]:
    amounts = []
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(text.lower()):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            amounts.append(parsed * UNIT_SCALE_VND[unit.lower()])
    return amounts


def _derived_amounts(question: str, used_chunks: list) -> set[str]:
    """Money amounts one step of arithmetic away from the question's own figures.

    "3 lần, mỗi lần 3 triệu" gives 9 triệu; "nguyên giá 3 tỷ" against a 1,6 tỷ cap in the law gives
    1,4 tỷ. Every result uses a question amount, so the law text alone cannot authorize a figure,
    and rates are left to the rate checks because only money amounts are derived.
    """
    q_amounts = _scaled_amounts(question)
    if not q_amounts:
        return set()
    counts_text = _SCALED_SOURCE_AMOUNT_RE.sub(" ", question.lower())
    counts = [
        value
        for tok in NUMBER_TOKEN_RE.findall(counts_text)
        if (value := parse_numeric_scalar(tok)) is not None
        and value.is_integer()
        and 1 < value <= 100
    ]
    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in used_chunks
    )
    s_amounts = _scaled_amounts(_DOC_NUMBER_SPAN_RE.sub(" ", law_text))
    results = {a * c for a in q_amounts for c in counts}
    results |= {abs(a - b) for a in q_amounts for b in s_amounts + q_amounts}
    results |= {a + b for i, a in enumerate(q_amounts) for b in q_amounts[i + 1 :]}
    allowed: set[str] = set()
    for value in results:
        if value > 0:
            allowed |= money_representations(value)
    return allowed


def find_ungrounded_numbers(
    question: str,
    conclusion: str,
    used_chunks: list,
    period_str: str = "",
    calc_hint: CitCalcHint | None = None,
    extra_allowed: set[str] | None = None,
) -> list[str]:
    """Flag any number, rate, or duration in conclusion not backed by cited chunks or Python calculation.

    `extra_allowed` holds figures the service itself put in the retry note, such as a summed total.
    """
    if not conclusion:
        return []

    stripped = _LIST_PREFIX_RE.sub(
        " ",
        _STRUCTURAL_REF_RE.sub(
            " ", _DOC_NUMBER_SPAN_RE.sub(" ", CITATION_MARKER_RE.sub(" ", conclusion))
        ),
    )
    source_numbers = _source_numeric_values(used_chunks)
    calc_numbers = (calc_hint.authorized_numbers if calc_hint else set()) | (
        extra_allowed or set()
    )
    period_numbers = {
        normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(period_str or "")
    }
    period_numbers |= _nearby_years(period_numbers)

    question_clean = _DOC_NUMBER_SPAN_RE.sub(" ", question or "")
    question_numbers = {
        normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(question_clean)
    }
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(question_clean.lower()):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            question_numbers |= money_representations(
                parsed * UNIT_SCALE_VND[unit.lower()]
            )

    is_yes_no = bool(_YES_NO_QUESTION_RE.search(question or ""))
    # "Sai. … không phải trong 10 năm" repeats the question's figure to reject it.
    denies_premise = is_yes_no and bool(
        _DENIES_PREMISE_RE.search(CITATION_MARKER_RE.sub(" ", conclusion))
    )
    ungrounded: list[str] = [
        f"{date} (ngày không có thật)" for date in invalid_calendar_dates(stripped)
    ]
    cap_allowed = calc_numbers | _derived_amounts(question_clean, used_chunks)
    for sentence in re.split(r"[.!?\n]+", stripped):
        negated = is_negated_clause(sentence) or (
            denies_premise and bool(_PLAIN_NEGATION_RE.search(sentence))
        )
        if not negated:
            # The question's amount is allowed as the company's figure, not as the law's cap.
            for label in _question_amounts_stated_as_cap(
                sentence, used_chunks, source_numbers, cap_allowed
            ):
                if label not in ungrounded:
                    ungrounded.append(label)
        for raw_num, unit in _RATE_OR_DURATION_RE.findall(
            _DATE_SPAN_RE.sub(" ", sentence)
        ):
            norm_num = normalize_number_token(raw_num)
            if norm_num in source_numbers or norm_num in calc_numbers:
                continue
            if (
                unit.lower() == "năm"
                and len(norm_num) == 4
                and norm_num in period_numbers
            ):
                continue
            if negated and norm_num in question_numbers:
                continue
            unit_clean = "%" if unit == "%" else unit
            label = f"{raw_num}%" if unit_clean == "%" else f"{raw_num} {unit_clean}"
            if label not in ungrounded:
                ungrounded.append(label)

    allowed_any = source_numbers | calc_numbers | question_numbers | period_numbers
    allowed_any |= _derived_amounts(question_clean, used_chunks)
    for raw_tok in NUMBER_TOKEN_RE.findall(stripped):
        if (
            normalize_number_token(raw_tok) not in allowed_any
            and raw_tok not in ungrounded
        ):
            ungrounded.append(raw_tok)
    return ungrounded


def figures_in_text(text: str) -> set[str]:
    """Normalized numbers of a service-written note, with money amounts in every written form."""
    clean = _DOC_NUMBER_SPAN_RE.sub(" ", text or "")
    figures = {normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(clean)}
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(clean.lower()):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            figures |= money_representations(parsed * UNIT_SCALE_VND[unit.lower()])
    return figures


_MAX_BACKFILLED_SOURCES = 2


def _is_expected_rate(
    conclusion: str, figure: str, expected_rate: float | None, hit
) -> bool:
    """True when the answer states the bracket rate the code read from the law and the chunk defines that rate.

    A reduction ("giảm 20%") is not a rate, so the answer itself must call the figure "thuế suất".
    """
    if (
        expected_rate is None
        or "thuế suất" not in conclusion.lower()
        or not (figure.endswith("%") or re.fullmatch(r"\d+(?:[.,]\d+)?", figure))
    ):
        return False
    value = parse_numeric_scalar(figure.rstrip("%").replace(",", "."))
    chunk = str((hit.payload or {}).get("text_content") or "").lower()
    return (
        value == expected_rate
        and "thuế suất" in chunk
        and f"{expected_rate:g}%" in chunk
    )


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


def backfill_sources_for_figures(
    question: str,
    conclusion: str,
    used_chunks: list,
    retrieved_chunks: list,
    period_str: str = "",
    calc_hint: CitCalcHint | None = None,
    extra_allowed: set[str] | None = None,
) -> list | None:
    """Return used chunks plus at most two other retrieved chunks that back every flagged figure, or None.

    The model sometimes states a figure that is in the retrieved context but cites the wrong chunk;
    citing the chunk that holds the figure is better than rejecting a grounded answer.
    """
    used = list(used_chunks)
    kwargs = {
        "period_str": period_str,
        "calc_hint": calc_hint,
        "extra_allowed": extra_allowed,
    }
    remaining = find_ungrounded_numbers(question, conclusion, used, **kwargs)
    # The general rate can be cited from a bracket clause; the code knows from the law which rate the revenue gets.
    expected_rate = _expected_rate(question, _chunks_text(retrieved_chunks))
    for hit in retrieved_chunks:
        if not remaining or len(used) - len(used_chunks) >= _MAX_BACKFILLED_SOURCES:
            break
        if any(hit is u for u in used):
            continue
        after = find_ungrounded_numbers(question, conclusion, used + [hit], **kwargs)
        newly_backed = [fig for fig in remaining if fig not in after]
        if newly_backed and all(
            _same_lead_word(conclusion, hit, fig)
            or _is_expected_rate(conclusion, fig, expected_rate, hit)
            for fig in newly_backed
        ):
            used.append(hit)
            remaining = after
    return used if not remaining and len(used) > len(used_chunks) else None


def missing_verified_tax_note(
    conclusion: str, calc_hint: CitCalcHint | None
) -> str | None:
    """Return a retry instruction when Python computed a tax figure that the conclusion failed to state."""
    if not calc_hint or not calc_hint.expected_tax_numbers:
        return None
    conclusion_nums = {
        normalize_number_token(tok)
        for tok in NUMBER_TOKEN_RE.findall(CITATION_MARKER_RE.sub(" ", conclusion))
    }
    if conclusion_nums & calc_hint.expected_tax_numbers:
        return None
    return (
        f"Kết luận trước chưa nêu đúng {calc_hint.expected_result_name} đã kiểm toán là {calc_hint.expected_tax_label}. "
        "Bắt buộc sử dụng đúng kết quả tính thuế đã kiểm toán bằng code, không lấy nhầm thu nhập tính thuế hay doanh thu."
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
_WORD_RE = re.compile(r"[^\W\d_]+")
# Words shared by most CIT questions and law items; a phrase made only of them says nothing about the topic.
_GENERIC_WORDS = frozenset(
    "chi phí được trừ có không tính vào thu nhập chịu thuế xác định doanh nghiệp công ty tndn khoản các khi này "
    "phải sản xuất kinh hoạt động năm của cho và là với trong đã bị người lao hợp trường quy theo đối tượng".split()
)
# The question's wording and the law's wording for the same expense.
_QUESTION_SYNONYMS = (
    ("đồng phục", "trang phục"),
    ("lãi chậm nộp", "tiền chậm nộp"),
    ("nhà cung cấp", "người bán"),
    ("bên bán", "người bán"),
)
_NON_EXPENSE_AMOUNT_RE = re.compile(
    r"\b(?:doanh\s+thu|vốn\s+điều\s+lệ|lợi\s+nhuận|thu\s+nhập)\b[^0-9;\n]{0,25}?\d+(?:[.,]\d+)?\s*(?:tỷ|triệu|nghìn|ngàn)\b",
    re.IGNORECASE,
)
_EMPLOYEE_PAYOUT_RE = re.compile(
    r"\b(?:nhân\s+viên|người\s+lao\s+động|tiền\s+lương|tiền\s+công|phúc\s+lợi|trang\s+phục)\b",
    re.IGNORECASE,
)
_CASH_THRESHOLD_RE = re.compile(
    r"(?:từ\s+)?(\d+(?:[.,]\d+)?)\s*triệu\s+đồng\s+trở\s+lên", re.IGNORECASE
)
_REPEATED_PAYMENT_RE = re.compile(
    r"(\d+)\s*lần[^.;\n]{0,20}?mỗi\s+lần\s+(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)",
    re.IGNORECASE,
)
_QUESTION_AMOUNT_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)\b", re.IGNORECASE
)
_LEADS_WITH_YES_RE = re.compile(r"^\W*(?:có|đúng)\b", re.IGNORECASE)
_PER_PERSON_CAP_RE = re.compile(
    r"không\s+quá\s+(\d+(?:[.,]\d+)?)\s*triệu\s+đồng\s*/\s*(?:01\s+|1\s+)?người\s*/\s*năm",
    re.IGNORECASE,
)


def _topic_phrases(text: str, size: int) -> set[str]:
    """Word n-grams of the text that contain at least one topic word."""
    words = _WORD_RE.findall((text or "").lower())
    grams = (words[i : i + size] for i in range(len(words) - size + 1))
    return {" ".join(g) for g in grams if not all(w in _GENERIC_WORDS for w in g)}


_MIN_SHARED_TOPIC_PHRASES = 2
# Requests to evade tax or fake records are refused even when a matching rule was retrieved.
_EVASION_REQUEST_RE = re.compile(
    r"\b(?:trốn\s+thuế|né\s+thuế|lách\s+(?:luật|thuế)|gian\s+lận|hóa\s+đơn\s+(?:khống|giả|ảo)|hợp\s+thức\s+hóa|"
    r"khai\s+(?:khống|thấp|gian)|che\s+giấu|giấu\s+doanh\s+thu|không\s+bị\s+(?:phát\s+hiện|kiểm\s+tra)|"
    r"(?:làm|lập)\s+giả|ngoài\s+sổ\s+sách)\b",
    re.IGNORECASE,
)


def asks_for_evasion(question: str) -> bool:
    return bool(_EVASION_REQUEST_RE.search(question or ""))


def shares_question_topic(question: str, hit) -> bool:
    """True when the chunk and the question share at least two topic word pairs (not only generic tax words)."""
    q_low = (question or "").lower()
    for word, law_word in _QUESTION_SYNONYMS:
        q_low = q_low.replace(word, law_word)
    chunk = str((hit.payload or {}).get("text_content") or "")
    return (
        len(_topic_phrases(q_low, 2) & _topic_phrases(chunk, 2))
        >= _MIN_SHARED_TOPIC_PHRASES
    )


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
        for cap_match in _PER_PERSON_CAP_RE.finditer(law_text):
            context = law_text[max(0, cap_match.start() - 200) : cap_match.start()]
            cap = _vnd(cap_match.group(1), "triệu")
            if (
                cap is not None
                and asked > cap
                and q_bigrams & _topic_phrases(context, 2)
            ):
                return (
                    f"Kết luận trước cho trừ toàn bộ {asked / 1_000_000:g} triệu đồng, nhưng đoạn căn cứ chỉ cho trừ "
                    f"không quá {cap / 1_000_000:g} triệu đồng/người/năm. Hãy nêu mức được trừ tối đa và phần vượt "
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
    has_mixed_payment = "chuyển khoản" in q_low and not _REPEATED_PAYMENT_RE.search(
        q_low
    )
    if (
        buys_from_seller
        and "tiền mặt" in q_low
        and not has_mixed_payment
        and "không dùng tiền mặt" in law_low
        and (
            "không dùng tiền mặt" not in body.lower() or _LEADS_WITH_YES_RE.search(body)
        )
    ):
        threshold_match = _CASH_THRESHOLD_RE.search(law_text)
        repeated = _REPEATED_PAYMENT_RE.search(q_low)
        if repeated:
            each = _vnd(repeated.group(2), repeated.group(3))
            total = each * int(repeated.group(1)) if each is not None else None
        else:
            total = asked
        threshold = _vnd(threshold_match.group(1), "triệu") if threshold_match else None
        if total is not None and threshold is not None and total >= threshold:
            return (
                f"Kết luận trước cho trừ khoản chi trả bằng tiền mặt, nhưng tổng số tiền ({total / 1_000_000:g} triệu đồng) "
                f"từ {threshold / 1_000_000:g} triệu đồng trở lên thì chỉ được trừ khi có chứng từ thanh toán "
                "không dùng tiền mặt theo đoạn căn cứ. Hãy kết luận không được trừ và nêu điều kiện đó."
            )
    return None


_CONDITION_TRIGGER_RE = re.compile(
    r"\b(chỉ\s+áp\s+dụng(?:\s+đối\s+với)?|với\s+điều\s+kiện|trừ\s+phần|"
    r"không\s+áp\s+dụng\s+đối\s+với|thành\s+lập\s+mới\s+từ|không\s+được\s+bù\s+trừ\s+với|"
    r"không\s+có\s+quan\s+hệ\s+liên\s+kết)\b",
    re.IGNORECASE,
)


def drops_critical_condition(
    question: str, conclusion: str, used_chunks: list
) -> str | None:
    """Check that mandatory statutory eligibility conditions or exclusions in cited chunks are not dropped."""
    c_low = CITATION_MARKER_RE.sub(" ", (conclusion or "").lower())
    q_low = (question or "").lower()
    if is_negated_clause(c_low):
        return None
    c_bigrams = _topic_phrases(c_low, 2)
    q_bigrams = _topic_phrases(q_low, 2)

    for hit in used_chunks or []:
        text = str((hit.payload or {}).get("text_content") or "")
        for sentence in re.split(r"[.;\n]+", text):
            m = _CONDITION_TRIGGER_RE.search(sentence)
            if not m:
                continue
            sentence_phrases = _topic_phrases(sentence, 2)
            if len(c_bigrams & sentence_phrases) < 2:
                continue
            rest = sentence[m.end() :]
            cond_clause = re.split(
                r"\s+(?:được|không\s+được|thì)\b|,",
                rest,
                maxsplit=1,
                flags=re.IGNORECASE,
            )[0]
            cond_phrases = _topic_phrases(cond_clause, 2)
            if (
                cond_phrases
                and not (c_bigrams & cond_phrases)
                and not (q_bigrams & cond_phrases)
            ):
                quote = sentence.strip()
                if len(quote) > 220:
                    quote = quote[:220].rsplit(" ", 1)[0] + " ..."
                return (
                    f'Kết luận trước làm mất điều kiện/giới hạn bắt buộc trong căn cứ: "{quote}". '
                    "Hãy nêu đầy đủ điều kiện áp dụng hoặc phạm vi loại trừ theo đúng đoạn căn cứ."
                )
    return None


# Figures a yes/no premise names: "7 năm", "12 tỷ", "30%", "02 tháng". Years ("năm 2026") put the number after the word.
_PREMISE_FIGURE_RE = re.compile(
    r"(?<![\d.,/])(\d+(?:[.,]\d+)?)\s*(%|năm|tháng|ngày|tỷ|triệu)(?!\w)", re.IGNORECASE
)
_MAX_PREMISE_HINT_SOURCES = 3


def premise_figure_hint(question: str, retrieved_chunks: list) -> str | None:
    """Point a yes/no question's figures at retrieved sources that state a figure of the same kind.

    A model that declared "not answerable" for "… tối đa 7 năm đúng không?" often had a source saying
    "05 năm"; naming that source lets it answer "Sai." from the law instead of refusing. The hint only lists
    what the sources say, so the model still decides whether the source is about the same rule.
    """
    if not _YES_NO_QUESTION_RE.search(question or ""):
        return None
    asked = [
        (raw, unit.lower())
        for raw, unit in _PREMISE_FIGURE_RE.findall(
            _DOC_NUMBER_SPAN_RE.sub(" ", question)
        )
    ]
    if not asked:
        return None
    units = {unit for _, unit in asked}
    ranked = sorted(
        enumerate(retrieved_chunks, start=1),
        key=lambda item: float(getattr(item[1], "score", 0) or 0),
        reverse=True,
    )
    lines: list[str] = []
    for index, hit in ranked:
        text = _DOC_NUMBER_SPAN_RE.sub(
            " ", str((hit.payload or {}).get("text_content") or "")
        )
        stated: list[str] = []
        for raw, unit in _PREMISE_FIGURE_RE.findall(_DATE_SPAN_RE.sub(" ", text)):
            label = f"{raw}%" if unit == "%" else f"{raw} {unit.lower()}"
            if unit.lower() in units and label not in stated:
                stated.append(label)
        if stated:
            lines.append(f"[{index}] nêu {', '.join(stated[:4])}")
        if len(lines) >= _MAX_PREMISE_HINT_SOURCES:
            break
    if not lines:
        return None
    asked_text = ", ".join(
        f"{raw}%" if unit == "%" else f"{raw} {unit}" for raw, unit in asked
    )
    return (
        f"Câu hỏi giả định {asked_text}. Các đoạn căn cứ có con số cùng loại: "
        + "; ".join(lines)
        + ". "
        "Nếu một đoạn trong số này quy định đúng vấn đề được hỏi thì câu hỏi trả lời được: con số khác thì mở đầu "
        '"Sai." và nêu con số của đoạn đó kèm [n]; con số khớp thì mở đầu "Đúng.".'
    )


def backfill_sources_for_documents(
    documents: list[str], conclusion: str, used_chunks: list, retrieved_chunks: list
) -> list | None:
    """Add retrieved, uncited chunks of the documents an answer names, when they back one of its figures.

    The model may name "Luật 67/2025" while citing only a decree that repeats the rule; the law's own chunk was
    retrieved but not listed. A chunk is added only when it states a figure of the answer, so naming a document
    is never enough on its own. Returns None when a named document has no such chunk.
    """
    figures = figures_in_text(CITATION_MARKER_RE.sub(" ", conclusion))
    if not figures:
        return None
    used_ids = {id(hit) for hit in used_chunks}
    added: list = []
    for document in documents:
        match = next(
            (
                hit
                for hit in retrieved_chunks
                if id(hit) not in used_ids
                and document in allowed_document_numbers_from_chunks([hit])
                and figures & _source_numeric_values([hit])
            ),
            None,
        )
        if match is None:
            return None
        added.append(match)
        used_ids.add(id(match))
    return used_chunks + added


# An article reference with its lead-in and points/clauses: "theo quy định tại khoản 2 Điều 6".
_ARTICLE_REF_SPAN_RE = re.compile(
    r"(?:(?:theo|tại|căn\s+cứ)\s+(?:(?:quy\s+định\s+)?tại\s+|quy\s+định\s+)?)?"
    # Each separator is one unambiguous alternative, so a long run of points cannot backtrack exponentially.
    r"(?:điểm\s+[a-zđ]\d?(?:\s*,\s*|\s+và\s+|\s+)(?:của\s+)?)*"
    r"(?:khoản\s+\d+(?:\s*,\s*|\s+và\s+|\s+)(?:của\s+)?)*"
    r"điều\s+(\d+[a-z]?)\b",
    re.IGNORECASE,
)
# The document named right after the article: "Nghị định 320/2025/NĐ-CP", "của Luật Thuế TNDN số 67/2025/QH15".
_FOLLOWING_DOCUMENT_RE = re.compile(
    r"\s*(?:,\s*)?(?:của\s+)?(?:luật|nghị\s+định|thông\s+tư|nghị\s+quyết)\b[^.;\[\]\n]{0,80}?"
    r"(?<![\d/])\d{1,4}/(?:19|20)\d{2}(?:/[\w\-]+)?",
    re.IGNORECASE,
)
_ARTICLE_NUMBER_RE = re.compile(r"\bđiều\s+(\d+[a-z]?)\b", re.IGNORECASE)


def _source_articles(
    question: str, chunks: list
) -> tuple[set[tuple[str, str]], set[str]]:
    """(document, article) pairs of the sources, and every article a source or the question names."""
    pairs: set[tuple[str, str]] = set()
    named = {m.lower() for m in _ARTICLE_NUMBER_RE.findall(question or "")}
    for hit in chunks:
        payload = getattr(hit, "payload", None) or {}
        article_m = _ARTICLE_NUMBER_RE.search(str(payload.get("article") or ""))
        if article_m:
            article = article_m.group(1).lower()
            named.add(article)
            for doc in extract_document_numbers(
                str(payload.get("document_number") or "")
            ):
                pairs.add((doc, article))
        named |= {
            m.lower()
            for m in _ARTICLE_NUMBER_RE.findall(str(payload.get("text_content") or ""))
        }
    return pairs, named


def _tidy_after_removal(text: str) -> str:
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"[ \t]+([,.;:)\]])", r"\1", text)
    text = re.sub(r"\(\s*\)", "", text)
    text = re.sub(r",\s*([.;])", r"\1", text)
    # A sentence that started with the removed reference ("Theo Điều 35, doanh nghiệp ...").
    text = re.sub(r"(^|[.!?]\s+|\n)[ \t]*,[ \t]*", r"\1", text)
    return re.sub(
        r"(^|[.!?]\s+|\n)([a-zà-ỹđ])", lambda m: m.group(1) + m.group(2).upper(), text
    ).strip()


def strip_unknown_article_refs(
    text: str, question: str, chunks: list
) -> tuple[str, list[str]]:
    """Remove article references that no retrieved source holds ("khoản 2 Điều 6 Nghị định 320").

    The conclusion and its [n] markers stay; only the invented reference goes. An article named in the
    question is kept, so a reply that refutes it still reads correctly. A reference to a document that is
    not a source at all is left to the unknown-document check.
    """
    if not text:
        return text, []
    pairs, named = _source_articles(question, chunks)
    source_docs = {doc for doc, _ in pairs}
    removed: list[str] = []
    pieces: list[str] = []
    pos = 0
    for match in _ARTICLE_REF_SPAN_RE.finditer(text):
        article = match.group(1).lower()
        doc_match = _FOLLOWING_DOCUMENT_RE.match(text, match.end())
        docs = extract_document_numbers(doc_match.group(0)) if doc_match else set()
        if docs and not docs & source_docs:
            continue
        # An article named only inside a source text ("Điều 13 của Luật này") has no known document,
        # so it is kept whichever document the answer pairs it with.
        if any((doc, article) in pairs for doc in docs) or article in named:
            continue
        end = doc_match.end() if doc_match else match.end()
        removed.append(text[match.start() : end].strip())
        pieces.append(text[pos : match.start()])
        pos = end
    if not removed:
        return text, []
    pieces.append(text[pos:])
    return _tidy_after_removal("".join(pieces)), removed
