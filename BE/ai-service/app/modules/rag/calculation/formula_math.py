"""Pure deterministic tax-law formulas and hint-formatting helpers."""

import calendar
from typing import Literal
from dataclasses import dataclass
from datetime import date, timedelta

from app.core.cit_math import money_representations
from app.modules.rag.calculation.cit_calculator import CitCalcHint

MISSING_FACTS = "thiếu dữ kiện"
VERIFIED_HEADER = "KẾT QUẢ TÍNH ĐÃ KIỂM TOÁN BẰNG CODE (BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):"


@dataclass(frozen=True)
class MissingFacts:
    """A calculation question without the facts its formula needs; `message` asks the user for them."""

    facts: tuple[str, ...]
    message: str
    status: str = MISSING_FACTS
    category: Literal["late_payment", "other"] = "other"


# ---------------------------------------------------------------------------
# Pure rules
# ---------------------------------------------------------------------------


def _last_day_of_month_after(start: date, months: int) -> date:
    index = start.month - 1 + months
    year, month = start.year + index // 12, index % 12 + 1
    return date(year, month, calendar.monthrange(year, month)[1])


def filing_deadline(
    fiscal_year_end: date | None = None,
    decision_date: date | None = None,
    *,
    months_after_year_end: int | None = None,
    days_after_decision: int | None = None,
) -> date:
    """Deadline of the annual CIT finalization return, with the periods the law states."""
    if decision_date is not None:
        if not days_after_decision:
            raise ValueError("days_after_decision is required with a decision date")
        return decision_date + timedelta(days=days_after_decision)
    if fiscal_year_end is None:
        raise ValueError("fiscal_year_end or decision_date is required")
    if not months_after_year_end:
        raise ValueError("months_after_year_end is required with a fiscal year end")
    return _last_day_of_month_after(fiscal_year_end, months_after_year_end)


@dataclass(frozen=True)
class LossCarryForward:
    loss_year: int
    first_year: int
    last_year: int
    remaining_before: float
    current_year: int | None = None
    deductible_now: float | None = None
    remaining_after: float | None = None
    forfeited: float = 0.0
    expired: bool = False


def carry_forward_loss(
    loss_year: int,
    loss_amount: float,
    already_used: float = 0.0,
    current_year: int | None = None,
    current_income: float | None = None,
    *,
    max_years: int,
) -> LossCarryForward:
    """Last year a loss may be carried to (`max_years` from the law) and, with this year's income, the part used now."""
    if loss_amount <= 0:
        raise ValueError("loss_amount must be positive")
    if max_years <= 0:
        raise ValueError("max_years must be positive")
    first, last = loss_year + 1, loss_year + max_years
    remaining = max(loss_amount - max(already_used, 0.0), 0.0)
    if current_year is None:
        return LossCarryForward(loss_year, first, last, remaining)
    if current_year <= loss_year:
        raise ValueError("current_year must come after loss_year")
    if current_year > last:
        return LossCarryForward(
            loss_year,
            first,
            last,
            remaining,
            current_year,
            0.0,
            0.0,
            forfeited=remaining,
            expired=True,
        )
    if current_income is None:
        return LossCarryForward(loss_year, first, last, remaining, current_year)
    deductible = min(remaining, max(current_income, 0.0))
    after = remaining - deductible
    forfeited = after if current_year == last else 0.0
    return LossCarryForward(
        loss_year, first, last, remaining, current_year, deductible, after, forfeited
    )


def late_payment_days(due_date: date, paid_date: date) -> int:
    """Late days: from the day after the due date up to the day before the payment date."""
    return max((paid_date - due_date).days - 1, 0)


def late_payment_interest(amount: float, days: int, daily_rate: float) -> float:
    """Late-payment interest at the daily rate the law states (a fraction: 0,03%/ngày is 0.0003)."""
    if amount < 0 or days < 0 or daily_rate <= 0:
        raise ValueError("amount and days must not be negative")
    return round(amount * daily_rate * days)


@dataclass(frozen=True)
class NonDeductibleInterest:
    capital_shortfall: float
    total_loans: float
    total_interest: float
    ratio: float
    non_deductible: float


def non_deductible_loan_interest(
    capital_shortfall: float, loans: list[float], total_interest: float
) -> NonDeductibleInterest:
    """Interest that matches the unpaid charter capital (NĐ 320/2025 Điều 10 Khoản 9)."""
    total_loans = sum(loans)
    if total_loans <= 0 or total_interest < 0:
        raise ValueError("loans must be positive and interest must not be negative")
    ratio = min(max(capital_shortfall, 0.0) / total_loans, 1.0)
    return NonDeductibleInterest(
        capital_shortfall,
        total_loans,
        total_interest,
        ratio,
        round(ratio * total_interest),
    )


# ---------------------------------------------------------------------------
# Formatting helpers
# ---------------------------------------------------------------------------


def _norm(text: str) -> str:
    return " ".join((text or "").lower().split())


def _law_text(retrieved_chunks: list) -> str:
    return _norm(
        " ".join(
            str((hit.payload or {}).get("text_content") or "")
            for hit in retrieved_chunks
        )
    )


def _fmt_date(value: date) -> str:
    return f"{value.day:02d}/{value.month:02d}/{value.year}"


def _date_numbers(*values: date) -> set[str]:
    numbers: set[str] = set()
    for value in values:
        numbers |= {str(value.day), str(value.month), str(value.year)}
    return numbers


def _money_numbers(*amounts: float) -> set[str]:
    numbers: set[str] = set()
    for amount in amounts:
        if amount > 0:
            numbers |= money_representations(amount)
    return numbers


def _hint(
    lines: list[str],
    authorized: set[str],
    *,
    expected: set[str] | None = None,
    expected_label: str | None = None,
    expected_name: str = "kết quả",
    dates: set[tuple[int, int]] | None = None,
) -> CitCalcHint:
    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=expected or set(),
        expected_tax_label=expected_label,
        expected_result_name=expected_name,
        authorized_dates=dates or set(),
    )


def _ask(facts: list[str], topic: str, *, category: Literal["late_payment", "other"] = "other") -> MissingFacts:
    return MissingFacts(
        tuple(facts),
        f"Để tính {topic}, vui lòng cho biết thêm: " + ", ".join(facts) + ".",
        category=category,
    )


def _premise_line(proposed: date | None, result: date) -> list[str]:
    """Only emit a True/False verdict when the question explicitly proposes a deadline date."""
    if proposed is None:
        return []
    if proposed == result:
        return [
            f"- Ngày {_fmt_date(proposed)} nêu trong câu hỏi KHỚP với kết quả tính."
        ]
    return [
        f'- Ngày {_fmt_date(proposed)} nêu trong câu hỏi KHÔNG khớp với kết quả tính: kết luận mở đầu bằng "Sai".'
    ]
