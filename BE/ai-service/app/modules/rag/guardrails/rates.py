"""CIT rate-bracket and revenue-reduction eligibility guardrails."""

import re

from app.core.cit_math import (
    format_vnd_human,
    normalize_number_token,
    parse_numeric_scalar,
    resolve_statutory_cit_rate,
)
from app.core.legal_params import parse_rate_schedule, parse_revenue_reduction
from app.modules.rag.cit_calculator import _extract_labeled_vnd
from app.modules.rag.guardrails.common import (
    CITATION_MARKER_RE,
    _PERCENT_RE,
    _chunks_text,
)
from app.modules.rag.guardrails.premises import (
    _DENIES_PREMISE_RE,
    _GENERAL_RATE_MARKERS,
    _REVENUE_LABEL,
    _REVENUE_RANGE_RE,
    _YES_NO_QUESTION_RE,
)

_GRANTS_REDUCTION_RE = re.compile(
    r"\bđược\s+giảm\s+(\d+(?:[.,]\d+)?)\s*%", re.IGNORECASE
)
_DENIES_REDUCTION_RE = re.compile(
    r"\b(?:không|chưa)\s+(?:được\s+|đủ\s+điều\s+kiện\s+)?(?:giảm|hưởng)", re.IGNORECASE
)
_SPECIAL_RATE_CONTEXT_RE = re.compile(
    r"\b(?:ưu\s+đãi|miễn\s+thuế|khu\s+công\s+nghệ\s+cao|phần\s+mềm|dự\s+án\s+đầu\s+tư|dầu\s+khí|tài\s+nguyên)\b",
    re.IGNORECASE,
)
_CLAUSE_NUMBER_RE = re.compile(r"^\s*(?:\d+\.|[a-zđ]\))\s*", re.IGNORECASE)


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
    """Return a retry note when the conclusion states a CIT rate that contradicts the revenue bracket in the question."""
    law_text = _chunks_text(used_chunks, retrieved_chunks)
    expected = _expected_rate(question, law_text)
    if expected is None:
        return None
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


def missing_correct_rate(
    question: str, conclusion: str, used_chunks: list
) -> tuple[int, str] | None:
    """Return (index into used_chunks, rate sentence) when "Sai" omits the correct bracket rate."""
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
    """Return a retry note when the revenue-based reduction is granted against the limit in the law."""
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
