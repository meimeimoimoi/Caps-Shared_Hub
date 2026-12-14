"""Formula evaluators for filing deadlines and loss carry-forward."""

from datetime import date

from app.core.cit_math import format_vnd_human
from app.core.legal_params import FilingPeriods
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.fact_extractor import (
    FilingDeadlineFacts,
    LossCarryFacts,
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
    _premise_line,
    carry_forward_loss,
    filing_deadline,
)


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
