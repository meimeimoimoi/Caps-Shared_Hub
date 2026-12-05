"""Deterministic answers for CIT questions that follow a fixed legal formula.

The local 8B model extracts structured facts from the question (`fact_extractor.py`), statutory parameters
are parsed from the retrieved law (`legal_params.py`), and the pure functions here compute the exact figure.
A concrete calculation question missing a required fact returns `MissingFacts` so the caller asks back.
"""

import calendar
import re
from dataclasses import dataclass
from datetime import date, timedelta

from app.core.cit_math import (
    format_vnd_human,
    money_representations,
    normalize_number_token,
)
from app.core.legal_params import (
    FilingPeriods,
    RevenueReduction,
    parse_filing_periods,
    parse_late_payment_daily_rate,
    parse_loss_carry_years,
    parse_revenue_reduction,
)
from app.modules.rag.cit_calculator import CitCalcHint
from app.modules.rag.fact_extractor import (
    CharterInterestFacts,
    FilingDeadlineFacts,
    LatePaymentFacts,
    LossCarryFacts,
    RevenueReductionFacts,
    extract_formula_facts,
    money_to_vnd,
    parse_iso_date,
)

MISSING_FACTS = "thiếu dữ kiện"
VERIFIED_HEADER = "KẾT QUẢ TÍNH ĐÃ KIỂM TOÁN BẰNG CODE (BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):"

# No statutory figure lives in this module: filing periods, loss carry years, late-payment rates and
# reduction rules are read from the retrieved law by `app.core.legal_params` and passed in.


@dataclass(frozen=True)
class MissingFacts:
    """A calculation question without the facts its formula needs; `message` asks the user for them."""

    facts: tuple[str, ...]
    message: str
    status: str = MISSING_FACTS


# ---------------------------------------------------------------------------
# Pure rules (unchanged)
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


def _ask(facts: list[str], topic: str) -> MissingFacts:
    return MissingFacts(
        tuple(facts),
        f"Để tính {topic}, vui lòng cho biết thêm: " + ", ".join(facts) + ".",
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


# ---------------------------------------------------------------------------
# Formula evaluators (consume structured facts + retrieved law parameters)
# ---------------------------------------------------------------------------


def _eval_filing_deadline(
    facts: FilingDeadlineFacts, periods: FilingPeriods
) -> CitCalcHint | MissingFacts | None:
    if facts.is_quarterly:
        return None
    proposed = parse_iso_date(facts.proposed_deadline)

    if facts.event_type == "decision":
        days = periods.days_after_decision
        decision = parse_iso_date(facts.decision_date)
        if not days or decision is None:
            return None
        result = filing_deadline(decision_date=decision, days_after_decision=days)
        lines = [
            f"- Ngày có quyết định = {_fmt_date(decision)}",
            f"- Hạn nộp hồ sơ quyết toán = ngày thứ {days:02d} kể từ ngày có quyết định = {_fmt_date(result)}",
        ] + _premise_line(proposed, result)
        return _hint(
            lines,
            _date_numbers(decision, result) | {str(days)},
            expected={str(result.day)},
            expected_label=_fmt_date(result),
            expected_name="hạn nộp hồ sơ quyết toán",
            dates={(result.day, result.month), (decision.day, decision.month)},
        )

    months = periods.months_after_year_end
    if not months:
        return None
    year_end = parse_iso_date(facts.fiscal_year_end)
    if year_end is None and facts.fiscal_year and not facts.non_calendar_fiscal_year:
        year_end = date(facts.fiscal_year, 12, 31)
    if year_end is None:
        if facts.non_calendar_fiscal_year:
            return _ask(["ngày kết thúc năm tài chính"], "hạn nộp hồ sơ quyết toán")
        return None

    result = filing_deadline(fiscal_year_end=year_end, months_after_year_end=months)
    lines = [
        f"- Ngày kết thúc năm tài chính = {_fmt_date(year_end)}",
        f"- Hạn nộp hồ sơ quyết toán = ngày cuối cùng của tháng thứ {months:02d} kể từ ngày kết thúc năm tài chính "
        f"= {_fmt_date(result)}",
    ] + _premise_line(proposed, result)
    return _hint(
        lines,
        _date_numbers(year_end, result) | {str(months)},
        expected={str(result.day)},
        expected_label=_fmt_date(result),
        expected_name="hạn nộp hồ sơ quyết toán",
        dates={(result.day, result.month), (year_end.day, year_end.month)},
    )


def _eval_loss_carry(
    facts: LossCarryFacts, max_years: int
) -> CitCalcHint | MissingFacts | None:
    loss_amount = money_to_vnd(facts.loss_amount)
    already_used = money_to_vnd(facts.already_used) or 0.0
    valid_incomes = sorted(
        (item.year, vnd)
        for item in facts.incomes
        if (vnd := money_to_vnd(item.amount)) is not None
    )

    if facts.loss_year is None:
        if loss_amount is not None or valid_incomes:
            return _ask(["năm phát sinh lỗ"], "số lỗ được chuyển")
        return None

    loss_year = facts.loss_year
    first, last = loss_year + 1, loss_year + max_years
    incomes_after = [(yr, inc) for yr, inc in valid_incomes if yr > loss_year]
    target_year = (
        facts.target_year
        if (facts.target_year and facts.target_year > loss_year)
        else None
    )

    if loss_amount is None or loss_amount <= 0:
        if facts.asks_amount and (incomes_after or already_used > 0):
            return _ask(["số lỗ phát sinh"], "số lỗ được chuyển")
        lines = [
            f"- Năm phát sinh lỗ = {loss_year}",
            f"- Thời gian chuyển lỗ tối đa {max_years:02d} năm liên tục: từ năm {first} đến hết năm {last} "
            f"(năm cuối cùng được chuyển = {last})",
        ]
        authorized = {str(loss_year), str(first), str(last), str(max_years)}
        if target_year is not None:
            authorized.add(str(target_year))
            lines.append(
                f"- Năm {target_year} đã quá năm {last}: KHÔNG còn được chuyển lỗ"
                if target_year > last
                else f"- Năm {target_year} vẫn trong thời gian chuyển lỗ (đến hết năm {last})"
            )
        return _hint(
            lines,
            authorized,
            expected={str(last)},
            expected_label=str(last),
            expected_name="năm cuối cùng được chuyển lỗ",
        )

    lines = [
        f"- Năm phát sinh lỗ = {loss_year}",
        f"- Thời gian chuyển lỗ tối đa {max_years:02d} năm liên tục: từ năm {first} đến hết năm {last} "
        f"(năm cuối cùng được chuyển = {last})",
        f"- Số lỗ phát sinh = {format_vnd_human(loss_amount)}",
    ]
    authorized = {
        str(loss_year),
        str(first),
        str(last),
        str(max_years),
    } | _money_numbers(loss_amount, already_used)
    if already_used:
        lines.append(
            f"- Số lỗ đã chuyển các năm trước = {format_vnd_human(already_used)}"
        )

    used_so_far = already_used
    remaining_before = max(loss_amount - max(used_so_far, 0.0), 0.0)
    authorized |= _money_numbers(remaining_before)
    lines.append(f"- Số lỗ còn được chuyển = {format_vnd_human(remaining_before)}")

    expected, label, name = {str(last)}, str(last), "năm cuối cùng được chuyển lỗ"
    seen_years: set[int] = set()

    for yr, inc in incomes_after:
        seen_years.add(yr)
        res = carry_forward_loss(
            loss_year, loss_amount, used_so_far, yr, inc, max_years=max_years
        )
        authorized.add(str(yr))
        if res.expired:
            authorized |= _money_numbers(res.forfeited)
            lines.append(
                f"- Năm {yr} đã quá năm {last}: KHÔNG được chuyển tiếp; "
                f"số lỗ {format_vnd_human(res.forfeited)} không được trừ nữa"
            )
            expected, label, name = {"0"}, "0 đồng", "số lỗ được trừ"
            break
        deductible = res.deductible_now or 0.0
        rem_after = res.remaining_after or 0.0
        used_so_far += deductible
        authorized |= _money_numbers(inc, deductible, rem_after)
        lines.append(f"- Thu nhập tính thuế năm {yr} = {format_vnd_human(inc)}")
        lines.append(f"- Số lỗ được trừ vào năm {yr} = {format_vnd_human(deductible)}")
        if res.forfeited:
            lines.append(
                f"- Năm {yr} là năm cuối cùng: số lỗ còn lại {format_vnd_human(res.forfeited)} không được chuyển tiếp"
            )
        else:
            lines.append(
                f"- Số lỗ còn lại chuyển sang năm sau = {format_vnd_human(rem_after)}"
            )
        expected = _money_numbers(deductible) or {"0"}
        label, name = format_vnd_human(deductible), f"số lỗ được trừ năm {yr}"

    if target_year is not None and target_year not in seen_years:
        res = carry_forward_loss(
            loss_year, loss_amount, used_so_far, target_year, None, max_years=max_years
        )
        authorized.add(str(target_year))
        if res.expired:
            authorized |= _money_numbers(res.forfeited)
            lines.append(
                f"- Năm {target_year} đã quá năm {last}: KHÔNG được chuyển tiếp; "
                f"số lỗ {format_vnd_human(res.forfeited)} không được trừ nữa"
            )
            expected, label, name = {"0"}, "0 đồng", "số lỗ được chuyển"
        else:
            lines.append(
                f"- Năm {target_year} vẫn trong thời gian chuyển lỗ (đến hết năm {last}); "
                f"số lỗ tối đa còn được chuyển = {format_vnd_human(res.remaining_before)}"
            )

    return _hint(
        lines, authorized, expected=expected, expected_label=label, expected_name=name
    )


def _eval_late_payment(
    facts: LatePaymentFacts, daily_rate: float, law: str
) -> CitCalcHint | MissingFacts | None:
    amount = money_to_vnd(facts.tax_amount)
    days = (
        facts.late_days
        if (facts.late_days is not None and facts.late_days >= 0)
        else None
    )
    due = parse_iso_date(facts.due_date)
    paid = parse_iso_date(facts.paid_date)

    if days is None and due and paid and "liền kề trước" in law:
        days = late_payment_days(due, paid)

    has_amount = amount is not None
    has_period = days is not None or (due is not None and paid is not None)
    if not has_amount and not has_period:
        return None
    if has_amount != has_period:
        missing = []
        if not has_amount:
            missing.append("số tiền thuế chậm nộp")
        if not has_period:
            missing.append("số ngày chậm nộp (hoặc ngày hết hạn nộp và ngày đã nộp)")
        return _ask(missing, "tiền chậm nộp")
    if amount is None or days is None:
        return None

    interest = late_payment_interest(amount, days, daily_rate)
    rate_label = f"{daily_rate * 100:g}".replace(".", ",")
    lines = [f"- Số tiền thuế chậm nộp = {format_vnd_human(amount)}"]
    authorized = _money_numbers(amount, interest) | {
        str(days),
        normalize_number_token(rate_label),
    }
    if due and paid:
        lines.append(
            f"- Số ngày chậm nộp (từ ngày tiếp theo ngày {_fmt_date(due)} đến ngày liền kề trước ngày {_fmt_date(paid)}) = {days} ngày"
        )
        authorized |= _date_numbers(due, paid)
    else:
        lines.append(f"- Số ngày chậm nộp = {days} ngày")
    lines.append(
        f"- Tiền chậm nộp = {format_vnd_human(amount)} × {rate_label}%/ngày × {days} ngày = {format_vnd_human(interest)}"
    )
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(interest) or {"0"},
        expected_label=format_vnd_human(interest),
        expected_name="số tiền chậm nộp",
    )


def _eval_charter_interest(
    facts: CharterInterestFacts,
) -> CitCalcHint | MissingFacts | None:
    shortfall = money_to_vnd(facts.capital_shortfall)
    if shortfall is None:
        charter = money_to_vnd(facts.charter_capital)
        contributed = money_to_vnd(facts.contributed_capital)
        if charter is not None and contributed is not None:
            shortfall = max(charter - contributed, 0.0)

    loans: list[float] = []
    derived_interests: list[float] = []
    all_loans_have_interest = True
    for item in facts.loans:
        principal = money_to_vnd(item.principal)
        if principal is None or principal <= 0:
            continue
        loans.append(principal)
        loan_interest = money_to_vnd(item.interest)
        if loan_interest is None and item.annual_rate_pct is not None and item.months:
            loan_interest = round(
                principal * item.annual_rate_pct / 100 * item.months / 12
            )
        if loan_interest is not None:
            derived_interests.append(loan_interest)
        else:
            all_loans_have_interest = False

    total_interest = money_to_vnd(facts.total_interest)
    if (
        total_interest is None
        and loans
        and all_loans_have_interest
        and derived_interests
    ):
        total_interest = sum(derived_interests)

    if shortfall is None and not loans and total_interest is None:
        return None
    missing = []
    if shortfall is None:
        missing.append(
            "số vốn điều lệ còn thiếu (hoặc vốn điều lệ đăng ký và số đã góp)"
        )
    if not loans:
        missing.append("số tiền từng khoản vay")
    if total_interest is None:
        missing.append("tổng số lãi vay phát sinh (hoặc lãi suất và thời gian vay)")
    if missing:
        return _ask(missing, "phần lãi vay không được trừ")

    assert shortfall is not None and total_interest is not None
    result = non_deductible_loan_interest(shortfall, loans, total_interest)
    pct = round(result.ratio * 100, 2)
    pct_label = f"{pct:g}".replace(".", ",")
    lines = [f"- Vốn điều lệ còn thiếu = {format_vnd_human(shortfall)}"]
    if len(loans) == 1:
        lines.append(
            f"- Khoản vay = {format_vnd_human(loans[0])}; lãi vay = {format_vnd_human(total_interest)}"
        )
        lines.append(
            f"- Lãi vay tương ứng phần vốn điều lệ còn thiếu = {format_vnd_human(total_interest)} × "
            f"{format_vnd_human(min(shortfall, loans[0]))} / {format_vnd_human(loans[0])} = {format_vnd_human(result.non_deductible)}"
        )
    else:
        lines.append(
            f"- Tổng các khoản vay = {' + '.join(format_vnd_human(a) for a in loans)} = {format_vnd_human(result.total_loans)}"
        )
        lines.append(f"- Tổng lãi vay = {format_vnd_human(total_interest)}")
        lines.append(
            f"- Tỷ lệ = vốn còn thiếu / tổng tiền vay = {format_vnd_human(shortfall)} / {format_vnd_human(result.total_loans)}"
            f" = {pct_label}%"
        )
        lines.append(
            f"- Lãi vay không được trừ = {pct_label}% × {format_vnd_human(total_interest)} = {format_vnd_human(result.non_deductible)}"
        )
    deductible = total_interest - result.non_deductible
    lines.append(
        f"- Lãi vay còn lại được trừ (nếu đủ điều kiện khác) = {format_vnd_human(deductible)}"
    )
    authorized = _money_numbers(
        shortfall,
        *loans,
        result.total_loans,
        total_interest,
        result.non_deductible,
        deductible,
    ) | {normalize_number_token(str(pct)), str(len(loans))}
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(result.non_deductible) or {"0"},
        expected_label=format_vnd_human(result.non_deductible),
        expected_name="phần lãi vay không được trừ",
    )


def _years_label(rule: RevenueReduction) -> str:
    return ", ".join(str(y) for y in sorted(rule.tax_years))


def _eval_revenue_reduction(
    facts: RevenueReductionFacts, rule: RevenueReduction
) -> CitCalcHint | MissingFacts | None:
    revenue = money_to_vnd(facts.revenue)
    tax_before = money_to_vnd(facts.tax_before_reduction)
    # Guard against extractor confusing revenue with tax payable (tax cannot be >= revenue).
    if revenue is not None and tax_before is not None and tax_before >= revenue:
        tax_before = None
    if revenue is None:
        if tax_before is not None:
            return _ask(
                [f"tổng doanh thu năm của kỳ tính thuế (năm {_years_label(rule)})"],
                f"số thuế TNDN được giảm {rule.rate_pct:g}%",
            )
        return None

    tax_year = facts.tax_year
    pct = f"{rule.rate_pct:g}"
    limit_label = format_vnd_human(rule.revenue_limit)
    years_label = _years_label(rule)
    not_eligible = (
        f"doanh thu vượt {limit_label} hoặc kỳ tính thuế không thuộc năm {years_label}"
    )
    lines = [
        f"- Tổng doanh thu năm = {format_vnd_human(revenue)} (điều kiện: không quá {limit_label})"
    ]
    authorized = (
        _money_numbers(revenue, rule.revenue_limit)
        | {pct}
        | {str(y) for y in rule.tax_years}
    )
    if tax_year is not None:
        authorized.add(str(tax_year))

    if tax_before is None:
        eligible = rule.applies(revenue, tax_year)
        lines.append(
            f"- Kết quả: ĐỦ điều kiện về doanh thu để được giảm {pct}% số thuế TNDN phải nộp kỳ tính thuế năm {years_label}"
            if eligible
            else f"- Kết quả: KHÔNG đủ điều kiện giảm {pct}% ({not_eligible})"
        )
        return _hint(lines, authorized)

    result = rule.reduce(tax_before, revenue, tax_year)
    authorized |= _money_numbers(tax_before, result.reduction, result.tax_after) | {
        f"{100 - rule.rate_pct:g}"
    }
    lines.append(f"- Số thuế TNDN trước giảm = {format_vnd_human(tax_before)}")
    if result.eligible:
        lines.append(
            f"- Số thuế được giảm {pct}% = {format_vnd_human(result.reduction)}"
        )
        lines.append(
            f"- Số thuế TNDN phải nộp sau giảm = {format_vnd_human(result.tax_after)}"
        )
    else:
        lines.append(
            f"- KHÔNG đủ điều kiện giảm {pct}% ({not_eligible}): "
            f"số thuế phải nộp giữ nguyên {format_vnd_human(result.tax_after)}"
        )
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(result.tax_after) or {"0"},
        expected_label=format_vnd_human(result.tax_after),
        expected_name="số thuế TNDN phải nộp sau giảm",
    )


# ---------------------------------------------------------------------------
# Entry points used by the generator
# ---------------------------------------------------------------------------


_FILING_Q_RE = re.compile(
    r"\b(?:hạn\s+nộp|thời\s+hạn|chậm\s+nhất|hạn\s+quyết\s+toán|nộp\s+hồ\s+sơ\s+quyết\s+toán)\b",
    re.IGNORECASE,
)
_LOSS_Q_RE = re.compile(r"\b(?:lỗ|chuyển\s+lỗ|bù\s+trừ\s+lỗ)\b", re.IGNORECASE)
_LATE_Q_RE = re.compile(r"\b(?:chậm\s+nộp|trễ\s+hạn|quá\s+hạn)\b", re.IGNORECASE)
_CHARTER_Q_RE = re.compile(r"\b(?:vốn\s+điều\s+lệ|góp\s+thiếu|lãi\s+vay)\b", re.IGNORECASE)
_REDUCTION_Q_RE = re.compile(r"\b(?:giảm|nghị\s+quyết\s+43|398)\b", re.IGNORECASE)


def evaluate_formula(
    question: str, retrieved_chunks: list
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
    if reduction_rule is not None and _REDUCTION_Q_RE.search(q_norm):
        active.add("revenue_reduction")

    if not active:
        return None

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
