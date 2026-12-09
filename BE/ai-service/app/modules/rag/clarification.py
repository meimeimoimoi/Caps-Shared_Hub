"""Missing-fact clarification detection for case-specific CIT chat queries."""

import re

from app.core.legal_params import REDUCTION_PERCENT_RE, parse_rate_schedule
from app.modules.rag.cit_calculator import (
    CALC_INTENT_KEYWORDS,
    CALCULATION_QUESTION_RE,
    _extract_labeled_vnd,
)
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


def detect_missing_case_clarification(
    question: str,
    retrieved_chunks: list,
    business_context: BusinessContext | None = None,
) -> str | None:
    """Return a clarification prompt when a case-specific CIT question omits mandatory revenue or sector."""
    has_profile_revenue_tier = bool(business_context and business_context.revenue_tier)
    has_profile_sector = bool(business_context and business_context.business_sector)
    q_norm = " ".join((question or "").lower().split())
    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()

    has_revenue = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?doanh\s+thu"
    ) is not None or (
        "doanh thu" in q_norm and bool(CALCULATION_QUESTION_RE.search(q_norm))
    )
    has_explicit_rate = bool(re.search(r"\bthuế\s+suất\s+\d+(?:[.,]\d+)?\s*%", q_norm))
    asks_concrete_tax = any(kw in q_norm for kw in CALC_INTENT_KEYWORDS)
    has_income_figure = (
        _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+(?:tính|chịu)\s+thuế") is not None
    )

    if (
        "không xác định được chi phí" in q_norm
        and has_revenue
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

    asks_general_rule = any(
        p in q_norm
        for p in (
            "phổ thông",
            "thuế suất chung",
            "điều kiện",
            "quy định thế nào",
            "những mức nào",
        )
    )
    if (
        _SPECIFIC_CASE_SUBJECT_RE.search(q_norm)
        and not has_revenue
        and not has_explicit_rate
        and not asks_general_rule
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
        return (
            "Để xác định khoản chi có được trừ hay không, vui lòng cho biết nội dung khoản chi, số tiền, "
            "chứng từ (hóa đơn) và cách thanh toán (tiền mặt hay chuyển khoản)."
        )
    if re.search(r"\blỗ\b", q_norm):
        return "Để xác định số lỗ được chuyển, vui lòng cho biết số lỗ, năm phát sinh lỗ và thu nhập tính thuế của năm nay."
    # Short questions only: a longer one usually names the project or sector the incentive depends on.
    if (
        len(q_norm) <= 90
        and not (has_profile_revenue_tier or has_profile_sector)
        and re.search(
            r"\b(?:được\s+giảm|giảm\s+thuế|ưu\s+đãi|miễn\s+thuế)\b", q_norm
        )
    ):
        return (
            "Việc giảm hoặc ưu đãi thuế TNDN phụ thuộc vào doanh thu, ngành nghề và loại ưu đãi. "
            "Vui lòng cho biết tổng doanh thu năm, ngành nghề kinh doanh và loại ưu đãi bạn muốn hỏi."
        )
    if any(kw in q_norm for kw in CALC_INTENT_KEYWORDS) or "tính giúp" in q_norm:
        return (
            "Để tính số thuế TNDN phải nộp, vui lòng cho biết tổng doanh thu năm và thu nhập tính thuế "
            "(hoặc doanh thu và chi phí được trừ, số lỗ được chuyển nếu có)."
        )
    asks_general_rate = any(
        p in q_norm
        for p in (
            "phổ thông",
            "thuế suất chung",
            "điều kiện",
            "quy định thế nào",
            "những mức nào",
        )
    )
    if (
        has_rate_brackets
        and "thuế suất" in q_norm
        and not asks_general_rate
        and not has_profile_revenue_tier
    ):
        return (
            "Thuế suất thuế TNDN áp dụng phụ thuộc vào tổng doanh thu năm trước liền kề của doanh nghiệp. "
            "Vui lòng cho biết tổng doanh thu năm trước liền kề của doanh nghiệp bạn là bao nhiêu?"
        )
    return None
