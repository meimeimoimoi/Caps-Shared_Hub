"""Premise verification, rate-bracket matching, and critical-condition checks."""

import re

from app.core.cit_math import normalize_number_token
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.guardrails.common import (
    _DATE_SPAN_RE,
    _DOC_NUMBER_SPAN_RE,
    _VIETNAMESE_NUMBER_WORDS,
    CITATION_MARKER_RE,
    _chunks_text,
    _topic_phrases,
    is_negated_clause,
)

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


_PLAIN_NEGATION_RE = re.compile(r"\b(?:không|chưa)\b", re.IGNORECASE)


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
