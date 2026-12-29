"""Statutory cap tools (welfare spending, passenger-car depreciation, per-unit expenses)."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

from app.core.cit_math import (
    format_vnd_human,
    money_representations,
    normalize_number_token,
)
from app.core.legal_params import (
    COUNT_PATTERN,
    expense_subject,
    positive_counts,
    PerUnitExpenseCap,
    parse_car_depreciation_cap,
    parse_per_unit_expense_caps,
    parse_welfare_cap_months,
)
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.formula_math import (
    VERIFIED_HEADER,
    MissingFacts,
    _ask,
)
from app.modules.rag.tools.registry import TaxToolContext, TaxToolSpec, ToolRegistry


class WelfareCapArgs(BaseModel):
    """Arguments for computing deductible and excess employee welfare spending."""

    cap_only: bool = Field(
        default=False, description="True only when the request asks for the limit, not actual or excess spending."
    )
    avg_monthly_salary: float | None = Field(
        default=None,
        description="Average monthly salary in VND when stated directly.",
    )
    annual_payroll: float | None = Field(
        default=None,
        description="Total annual realized payroll in VND when average monthly salary is not directly stated.",
    )
    payroll_months: int | None = Field(
        default=None, description="Months actually covered by the payroll. Never infer a full year.",
    )
    welfare_spending: float | None = Field(
        default=None,
        description="Total actual direct employee welfare spending in VND.",
    )


class CarDepreciationCapArgs(BaseModel):
    """Arguments for computing passenger-car depreciation cap and non-deductible excess."""

    original_cost: float | None = Field(
        default=None,
        description="Original cost (nguyen gia) of the passenger car in VND.",
    )
    depreciation_years: float | None = Field(
        default=None,
        description="Number of depreciation years for the car.",
    )
    vehicle_use: str | None = Field(
        default=None, description="Exact quote of the actual use of this vehicle, including qualifications.",
    )
    use_status: Literal["actual", "uncertain", "multiple", "hypothetical"] | None = Field(
        default=None, description="Classify the stated use, without deciding whether it is legally exempt.",
    )
    seat_count: int | None = Field(
        default=None,
        description="Number of seats of the car when stated in the question.",
    )


class StatutoryExpenseCapArgs(BaseModel):
    """Arguments for computing per-unit or per-period statutory expense caps (uniforms, voluntary pension, etc.)."""

    expense_label: str = Field(
        default="khoản chi",
        description="Copy the complete expense name including all qualifying words from the user.",
    )
    actual_spending: float | None = Field(
        default=None,
        description="Actual total spending for this expense in VND.",
    )
    unit_count: int | None = Field(
        default=None,
        description="Number of people explicitly stated by the user, otherwise null.",
    )
    months: int | None = Field(
        default=None,
        description="Duration in months explicitly stated by the user, otherwise null.",
    )
    statutory_cap_per_unit: float | None = Field(
        default=None,
        description="Statutory cap per unit/period in VND if stated.",
    )


def _match_per_unit_cap(
    law_caps: list[PerUnitExpenseCap],
    statutory_cap_per_unit: float | None,
    expense_label: str,
    question: str,
) -> PerUnitExpenseCap | None:
    # A proposed amount can verify a match, never select between conflicting rules.
    label = expense_subject(expense_label)
    if not label:
        return None
    candidates = {
        (cap.cap_vnd, cap.per_person, cap.per_month): cap
        for cap in law_caps if cap.subject == label and cap.applies_to(question)
    }
    if len(candidates) != 1:
        return None
    cap = next(iter(candidates.values()))
    if statutory_cap_per_unit is not None and abs(cap.cap_vnd - statutory_cap_per_unit) > 1.0:
        return None
    return cap


# Match a count with its own unit, never another operand with the same number.
_PERSON_COUNT = re.compile(COUNT_PATTERN + r"(?:người|nhân viên|lao động|công nhân)\b", re.I)
_MONTH_COUNT = re.compile(COUNT_PATTERN + r"tháng\b", re.I)
MONTHS_PER_YEAR = 12
_FULL_YEAR = re.compile(r"\b(?:cả|trọn|đủ|một|0?1)\s+năm\b", re.I)


def _stated_count(pattern: re.Pattern, text: str) -> int | None:
    counts = positive_counts(pattern, text)
    if pattern is _MONTH_COUNT and not counts and _FULL_YEAR.search(text):
        return MONTHS_PER_YEAR
    return counts.pop() if len(counts) == 1 and 0 not in counts else None


def stated_expense_counts(text: str) -> dict[str, int | None]:
    return {
        "unit_count": _stated_count(_PERSON_COUNT, text),
        "months": _stated_count(_MONTH_COUNT, text),
    }


def _execute_welfare_cap(
    args: WelfareCapArgs, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    cap_months = parse_welfare_cap_months(ctx.law_text)
    if cap_months is None:
        return None

    monthly_salary: float | None = None
    used_annual_payroll = False
    if args.avg_monthly_salary is not None and args.avg_monthly_salary > 0:
        monthly_salary = float(args.avg_monthly_salary)
    elif args.annual_payroll is not None and args.annual_payroll > 0:
        months = _stated_count(_MONTH_COUNT, ctx.question)
        if months is None or months > MONTHS_PER_YEAR or args.payroll_months not in (None, months):
            return _ask(["số tháng thực tế của quỹ lương"], "lương bình quân tháng")
        monthly_salary = float(args.annual_payroll) / months
        used_annual_payroll = True

    welfare = (
        float(args.welfare_spending)
        if args.welfare_spending is not None and args.welfare_spending >= 0
        else None
    )

    if monthly_salary is None and welfare is None:
        return None
    if monthly_salary is None:
        return _ask(
            ["lương bình quân tháng (hoặc tổng quỹ lương năm)"],
            "mức chi phúc lợi được trừ và phần vượt mức",
        )

    cap = monthly_salary * cap_months
    cap_months_label = f"{cap_months:g}".replace(".", ",")
    authorized: set[str] = (
        money_representations(monthly_salary)
        | money_representations(cap)
        | {normalize_number_token(f"{cap_months:g}")}
    )
    if used_annual_payroll and args.annual_payroll is not None:
        authorized |= money_representations(float(args.annual_payroll)) | {str(months)}

    if welfare is None:
        if args.cap_only:
            lines: list[str] = []
            if used_annual_payroll and args.annual_payroll is not None:
                lines.append(
                    f"- Quỹ tiền lương thực hiện năm = {format_vnd_human(float(args.annual_payroll))}; "
                    f"lương bình quân 1 tháng = {format_vnd_human(float(args.annual_payroll))} / {months} = {format_vnd_human(monthly_salary)}"
                )
            else:
                lines.append(f"- Lương bình quân tháng = {format_vnd_human(monthly_salary)}")
            lines.append(
                f"- Mức chi phúc lợi tối đa được trừ ({cap_months_label} tháng lương bình quân) = {format_vnd_human(cap)}"
            )
            return CitCalcHint(
                prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
                authorized_numbers=authorized,
                expected_tax_numbers=money_representations(cap),
                expected_tax_label=format_vnd_human(cap),
                expected_result_name="mức chi phúc lợi tối đa được trừ",
            )
        return _ask(
            ["tổng chi phúc lợi trong năm"],
            "phần chi phúc lợi vượt mức, không được trừ",
        )

    excess = max(welfare - cap, 0.0)
    deductible = min(welfare, cap)
    authorized |= money_representations(welfare) | money_representations(deductible)
    if excess > 0:
        authorized |= money_representations(excess)
    else:
        authorized.add("0")

    lines = []
    if used_annual_payroll and args.annual_payroll is not None:
        lines.append(
            f"- Quỹ tiền lương thực hiện năm = {format_vnd_human(float(args.annual_payroll))}; "
            f"lương bình quân 1 tháng = {format_vnd_human(float(args.annual_payroll))} / {months} = {format_vnd_human(monthly_salary)}"
        )
    else:
        lines.append(f"- Lương bình quân tháng = {format_vnd_human(monthly_salary)}")
    lines.extend(
        [
            f"- Mức chi phúc lợi tối đa được trừ ({cap_months_label} tháng lương bình quân) = {format_vnd_human(cap)}",
            f"- Tổng chi phúc lợi trong năm = {format_vnd_human(welfare)}",
            f"- Phần chi phúc lợi được trừ = {format_vnd_human(deductible)}",
            f"- Phần chi phúc lợi vượt mức, không được trừ = {format_vnd_human(excess)}",
        ]
    )

    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=money_representations(excess) if excess > 0 else set(),
        expected_tax_label=format_vnd_human(excess),
        expected_result_name="phần chi phúc lợi vượt mức, không được trừ",
    )


_SEAT_COUNT = re.compile(COUNT_PATTERN + r"chỗ\b", re.I)
_VEHICLE_USE = re.compile(r"\b(?:sử dụng|dùng|phục vụ|đưa đón)\s+(?:(?:cho|để|làm)\s+)*")


def _matches_vehicle_exception(
    text: str, exceptions: str, args: CarDepreciationCapArgs,
) -> bool | None:
    """Compare one complete, affirmative use to alternatives from this provision."""
    if args.use_status not in (None, "actual"):
        return None
    text = " ".join(text.lower().split())
    quoted = " ".join((args.vehicle_use or "").lower().split())
    if quoted and quoted not in text:
        return None
    uses = list(_VEHICLE_USE.finditer(text))
    if len(uses) > 1:
        return None
    if uses:
        start = uses[0].start()
        fragment = re.split(r"[,;.!?\n]", text[uses[0].end():], maxsplit=1)[0].strip()
        if quoted and fragment not in quoted and quoted not in fragment:
            return None
    else:
        start = 0
        fragment = re.split(r"[,;.!?\n]", text, maxsplit=1)[0].strip()
        fragment = _SEAT_COUNT.split(fragment, maxsplit=1)[0].strip()
        if not fragment.startswith(("xe ", "ô tô ")):
            return None
    before = re.split(r"[,;.!?]", text[:start])[-1]
    if re.search(r"\b(?:không|chưa|chẳng|trừ|nếu|hay|hoặc|và|giả định|giả sử)\b", before + " " + fragment):
        return None
    observed = fragment.removeprefix("ô tô ").removeprefix("xe ")
    if not observed:
        return None
    for item in exceptions.split(","):
        item = item.strip().removeprefix("trường hợp ").strip()
        purpose = _VEHICLE_USE.sub("", item, count=1).removeprefix("ô tô ").removeprefix("xe ")
        if not purpose or purpose in ("xe", "ô tô"):
            return None
        if observed == purpose:
            return True
        if set(observed.split()) & set(purpose.split()) or purpose in text:
            return None
    return False if uses else None


def _execute_car_depreciation_cap(
    args: CarDepreciationCapArgs, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    cap_info = parse_car_depreciation_cap(ctx.law_text)
    if cap_info is None or cap_info.max_seats is None:
        return None
    seats = _stated_count(_SEAT_COUNT, ctx.question)
    if seats is None:
        return _ask(["số chỗ ngồi của xe"], "giới hạn khấu hao ô tô")
    if args.seat_count is not None and seats != args.seat_count:
        return None

    is_exempt = seats > cap_info.max_seats
    if not is_exempt and cap_info.exception_text is not None:
        is_exempt = _matches_vehicle_exception(ctx.question, cap_info.exception_text, args)
        if is_exempt is None:
            return _ask(["mục đích sử dụng cụ thể của xe"], "giới hạn khấu hao ô tô")

    if is_exempt:
        authorized: set[str] = {"0"} | money_representations(cap_info.cap_vnd)
        authorized.update((str(seats), str(cap_info.max_seats)))
        lines: list[str] = []
        if seats > cap_info.max_seats:
            lines.append(
                f"- Xe {seats} chỗ (trên {cap_info.max_seats} chỗ) thuộc trường hợp KHÔNG bị khống chế nguyên giá {format_vnd_human(cap_info.cap_vnd)}."
            )
        else:
            lines.append(
                f"- Xe thuộc đối tượng được miễn áp dụng mức khống chế nguyên giá {format_vnd_human(cap_info.cap_vnd)}."
            )

        if args.original_cost is not None and args.original_cost > 0:
            cost = float(args.original_cost)
            authorized |= money_representations(cost)
            lines.append(
                f"- Nguyên giá xe = {format_vnd_human(cost)} (được tính khấu hao toàn bộ nếu đáp ứng đủ điều kiện theo quy định)."
            )
            if args.depreciation_years is not None and args.depreciation_years > 0:
                years = float(args.depreciation_years)
                years_label = f"{years:g}".replace(".", ",")
                annual_deductible = cost / years
                authorized |= money_representations(annual_deductible) | {
                    normalize_number_token(f"{years:g}")
                }
                lines.append(
                    f"- Số khấu hao được trừ mỗi năm = {format_vnd_human(cost)} / {years_label} năm = {format_vnd_human(annual_deductible)}"
                )

        lines.append("- Phần khấu hao không được trừ do vượt mức khống chế = 0 đồng")
        return CitCalcHint(
            prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
            authorized_numbers=authorized,
            expected_tax_numbers=set(),
            expected_tax_label="0 đồng",
            expected_result_name="phần khấu hao không được trừ mỗi năm",
        )

    if args.original_cost is None and args.depreciation_years is None:
        return None
    if args.original_cost is None or args.original_cost <= 0:
        return _ask(["nguyên giá ô tô"], "phần khấu hao không được trừ")
    if args.depreciation_years is None or args.depreciation_years <= 0:
        return _ask(["số năm trích khấu hao"], "phần khấu hao không được trừ mỗi năm")

    cost = float(args.original_cost)
    years = float(args.depreciation_years)
    years_label = f"{years:g}".replace(".", ",")
    excess_cost = max(cost - cap_info.cap_vnd, 0.0)
    annual_excess = excess_cost / years
    annual_deductible = min(cost, cap_info.cap_vnd) / years

    authorized = (
        money_representations(cost)
        | money_representations(cap_info.cap_vnd)
        | money_representations(annual_deductible)
        | {normalize_number_token(f"{years:g}")}
    )
    if excess_cost > 0:
        authorized |= money_representations(excess_cost) | money_representations(annual_excess)
    else:
        authorized.add("0")
    authorized.update((str(seats), str(cap_info.max_seats)))

    lines = [
        f"- Nguyên giá xe = {format_vnd_human(cost)}; mức nguyên giá tối đa được trích khấu hao = {format_vnd_human(cap_info.cap_vnd)}",
        f"- Phần nguyên giá vượt mức = {format_vnd_human(excess_cost)}",
        f"- Số khấu hao được trừ mỗi năm = {format_vnd_human(annual_deductible)}",
        f"- Phần khấu hao không được trừ mỗi năm = {format_vnd_human(excess_cost)} / {years_label} năm = {format_vnd_human(annual_excess)}",
    ]

    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=(
            money_representations(annual_excess)
            if excess_cost > 0 and annual_excess > 0
            else set()
        ),
        expected_tax_label=format_vnd_human(annual_excess),
        expected_result_name="phần khấu hao không được trừ mỗi năm",
    )


def _execute_statutory_expense_cap(
    args: StatutoryExpenseCapArgs, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    law_caps = parse_per_unit_expense_caps(ctx.law_text)
    matched_cap = _match_per_unit_cap(
        law_caps,
        args.statutory_cap_per_unit,
        args.expense_label,
        ctx.question,
    )
    if matched_cap is None:
        return None

    missing = []
    if args.actual_spending is None:
        missing.append(f"số tiền {args.expense_label} thực tế đã chi")
    counts = stated_expense_counts(ctx.question)
    effective_units = counts["unit_count"] if matched_cap.per_person else 1
    effective_months = counts["months"] if matched_cap.per_month else 1
    if effective_units is None:
        missing.append("số người áp dụng khoản chi")
    if effective_months is None:
        missing.append("số tháng áp dụng khoản chi")
    if missing:
        return _ask(missing, f"phần {args.expense_label} vượt mức, không được trừ")

    if matched_cap.per_person and args.unit_count not in (None, effective_units):
        return None
    if matched_cap.per_month and args.months not in (None, effective_months):
        return None
    total_cap = matched_cap.cap_vnd * effective_units * effective_months
    actual = max(float(args.actual_spending), 0.0)
    excess = max(actual - total_cap, 0.0)
    deductible = min(actual, total_cap)

    authorized = (
        money_representations(matched_cap.cap_vnd)
        | money_representations(total_cap)
        | money_representations(actual)
        | money_representations(deductible)
    )
    if excess > 0:
        authorized |= money_representations(excess)
    else:
        authorized.add("0")

    unit_factors: list[str] = [format_vnd_human(matched_cap.cap_vnd)]
    if matched_cap.per_person:
        authorized.add(str(effective_units))
        unit_factors.append(f"{effective_units} người")
    if matched_cap.per_month:
        authorized.add(str(effective_months))
        unit_factors.append(f"{effective_months} tháng")
    formula_rhs = " × ".join(unit_factors)
    cap_line = (
        f"- Mức trần được trừ ({args.expense_label}) = {formula_rhs} = {format_vnd_human(total_cap)}"
        if len(unit_factors) > 1
        else f"- Mức trần được trừ ({args.expense_label}) = {format_vnd_human(total_cap)}"
    )

    lines = [
        f"- Định mức theo quy định = {format_vnd_human(matched_cap.cap_vnd)}",
        cap_line,
        f"- Số chi thực tế = {format_vnd_human(actual)}",
        f"- Phần chi được trừ = {format_vnd_human(deductible)}",
        f"- Phần {args.expense_label} vượt mức, không được trừ = {format_vnd_human(excess)}",
    ]

    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=money_representations(excess) if excess > 0 else set(),
        expected_tax_label=format_vnd_human(excess),
        expected_result_name=f"phần {args.expense_label} vượt mức, không được trừ",
    )


def register_cap_tools(registry: ToolRegistry) -> None:
    """Register statutory cap calculators on the tool registry."""
    registry.register(
        TaxToolSpec(
            name="calc_welfare_cap",
            description=(
                "Calculate deductible and excess direct employee welfare spending against the statutory "
                "average-monthly-salary cap using the actual payroll period."
            ),
            args_model=WelfareCapArgs,
            is_available=lambda ctx: parse_welfare_cap_months(ctx.law_text) is not None,
            execute=_execute_welfare_cap,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_car_depreciation_cap",
            description=(
                "Calculate passenger-car depreciation cap and annual non-deductible excess depreciation, "
                "using seat count and exceptions verified against the retrieved provision."
            ),
            args_model=CarDepreciationCapArgs,
            is_available=lambda ctx: parse_car_depreciation_cap(ctx.law_text) is not None,
            execute=_execute_car_depreciation_cap,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_statutory_expense_cap",
            description=(
                "Calculate deductible and non-deductible excess for per-person or per-month capped expenses "
                "(e.g., cash uniform allowance, voluntary pension insurance) grounded in retrieved law."
            ),
            args_model=StatutoryExpenseCapArgs,
            is_available=lambda ctx: bool(parse_per_unit_expense_caps(ctx.law_text)),
            execute=_execute_statutory_expense_cap,
        )
    )
