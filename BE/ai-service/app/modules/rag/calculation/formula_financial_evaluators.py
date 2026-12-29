"""Formula evaluators for late-payment interest, charter-shortfall interest, and revenue reductions."""

from app.core.cit_math import format_vnd_human, normalize_number_token
from app.core.legal_params import RevenueReduction
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.fact_extractor import (
    CharterInterestFacts,
    LatePaymentFacts,
    RevenueReductionFacts,
    money_to_vnd,
    parse_iso_date,
)
from app.modules.rag.calculation.formula_math import (
    MissingFacts,
    _ask,
    _date_numbers,
    _fmt_date,
    _hint,
    _money_numbers,
    late_payment_days,
    late_payment_interest,
    non_deductible_loan_interest,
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
        return _ask(missing, "tiền chậm nộp", category="late_payment")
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
