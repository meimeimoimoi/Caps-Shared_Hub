"""CIT rate-bracket and revenue-reduction eligibility guardrails."""

import re

from app.core.cit_math import (
    format_vnd_human,
    normalize_number_token,
    parse_numeric_scalar,
    resolve_statutory_cit_rate,
)
from app.core.legal_params import parse_rate_schedule, parse_revenue_reduction
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.calculation.cit_calculator import _extract_labeled_vnd, asks_about_reduction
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
_REVENUE_LABEL_ASCII = r"\b(?:tong\s+)?doanh\s+thu(?:\s+(?:cua\s+)?(?:nam\s+)?\d{4})?"
_ASKS_REDUCTION_OR_EXEMPTION_ASCII_RE = re.compile(
    r"\b(?:"
    r"giam\s+(?:(?:\d+(?:[.,]\d+)?\s*(?:%|phan\s+tram)|bao\s+nhieu(?:\s*(?:%|phan\s+tram))?)\s+)?(?:(?:tien|so|muc)\s+)?thue"
    r"|mien\s*,?\s*(?:giam\s+)?thue"
    r"|mien\s*,?\s*giam"
    r"|(?:thue\b[^.;\n]{0,40}?\b(?:co\s+)?(?:duoc\s+)?giam|(?:co\s+)?duoc\s+giam)"
    r"(?![^.;\n]{0,25}?\b(?:tien\s+)?(?:cham\s+nop|phat)\b)"
    r")\b"
    r"|\bgiam\s+\d+(?:[.,]\d+)?\s*%(?!\w)",
    re.IGNORECASE,
)
_DEBT_CONTEXT_ASCII_RE = re.compile(
    r"\b(?:no\s+thue|tien\s+no|khoan\s+no|no\s+ban\s+dau|so\s+no|dang\s+no|no\s+dong|"
    r"tien\s+cham\s+nop|cham\s+nop|truy\s+thu|xu\s+phat|cuong\s+che)\b",
    re.IGNORECASE,
)
_SETTLEMENT_ASCII_RE = re.compile(r"\bquyet\s+toan\b", re.IGNORECASE)
_DIRECT_REVENUE_AMOUNT_ASCII_RE = re.compile(
    r"\b(?:tong\s+)?doanh\s+thu"
    r"(?:\s+(?:(?:hang\s+nam|cua)(?:\s+nam)?|nam))?"
    r"(?:\s+\d{4})?"
    r"(?:\s*(?:=|:)|\s+(?:la|dat|khoang|uoc\s+tinh|khong\s+qua|tren|duoi))?\s*"
    r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(?:ty|ti|trieu|nghin|ngan|dong|vnd)\b",
    re.IGNORECASE,
)
_AFFIRMATIVE_REDUCTION_GRANT_ASCII_RE = re.compile(
    r"\b(?:duoc\s+(?:(?:ap\s+dung|huong)\s+(?:(?:chinh\s+sach|muc)\s+)?)?giam|ap\s+dung\s+(?:(?:chinh\s+sach|muc)\s+)?giam)"
    r"\s+(\d+(?:[.,]\d+)?)\s*%\s*(?:(?:so|muc)\s+)?thue(?:\s+(?:tndn|thu\s+nhap\s+doanh\s+nghiep))?\b"
    r"|\bgiam\s+(\d+(?:[.,]\d+)?)\s*%\s+(?:so\s+)?thue\s+(?:tndn|thu\s+nhap\s+doanh\s+nghiep)\s+phai\s+nop\b",
    re.IGNORECASE,
)
_LOCAL_REDUCTION_NEGATION_ASCII_RE = re.compile(
    r"(?:\b(?:khong(?:\s+the)?|chua|chang|khong\s+du\s+dieu\s+kien|khong\s+thuoc\s+(?:dien|truong\s+hop))\s*$)"
    r"|(?:\b(?:khong|chua|chang)\s+(?:du\s+dieu\s+kien\s+)?(?:duoc|ap\s+dung|huong)\b)",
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


def unrequested_tax_reduction(
    question: str, conclusion_text: str, used_chunks: list | None = None
) -> str | None:
    """Return a retry note when the conclusion grants a CIT reduction unasked and without a revenue figure."""
    q_ascii = " ".join(strip_vietnamese_accents(question or "").lower().split())
    rule = parse_revenue_reduction(_chunks_text(used_chunks or []))
    if _ASKS_REDUCTION_OR_EXEMPTION_ASCII_RE.search(q_ascii) or (
        rule and asks_about_reduction(question, rule, used_chunks or [])
    ):
        return None
    is_debt_or_settlement = bool(
        _DEBT_CONTEXT_ASCII_RE.search(q_ascii) or _SETTLEMENT_ASCII_RE.search(q_ascii)
    )
    has_direct_revenue = bool(_DIRECT_REVENUE_AMOUNT_ASCII_RE.search(q_ascii))
    if not has_direct_revenue and not _DEBT_CONTEXT_ASCII_RE.search(q_ascii):
        q_for_labeled = re.sub(
            r"\b(nam|ky(?:\s+tinh\s+thue)?)\s+(?:19|20)\d{2}\b",
            r"\1",
            q_ascii,
        )
        has_direct_revenue = (
            _extract_labeled_vnd(q_for_labeled, _REVENUE_LABEL_ASCII) is not None
        )
    if has_direct_revenue:
        return None

    used_chunks_ascii: str | None = None
    body_ascii = strip_vietnamese_accents(
        CITATION_MARKER_RE.sub(" ", conclusion_text or "")
    )
    for clause in re.split(r"[.;!\n]+", body_ascii):
        for match in _AFFIRMATIVE_REDUCTION_GRANT_ASCII_RE.finditer(clause):
            raw_prefix = clause[: match.start()]
            local_subclause = raw_prefix.rsplit(",", 1)[-1]
            local_prefix = local_subclause[-35:]
            if _LOCAL_REDUCTION_NEGATION_ASCII_RE.search(local_prefix):
                continue
            pct = match.group(1) or match.group(2)
            if used_chunks is not None and not is_debt_or_settlement:
                if used_chunks_ascii is None:
                    used_chunks_ascii = strip_vietnamese_accents(
                        _chunks_text(used_chunks)
                    ).lower()
                pct_pattern = (
                    re.escape(pct).replace(r"\,", "[.,]").replace(r"\.", "[.,]")
                )
                if re.search(rf"\bgiam\s+{pct_pattern}\s*%(?!\w)", used_chunks_ascii):
                    continue
            return (
                f"Kết luận trước tự ý khẳng định được áp dụng giảm {pct}% thuế TNDN trong khi câu hỏi "
                "không hỏi về chính sách giảm/miễn thuế và không nêu doanh thu. "
                "Hãy gỡ bỏ hoàn toàn nội dung áp dụng giảm thuế này khỏi kết luận và chỉ trả lời đúng phạm vi câu hỏi."
            )
    return None
