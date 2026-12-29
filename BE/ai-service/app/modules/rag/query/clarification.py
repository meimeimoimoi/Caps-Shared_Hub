"""Missing-fact clarification detection for case-specific CIT chat queries."""

from app.core.legal_params import parse_rate_schedule, rate_for_tier
from app.modules.rag.calculation.cit_calculator import (
    EXPLICIT_CIT_RATE_RE,
    CALCULATION_QUESTION_RE,
    _extract_labeled_vnd,
)
from app.modules.rag.query.period_parser import extract_clarification_suffix
from app.modules.rag.query.tax_intent import asks_payable, costs_unavailable, intent_for, stated_sector
from app.schemas.chat_dto import BusinessContext

_DEBT_SETTLEMENT_CLARIFICATION_PROMPT = (
    "Câu hỏi có nêu khoản nợ thuế / quyết toán nhiều năm kèm số tiền nhưng chưa rõ mục tiêu cần tra cứu. "
    "Vui lòng cho biết bạn muốn tìm hiểu nội dung nào:\n"
    "(1) Cách tính tiền chậm nộp từng giai đoạn;\n"
    "(2) Thủ tục gia hạn, nộp dần tiền thuế nợ hoặc cưỡng chế;\n"
    "(3) Quy định quyết toán và điều khoản chuyển tiếp giữa luật cũ và luật mới."
)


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
    if intent:
        if intent.missing == "debt_goal":
            return None if extract_clarification_suffix(question) else _DEBT_SETTLEMENT_CLARIFICATION_PROMPT
        if intent.missing == "none" and intent.tasks and not intent.requests_calculation:
            return None

    law_text = "\n".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()

    has_revenue = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?doanh\s+thu"
    ) is not None
    has_explicit_rate = bool(EXPLICIT_CIT_RATE_RE.search(q_norm))
    asks_concrete_tax = asks_payable(question)
    has_income_figure = (
        _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+(?:tính|chịu)\s+thuế") is not None
    )

    if (
        costs_unavailable(question)
        and (has_revenue or (intent and CALCULATION_QUESTION_RE.search(q_norm)))
        and asks_concrete_tax
        and not stated_sector(question)
        and not has_profile_sector
    ):
        return _MISSING_PROMPTS["sector"]

    schedule = parse_rate_schedule(law_text)
    if has_profile_revenue_tier and schedule.brackets:
        has_profile_revenue_tier = rate_for_tier(schedule, business_context.revenue_tier) is not None
    has_tiered_rates = bool(schedule.brackets)
    if (
        has_income_figure
        and asks_concrete_tax
        and not has_revenue
        and not has_explicit_rate
        and has_tiered_rates
        and not has_profile_revenue_tier
    ):
        rates = ", ".join(f"{r:g}%" for r in sorted(schedule.rates))
        return (
            f"Để xác định mức thuế suất TNDN áp dụng ({rates}) và tính chính xác số thuế phải nộp, "
            "vui lòng cho biết tổng doanh thu năm của doanh nghiệp là bao nhiêu?"
        )

    if not intent or intent.treatment != "none":
        return None
    if intent.missing == "sector":
        return None if has_profile_sector or stated_sector(question) else _MISSING_PROMPTS["sector"]
    if intent.goal == "payable" and intent.requests_calculation and not CALCULATION_QUESTION_RE.search(q_norm):
        return _MISSING_PROMPTS["base"]
    if intent.missing == "revenue":
        if has_tiered_rates and not (has_revenue or has_profile_revenue_tier or has_explicit_rate):
            return _MISSING_PROMPTS["revenue"]
        return None
    if intent.missing == "base" and (has_revenue or has_income_figure):
        return None
    if intent.missing == "incentive":
        missing = ["loại ưu đãi cần tra cứu"]
        if not (has_profile_sector or stated_sector(question)):
            missing.append("ngành nghề")
        if not (has_revenue or has_profile_revenue_tier):
            missing.append("doanh thu năm")
        return "Bạn cho biết thêm " + ", ".join(missing) + "?"
    if intent.goal == "rule" and not set(intent.tasks).intersection({"case", "deductibility", "calculation"}):
        return None
    return _MISSING_PROMPTS.get(intent.missing)


_MISSING_PROMPTS = {
    "sector": "Doanh nghiệp có doanh thu từ ngành nghề hoặc lĩnh vực kinh doanh nào?",
    "expense": (
        "Để xác định khoản chi có được trừ hay không, vui lòng cho biết nội dung khoản chi, số tiền, "
        "chứng từ (hóa đơn) và cách thanh toán (tiền mặt hay chuyển khoản)."
    ),
    "loss": "Để xác định số lỗ được chuyển, vui lòng cho biết số lỗ, năm phát sinh lỗ và thu nhập tính thuế của năm nay.",
    "base": (
        "Để tính số thuế TNDN phải nộp, vui lòng cho biết tổng doanh thu năm và thu nhập tính thuế "
        "(hoặc doanh thu và chi phí được trừ, số lỗ được chuyển nếu có)."
    ),
    "revenue": "Tổng doanh thu năm làm căn cứ xác định thuế suất của doanh nghiệp là bao nhiêu?",
}
