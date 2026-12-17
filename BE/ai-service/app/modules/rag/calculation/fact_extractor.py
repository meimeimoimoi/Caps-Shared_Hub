"""Structured fact extraction for CIT formula questions using the local Qwen3 model."""

import logging
import re
import time
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.core.ai_response import parse_ai_response
from app.core.cit_math import UNIT_SCALE_VND
from app.core.concurrency import get_request_deadline
from app.core.models import (
    apply_model_prompt_suffix,
    extractor_llm_model,
    invoke_chat_ollama,
)
from app.core.ollama_tools import invoke_ollama_structured

logger = logging.getLogger(__name__)

# Snapshot original model and bound method at import time to detect test patches on either target.
_ORIG_EXTRACTOR_LLM_MODEL = extractor_llm_model
_ORIG_EXTRACTOR_LLM_INVOKE = extractor_llm_model.invoke
_ORIG_INVOKE_OLLAMA_STRUCTURED = invoke_ollama_structured

FormulaType = Literal[
    "none",
    "filing_deadline",
    "loss_carry",
    "late_payment",
    "charter_interest",
    "revenue_reduction",
]

_UNIT_ALIASES: dict[str, str] = {
    "tỷ": "tỷ",
    "tỉ": "tỷ",
    "ty": "tỷ",
    "tỷ đồng": "tỷ",
    "tỉ đồng": "tỷ",
    "triệu": "triệu",
    "trieu": "triệu",
    "tr": "triệu",
    "triệu đồng": "triệu",
    "nghìn": "nghìn",
    "nghin": "nghìn",
    "nghìn đồng": "nghìn",
    "ngàn": "ngàn",
    "ngan": "ngàn",
    "ngàn đồng": "ngàn",
    "đồng": "đồng",
    "dong": "đồng",
    "vnđ": "đồng",
    "vnd": "đồng",
    "đ": "đồng",
}

_ISO_DATE_RE = re.compile(r"^((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})$")
_DMY_DATE_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)\d{2})$")


class MoneyValue(BaseModel):
    value: float
    unit: str = "đồng"


class YearAmount(BaseModel):
    year: int
    amount: MoneyValue


class LoanItem(BaseModel):
    principal: MoneyValue | None = None
    interest: MoneyValue | None = None
    annual_rate_pct: float | None = None
    months: int | None = None


class FilingDeadlineFacts(BaseModel):
    is_quarterly: bool = False
    event_type: Literal["annual", "decision"] = "annual"
    decision_date: str | None = None
    fiscal_year_end: str | None = None
    fiscal_year: int | None = None
    non_calendar_fiscal_year: bool = False
    proposed_deadline: str | None = None


class LossCarryFacts(BaseModel):
    loss_year: int | None = None
    loss_amount: MoneyValue | None = None
    already_used: MoneyValue | None = None
    target_year: int | None = None
    incomes: list[YearAmount] = Field(default_factory=list)
    asks_amount: bool = False


class LatePaymentFacts(BaseModel):
    tax_amount: MoneyValue | None = None
    late_days: int | None = None
    due_date: str | None = None
    paid_date: str | None = None


class CharterInterestFacts(BaseModel):
    capital_shortfall: MoneyValue | None = None
    charter_capital: MoneyValue | None = None
    contributed_capital: MoneyValue | None = None
    loans: list[LoanItem] = Field(default_factory=list)
    total_interest: MoneyValue | None = None


class RevenueReductionFacts(BaseModel):
    revenue: MoneyValue | None = None
    tax_before_reduction: MoneyValue | None = None
    tax_year: int | None = None


class FormulaExtraction(BaseModel):
    formula: FormulaType = "none"
    asks_concrete_calculation: bool = False
    filing_deadline: FilingDeadlineFacts | None = None
    loss_carry: LossCarryFacts | None = None
    late_payment: LatePaymentFacts | None = None
    charter_interest: CharterInterestFacts | None = None
    revenue_reduction: RevenueReductionFacts | None = None


def money_to_vnd(money: MoneyValue | None) -> float | None:
    if money is None or money.value < 0:
        return None
    norm_unit = " ".join((money.unit or "đồng").strip().lower().split())
    canonical = _UNIT_ALIASES.get(norm_unit)
    if canonical is None:
        return None
    return float(money.value) * UNIT_SCALE_VND[canonical]


def parse_iso_date(raw: str | None) -> date | None:
    if not raw:
        return None
    s = raw.strip()
    if m := _ISO_DATE_RE.match(s):
        year, month, day = (int(g) for g in m.groups())
    elif m := _DMY_DATE_RE.match(s):
        day, month, year = (int(g) for g in m.groups())
    else:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


_FORMULA_SPECS: dict[str, str] = {
    "filing_deadline": (
        '- "filing_deadline": Hạn nộp hồ sơ quyết toán thuế TNDN (KHÔNG áp dụng tạm nộp quý).\n'
        '  {"is_quarterly": bool, "event_type": "annual"|"decision", '
        '"decision_date": "YYYY-MM-DD"|null, "fiscal_year_end": "YYYY-MM-DD"|null, '
        '"fiscal_year": int|null, "non_calendar_fiscal_year": bool, '
        '"proposed_deadline": "YYYY-MM-DD"|null}\n'
        '  * Lưu ý: CHỈ điền "proposed_deadline" khi câu hỏi khẳng định/đề xuất một ngày hạn nộp để hỏi đúng hay sai; '
        "các ngày bối cảnh khác (ngày lập BCTC, ngày hỏi...) để null."
    ),
    "loss_carry": (
        '- "loss_carry": Chuyển lỗ thuế TNDN.\n'
        '  {"loss_year": int|null, "loss_amount": Money|null, "already_used": Money|null, '
        '"target_year": int|null, "incomes": [{"year": int, "amount": Money}], "asks_amount": bool}\n'
        '  * "asks_amount": true nếu câu hỏi hỏi số tiền lỗ được chuyển/được trừ/còn lại; '
        "false nếu chỉ hỏi được chuyển đến năm nào."
    ),
    "late_payment": (
        '- "late_payment": Tính tiền chậm nộp thuế TNDN.\n'
        '  {"tax_amount": Money|null, "late_days": int|null, '
        '"due_date": "YYYY-MM-DD"|null, "paid_date": "YYYY-MM-DD"|null}'
    ),
    "charter_interest": (
        '- "charter_interest": Phần chi phí lãi vay tương ứng vốn điều lệ góp thiếu.\n'
        '  {"capital_shortfall": Money|null, "charter_capital": Money|null, "contributed_capital": Money|null, '
        '"loans": [{"principal": Money, "interest": Money|null, "annual_rate_pct": float|null, "months": int|null}], '
        '"total_interest": Money|null}\n'
        '  * Nếu vay cả năm/1 năm thì months=12. Tách từng khoản vay vào mảng "loans".'
    ),
    "revenue_reduction": (
        '- "revenue_reduction": Giảm thuế TNDN theo điều kiện tổng doanh thu.\n'
        '  {"revenue": Money|null, "tax_before_reduction": Money|null, "tax_year": int|null}\n'
        '  * "tax_year" là kỳ tính thuế đang hỏi giảm thuế, KHÔNG lấy năm thành lập doanh nghiệp.'
    ),
}


def _build_extraction_prompt(question: str, active_formulas: set[str]) -> str:
    allowed = sorted(f for f in active_formulas if f in _FORMULA_SPECS)
    specs = "\n".join(_FORMULA_SPECS[f] for f in allowed)
    allowed_enum = " | ".join(f'"{f}"' for f in ["none", *allowed])
    prompt = f"""Trích xuất dữ kiện số liệu từ câu hỏi thuế TNDN sang DUY NHẤT 1 JSON hợp lệ. KHÔNG giải thích, KHÔNG tự tính toán.

Quy tắc bắt buộc:
1. "asks_concrete_calculation": true CHỈ KHI câu hỏi hỏi kết quả cụ thể (số tiền, ngày hạn cụ thể, năm cuối, đủ/không đủ điều kiện) cho một tình huống cụ thể. Đặt false nếu câu hỏi chỉ hỏi quy định/công thức chung.
2. Nếu không thuộc nhóm nào trong danh sách dưới đây hoặc không cần tính toán cụ thể, đặt "formula": "none", "asks_concrete_calculation": false.
3. Định dạng Money giữ nguyên số và đơn vị gốc trong câu hỏi, KHÔNG tự nhân đổi sang đồng:
   {{"value": <số>, "unit": "tỷ"|"triệu"|"nghìn"|"ngàn"|"đồng"}}
   (Ví dụ: "1,5 tỷ" -> {{"value": 1.5, "unit": "tỷ"}}; "600 triệu" -> {{"value": 600, "unit": "triệu"}}).
4. Định dạng ngày: "YYYY-MM-DD". Dữ kiện nào câu hỏi không nêu thì để null (KHÔNG tự suy đoán).

Các nhóm công thức được phép chọn ({allowed_enum}):
{specs}

Cấu trúc JSON đầu ra:
{{
  "formula": {allowed_enum},
  "asks_concrete_calculation": true | false,
  "<tên_nhóm_được_chọn>": {{ ... }}
}}

Câu hỏi:
{question}
"""
    return apply_model_prompt_suffix(prompt)


def extract_formula_facts(
    question: str,
    active_formulas: set[str],
    *,
    deadline: float | None = None,
) -> FormulaExtraction | None:
    """Extract structured formula inputs for the active legal rules using qwen3:8b."""
    if not active_formulas:
        return None
    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Formula extraction deadline exceeded.")

    prompt = _build_extraction_prompt(question, active_formulas)
    # Use != rather than `is not` on invoke because RunnableBinding.invoke returns a fresh bound method on lookup.
    use_legacy_extractor = (
        extractor_llm_model is not _ORIG_EXTRACTOR_LLM_MODEL
        or extractor_llm_model.invoke != _ORIG_EXTRACTOR_LLM_INVOKE
    )
    try:
        if use_legacy_extractor:
            res = invoke_chat_ollama(
                extractor_llm_model,
                prompt,
                deadline=effective_deadline,
                orig_client=_ORIG_EXTRACTOR_LLM_MODEL,
                orig_invoke=_ORIG_EXTRACTOR_LLM_INVOKE,
            )
            extracted = parse_ai_response(str(res.content or ""), FormulaExtraction)
        elif invoke_ollama_structured is _ORIG_INVOKE_OLLAMA_STRUCTURED and effective_deadline is not None:
            extracted = invoke_ollama_structured(
                [{"role": "user", "content": prompt}],
                FormulaExtraction,
                deadline=effective_deadline,
            )
        else:
            extracted = invoke_ollama_structured(
                [{"role": "user", "content": prompt}],
                FormulaExtraction,
            )
    except TimeoutError:
        raise
    except Exception as exc:
        logger.warning("Formula fact extraction failed: %s", exc)
        return None

    if extracted.formula != "none" and extracted.formula not in active_formulas:
        return None
    return extracted
