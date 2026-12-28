"""Deterministic answers for CIT questions that follow a fixed legal formula.

The local 8B model extracts structured facts from the question (`fact_extractor.py`), statutory parameters
are parsed from the retrieved law (`legal_params.py`), and the pure functions in `formula_math.py` compute
the exact figure. A concrete calculation question missing a required fact returns `MissingFacts` so the
caller asks back.
"""

import re
import time

from app.core.concurrency import get_request_deadline
from app.core.legal_params import (
    parse_filing_periods,
    parse_late_payment_daily_rate,
    parse_loss_carry_years,
    parse_revenue_reduction,
)
from app.modules.rag.calculation.cit_calculator import CitCalcHint, asks_about_reduction
from app.modules.rag.calculation.fact_extractor import extract_formula_facts

# Snapshot the original function reference at import time so generator.py can detect test patches.
_ORIG_EXTRACT_FORMULA_FACTS = extract_formula_facts
from app.modules.rag.calculation.formula_evaluators import (  # noqa: F401
    _eval_filing_deadline,
    _eval_loss_carry,
)
from app.modules.rag.calculation.formula_financial_evaluators import (  # noqa: F401
    _eval_charter_interest,
    _eval_late_payment,
    _eval_revenue_reduction,
    _years_label,
)
from app.modules.rag.calculation.formula_math import (  # noqa: F401
    MISSING_FACTS,
    VERIFIED_HEADER,
    LossCarryForward,
    MissingFacts,
    NonDeductibleInterest,
    _ask,
    _date_numbers,
    _fmt_date,
    _hint,
    _last_day_of_month_after,
    _law_text,
    _money_numbers,
    _norm,
    _premise_line,
    carry_forward_loss,
    filing_deadline,
    late_payment_days,
    late_payment_interest,
    non_deductible_loan_interest,
)

_FILING_Q_RE = re.compile(
    r"\b(?:hạn\s+nộp|thời\s+hạn|chậm\s+nhất|hạn\s+quyết\s+toán|nộp\s+hồ\s+sơ\s+quyết\s+toán)\b",
    re.IGNORECASE,
)
_LOSS_Q_RE = re.compile(r"\b(?:lỗ|chuyển\s+lỗ|bù\s+trừ\s+lỗ)\b", re.IGNORECASE)
_LATE_Q_RE = re.compile(r"\b(?:chậm\s+nộp|trễ\s+hạn|quá\s+hạn)\b", re.IGNORECASE)
_CHARTER_Q_RE = re.compile(r"\b(?:vốn\s+điều\s+lệ|góp\s+thiếu|lãi\s+vay)\b", re.IGNORECASE)



def evaluate_formula(
    question: str,
    retrieved_chunks: list,
    *,
    deadline: float | None = None,
) -> CitCalcHint | MissingFacts | None:
    """Single-pass formula evaluation: fast gate -> one qwen3:8b extraction -> deterministic math."""
    q_norm = _norm(question)
    if not re.search(r"\d", q_norm):
        return None

    law = _law_text(retrieved_chunks)
    periods = parse_filing_periods(law)
    loss_years = parse_loss_carry_years(law)
    daily_rate = parse_late_payment_daily_rate(law)
    reduction_rule = parse_revenue_reduction(law)
    has_charter_law = "vốn điều lệ" in law and "lãi" in law

    active: set[str] = set()
    if (periods.months_after_year_end or periods.days_after_decision) and _FILING_Q_RE.search(q_norm):
        active.add("filing_deadline")
    if loss_years is not None and _LOSS_Q_RE.search(q_norm):
        active.add("loss_carry")
    if daily_rate is not None and _LATE_Q_RE.search(q_norm):
        active.add("late_payment")
    if has_charter_law and _CHARTER_Q_RE.search(q_norm):
        active.add("charter_interest")
    if reduction_rule is not None and (
        "giảm" in q_norm or asks_about_reduction(q_norm, reduction_rule, retrieved_chunks)
    ):
        active.add("revenue_reduction")

    if not active:
        return None

    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Formula evaluation deadline exceeded.")

    if extract_formula_facts is _ORIG_EXTRACT_FORMULA_FACTS and effective_deadline is not None:
        extracted = extract_formula_facts(question, active, deadline=effective_deadline)
    else:
        extracted = extract_formula_facts(question, active)
    if (
        extracted is None
        or not extracted.asks_concrete_calculation
        or extracted.formula == "none"
    ):
        return None

    if extracted.formula == "filing_deadline" and extracted.filing_deadline:
        return _eval_filing_deadline(extracted.filing_deadline, periods)
    if (
        extracted.formula == "loss_carry"
        and extracted.loss_carry
        and loss_years is not None
    ):
        return _eval_loss_carry(extracted.loss_carry, loss_years)
    if (
        extracted.formula == "late_payment"
        and extracted.late_payment
        and daily_rate is not None
    ):
        return _eval_late_payment(extracted.late_payment, daily_rate, law)
    if (
        extracted.formula == "charter_interest"
        and extracted.charter_interest
        and has_charter_law
    ):
        return _eval_charter_interest(extracted.charter_interest)
    if (
        extracted.formula == "revenue_reduction"
        and extracted.revenue_reduction
        and reduction_rule is not None
    ):
        return _eval_revenue_reduction(extracted.revenue_reduction, reduction_rule)
    return None


# Thin wrappers kept for backward compatibility with existing unit tests (generator.py should call evaluate_formula directly).
def compute_formula_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    result = evaluate_formula(question, retrieved_chunks)
    return result if isinstance(result, CitCalcHint) else None


def detect_missing_formula_facts(
    question: str, retrieved_chunks: list
) -> MissingFacts | None:
    result = evaluate_formula(question, retrieved_chunks)
    return result if isinstance(result, MissingFacts) else None
