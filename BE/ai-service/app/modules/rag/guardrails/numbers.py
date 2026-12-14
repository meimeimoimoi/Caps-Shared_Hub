"""Numerical grounding, calendar date validation, and figure source backfilling."""

import calendar
import re
from datetime import date

from app.core.cit_math import (
    NUMBER_TOKEN_RE,
    UNIT_SCALE_VND,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
)
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.guardrails.common import (
    _DATE_SPAN_RE,
    _DOC_NUMBER_SPAN_RE,
    _LIST_PREFIX_RE,
    _MAX_BACKFILLED_SOURCES,
    _RATE_OR_DURATION_RE,
    _SCALED_SOURCE_AMOUNT_RE,
    _STRUCTURAL_REF_RE,
    CITATION_MARKER_RE,
    _chunks_text,
    _nearby_years,
    _same_lead_word,
    _source_numeric_values,
    is_negated_clause,
)
from app.modules.rag.guardrails.premises import (
    _DENIES_PREMISE_RE,
    _PLAIN_NEGATION_RE,
    _YES_NO_QUESTION_RE,
)
from app.modules.rag.guardrails.rates import _expected_rate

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


def _derived_amounts(
    question: str,
    used_chunks: list,
    attachment_text: str | None = None,
) -> set[str]:
    """Money amounts one step of arithmetic away from the question's or attachment's own figures.

    "3 lần, mỗi lần 3 triệu" gives 9 triệu; "nguyên giá 3 tỷ" against a 1,6 tỷ cap in the law gives
    1,4 tỷ. Every result uses an input amount, so the law text alone cannot authorize a figure,
    and rates are left to the rate checks because only money amounts are derived.
    """
    combined_input = f"{question or ''} {_DOC_NUMBER_SPAN_RE.sub(' ', attachment_text or '')}".strip()
    q_amounts = _scaled_amounts(combined_input)
    if not q_amounts:
        return set()
    counts_text = _SCALED_SOURCE_AMOUNT_RE.sub(" ", combined_input.lower())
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
    attachment_text: str | None = None,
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

    attachment_clean = _DOC_NUMBER_SPAN_RE.sub(" ", attachment_text or "")
    attachment_numbers = {
        normalize_number_token(tok) for tok in NUMBER_TOKEN_RE.findall(attachment_clean)
    }
    for raw_amt, unit in _SCALED_SOURCE_AMOUNT_RE.findall(attachment_clean.lower()):
        if (parsed := parse_numeric_scalar(raw_amt)) is not None:
            attachment_numbers |= money_representations(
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
    derived = _derived_amounts(
        question_clean, used_chunks, attachment_text=attachment_clean
    )
    cap_allowed = calc_numbers | derived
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

    allowed_any = (
        source_numbers
        | calc_numbers
        | question_numbers
        | attachment_numbers
        | period_numbers
    )
    allowed_any |= derived
    for raw_tok in NUMBER_TOKEN_RE.findall(stripped):
        if (
            normalize_number_token(raw_tok) not in allowed_any
            and raw_tok not in ungrounded
        ):
            ungrounded.append(raw_tok)
    return ungrounded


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


def backfill_sources_for_figures(
    question: str,
    conclusion: str,
    used_chunks: list,
    retrieved_chunks: list,
    period_str: str = "",
    calc_hint: CitCalcHint | None = None,
    extra_allowed: set[str] | None = None,
    attachment_text: str | None = None,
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
        "attachment_text": attachment_text,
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
