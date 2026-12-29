"""Missing-fact clarification detection for case-specific CIT chat queries."""

import re

from app.core.legal_params import REDUCTION_PERCENT_RE, parse_rate_schedule
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.calculation.cit_calculator import (
    EXPLICIT_CIT_RATE_RE,
    CALCULATION_QUESTION_RE,
    _extract_labeled_vnd,
)
from app.modules.rag.query.period_parser import (
    extract_clarification_suffix,
    extract_unique_period_from_question,
)
from app.modules.rag.query.tax_intent import asks_payable, costs_unavailable, intent_for
from app.schemas.chat_dto import BusinessContext

_SECTOR_KEYWORDS = (
    "dịch vụ",
    "hàng hóa",
    "phân phối",
    "cung cấp hàng",
    "sản xuất",
    "vận tải",
    "xây dựng",
    "giáo dục",
    "y tế",
    "nghệ thuật",
    "chứng khoán",
    "tài chính",
    "bất động sản",
)
_SPECIFIC_CASE_SUBJECT_RE = re.compile(
    r"\b(?:công\s+ty\s+(?:tôi|em|mình|[a-z]{1,8})\b|doanh\s+nghiệp\s+(?:tôi|em|mình|[a-z]{1,8})\b)",
    re.IGNORECASE,
)
_OWN_CASE_RE = re.compile(
    r"\b(?:công\s+ty|doanh\s+nghiệp)\s+(?:tôi|em|mình)\b|\b(?:giúp|cho)\s+(?:tôi|em|mình)\b"
    r"|\b(?:khoản\s+chi|chi\s+phí)\s+(?:này|đó|trên)\b",
    re.IGNORECASE,
)
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_DEBT_TERMS_RE = re.compile(
    r"\b(?:nợ\s+thuế|tiền\s+nợ|khoản\s+nợ|nợ\s+ban\s+đầu|số\s+nợ|đang\s+nợ|nợ\s+đọng)\b",
    re.IGNORECASE,
)
_DEBT_TERMS_ASCII_RE = re.compile(
    r"\b(?:no\s+thue|tien\s+no|khoan\s+no|no\s+ban\s+dau|so\s+no|dang\s+no|no\s+dong)\b",
    re.IGNORECASE,
)
_STANDALONE_DEBT_RE = re.compile(r"\b(?:nợ|no)\b", re.IGNORECASE)
_ASCII_DONG_AMOUNT_RE = re.compile(r"\b\d+(?:[.,]\d+)?\s*dong\b", re.IGNORECASE)
_MULTI_YEAR_FALLBACK_RE = re.compile(
    r"\b(?:từ\s+(?:năm\s+)?)?((?:19|20)\d{2})\s*(?:đến|tới|-|–)\s*(?:năm\s+)?((?:19|20)\d{2})\b"
    r"|\b(?:nhiều|các)\s+năm\b",
    re.IGNORECASE,
)
_MULTI_YEAR_FALLBACK_ASCII_RE = re.compile(
    r"\b(?:tu\s+(?:nam\s+)?)?((?:19|20)\d{2})\s*(?:den|toi|-|–)\s*(?:nam\s+)?((?:19|20)\d{2})\b"
    r"|\b(?:nhieu|cac)\s+nam\b",
    re.IGNORECASE,
)
_NUMBERED_OPTION_RE = re.compile(
    r"^\s*(?:(?:chọn|mục|phương\s+án|lựa\s+chọn|số|ý)\s*)*(?:\(([123])\)|([123])(?=[.)\s:]|$))",
    re.IGNORECASE,
)
_NUMBERED_OPTION_ASCII_RE = re.compile(
    r"^\s*(?:(?:chon|muc|phuong\s+an|lua\s+chon|so|y)\s*)*(?:\(([123])\)|([123])(?=[.)\s:]|$))",
    re.IGNORECASE,
)
_DEBT_GOAL_KEYWORDS = (
    "tiền chậm nộp",
    "chậm nộp",
    "lãi chậm nộp",
    "xử phạt",
    "vi phạm hành chính",
    "mức phạt",
    "nộp dần",
    "trả dần",
    "gia hạn",
    "xóa nợ",
    "khoanh nợ",
    "miễn tiền chậm nộp",
    "cưỡng chế",
    "thứ tự thanh toán",
    "thứ tự nộp",
    "thuế suất",
    "chuyển lỗ",
    "bù trừ lỗ",
    "chi phí được trừ",
    "chi phí không được trừ",
    "được trừ",
    "điều khoản chuyển tiếp",
    "chuyển tiếp",
    "hạn nộp",
    "thời hạn",
    "hoàn thuế",
    "khấu trừ",
    "miễn thuế",
    "giảm thuế",
    "ưu đãi",
    "tính thuế",
)
_DEBT_GOAL_KEYWORDS_ASCII = tuple(
    strip_vietnamese_accents(kw) for kw in _DEBT_GOAL_KEYWORDS
)
_DEBT_SETTLEMENT_CLARIFICATION_PROMPT = (
    "Câu hỏi có nêu khoản nợ thuế / quyết toán nhiều năm kèm số tiền nhưng chưa rõ mục tiêu cần tra cứu. "
    "Vui lòng cho biết bạn muốn tìm hiểu nội dung nào:\n"
    "(1) Cách tính tiền chậm nộp từng giai đoạn;\n"
    "(2) Thủ tục gia hạn, nộp dần tiền thuế nợ hoặc cưỡng chế;\n"
    "(3) Quy định quyết toán và điều khoản chuyển tiếp giữa luật cũ và luật mới."
)


def _matches_year_span_regex(pattern: re.Pattern[str], text: str) -> bool:
    for match in pattern.finditer(text):
        start_year, end_year = match.group(1), match.group(2)
        if start_year is None or int(start_year) < int(end_year):
            return True
    return False


def _has_multi_year_span(question: str, q_norm: str, q_ascii: str) -> bool:
    """Return True when the question spans multiple distinct years via parser or fallback patterns."""
    period_span = extract_unique_period_from_question(question)
    if period_span and period_span[0].year < period_span[1].year:
        return True
    return _matches_year_span_regex(
        _MULTI_YEAR_FALLBACK_RE, q_norm
    ) or _matches_year_span_regex(_MULTI_YEAR_FALLBACK_ASCII_RE, q_ascii)


def _detect_debt_or_multi_year_clarification(question: str, q_norm: str) -> str | None:
    """Return a clarification prompt when a tax-debt or multi-year settlement query with an amount lacks a specific goal."""
    q_ascii = strip_vietnamese_accents(q_norm)
    has_amount = bool(
        CALCULATION_QUESTION_RE.search(q_norm) or _ASCII_DONG_AMOUNT_RE.search(q_ascii)
    )
    if not has_amount:
        return None

    has_debt = (
        bool(_DEBT_TERMS_RE.search(q_norm))
        or bool(_DEBT_TERMS_ASCII_RE.search(q_ascii))
        or (
            ("thuế" in q_norm or "thue" in q_ascii)
            and bool(_STANDALONE_DEBT_RE.search(q_norm))
        )
    )
    has_multi_year_settlement = (
        "quyết toán" in q_norm or "quyet toan" in q_ascii
    ) and _has_multi_year_span(question, q_norm, q_ascii)
    if not (has_debt or has_multi_year_settlement):
        return None

    if any(kw in q_norm for kw in _DEBT_GOAL_KEYWORDS) or any(
        kw in q_ascii for kw in _DEBT_GOAL_KEYWORDS_ASCII
    ):
        return None

    clarification_suffix = extract_clarification_suffix(question)
    if clarification_suffix and (
        _NUMBERED_OPTION_RE.match(clarification_suffix)
        or _NUMBERED_OPTION_ASCII_RE.match(
            strip_vietnamese_accents(clarification_suffix)
        )
    ):
        return None

    return _DEBT_SETTLEMENT_CLARIFICATION_PROMPT


def detect_missing_case_clarification(
    question: str,
    retrieved_chunks: list,
    business_context: BusinessContext | None = None,
) -> str | None:
    """Return a clarification prompt when a case-specific CIT question omits mandatory revenue or sector."""
    has_profile_revenue_tier = bool(business_context and business_context.revenue_tier)
    has_profile_sector = bool(business_context and business_context.business_sector)
    q_norm = " ".join((question or "").lower().split())
    intent = intent_for(question)
    if intent and intent.multipart:
        # Missing inputs for one calculation must not block independent legal questions.
        return None
    if intent and intent.tasks and not intent.requests_calculation and "case" not in intent.tasks:
        return None
    if not intent or intent.goal == "other":
        if debt_clarification := _detect_debt_or_multi_year_clarification(question, q_norm):
            return debt_clarification
    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()

    has_revenue = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?doanh\s+thu"
    ) is not None or (
        "doanh thu" in q_norm and bool(CALCULATION_QUESTION_RE.search(q_norm))
    )
    has_explicit_rate = bool(EXPLICIT_CIT_RATE_RE.search(q_norm))
    asks_concrete_tax = asks_payable(question)
    has_income_figure = (
        _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+(?:tính|chịu)\s+thuế") is not None
    )

    if (
        costs_unavailable(question)
        and (has_revenue or (intent and CALCULATION_QUESTION_RE.search(q_norm)))
        and asks_concrete_tax
        and not any(sec in q_norm for sec in _SECTOR_KEYWORDS)
        and not has_profile_sector
    ):
        return (
            "Theo quy định, tỷ lệ % thuế TNDN tính trên doanh thu phụ thuộc vào lĩnh vực hoạt động "
            "(phân phối/cung cấp hàng hóa, dịch vụ, sản xuất, vận tải, giáo dục, y tế...). "
            "Vui lòng cho biết doanh nghiệp hoạt động trong ngành nghề/lĩnh vực nào?"
        )

    schedule = parse_rate_schedule(law_text)
    has_multiple_brackets = bool(schedule.brackets)
    has_tiered_rates = has_multiple_brackets or (
        len(set(re.findall(r"\b\d{1,2}(?:[.,]\d+)?%", law_text))) >= 2
        and "doanh thu" in law_text
    )
    if (
        has_income_figure
        and asks_concrete_tax
        and not has_revenue
        and not has_explicit_rate
        and has_multiple_brackets
        and not has_profile_revenue_tier
    ):
        rates = ", ".join(f"{r:g}%" for r in sorted(schedule.rates))
        return (
            f"Để xác định mức thuế suất TNDN áp dụng ({rates}) và tính chính xác số thuế phải nộp, "
            "vui lòng cho biết tổng doanh thu năm của doanh nghiệp là bao nhiêu?"
        )

    if intent:
        if intent.goal in ("rule", "deemed") or intent.treatment != "none":
            return None
        if intent.goal == "payable" and not CALCULATION_QUESTION_RE.search(q_norm):
            return _MISSING_PROMPTS["base"]
        if intent.missing == "revenue":
            if has_tiered_rates and not (has_revenue or has_profile_revenue_tier or has_explicit_rate):
                return _MISSING_PROMPTS["revenue"]
            return None
        if intent.missing == "base" and (has_revenue or has_income_figure):
            return None
        if intent.missing == "incentive" and (has_profile_sector or has_profile_revenue_tier):
            return None
        return _MISSING_PROMPTS.get(intent.missing)

    if (
        _SPECIFIC_CASE_SUBJECT_RE.search(q_norm)
        and not has_revenue
        and not has_explicit_rate
        and not _general_rate(q_norm)
        and not has_profile_revenue_tier
        and (
            ("thuế suất" in q_norm and has_tiered_rates)
            or (
                REDUCTION_PERCENT_RE.search(q_norm)
                and ("tỷ" in law_text or "doanh thu" in law_text)
            )
        )
    ):
        return (
            "Mức thuế suất / ưu đãi giảm thuế TNDN áp dụng phụ thuộc vào quy mô tổng doanh thu năm trước liền kề của doanh nghiệp. "
            "Vui lòng cho biết tổng doanh thu năm trước liền kề của công ty bạn là bao nhiêu?"
        )
    return _missing_own_case_facts(
        q_norm,
        has_rate_brackets=has_tiered_rates,
        has_profile_revenue_tier=has_profile_revenue_tier,
        has_profile_sector=has_profile_sector,
    )


_MISSING_PROMPTS = {
    "expense": (
        "Để xác định khoản chi có được trừ hay không, vui lòng cho biết nội dung khoản chi, số tiền, "
        "chứng từ (hóa đơn) và cách thanh toán (tiền mặt hay chuyển khoản)."
    ),
    "loss": "Để xác định số lỗ được chuyển, vui lòng cho biết số lỗ, năm phát sinh lỗ và thu nhập tính thuế của năm nay.",
    "incentive": (
        "Việc giảm hoặc ưu đãi thuế TNDN phụ thuộc vào doanh thu, ngành nghề và loại ưu đãi. "
        "Vui lòng cho biết tổng doanh thu năm, ngành nghề kinh doanh và loại ưu đãi bạn muốn hỏi."
    ),
    "base": (
        "Để tính số thuế TNDN phải nộp, vui lòng cho biết tổng doanh thu năm và thu nhập tính thuế "
        "(hoặc doanh thu và chi phí được trừ, số lỗ được chuyển nếu có)."
    ),
    "revenue": (
        "Thuế suất thuế TNDN áp dụng phụ thuộc vào tổng doanh thu năm trước liền kề của doanh nghiệp. "
        "Vui lòng cho biết tổng doanh thu năm trước liền kề của doanh nghiệp bạn là bao nhiêu?"
    ),
}


def _general_rate(text: str) -> bool:
    return any(term in text for term in ("phổ thông", "thuế suất chung", "điều kiện", "quy định thế nào", "những mức nào"))


def _missing_own_case_facts(
    q_norm: str,
    *,
    has_rate_brackets: bool = True,
    has_profile_revenue_tier: bool = False,
    has_profile_sector: bool = False,
) -> str | None:
    """Ask for the facts when a question about the user's own case gives no figure or description."""
    if not _OWN_CASE_RE.search(q_norm) or re.search(r"\d", _YEAR_RE.sub(" ", q_norm)):
        return None
    if (
        re.search(r"\b(?:khoản\s+chi|chi\s+phí)\s+(?:này|đó|trên)\b", q_norm)
        and "trừ" in q_norm
    ):
        return _MISSING_PROMPTS["expense"]
    if re.search(r"\blỗ\b", q_norm):
        return _MISSING_PROMPTS["loss"]
    # Short questions only: a longer one usually names the project or sector the incentive depends on.
    if (
        len(q_norm) <= 90
        and not (has_profile_revenue_tier or has_profile_sector)
        and re.search(
            r"\b(?:được\s+giảm|giảm\s+thuế|ưu\s+đãi|miễn\s+thuế)\b", q_norm
        )
    ):
        return _MISSING_PROMPTS["incentive"]
    if asks_payable(q_norm):
        return _MISSING_PROMPTS["base"]
    if (
        has_rate_brackets
        and "thuế suất" in q_norm
        and not _general_rate(q_norm)
        and not has_profile_revenue_tier
    ):
        return _MISSING_PROMPTS["revenue"]
    return None
