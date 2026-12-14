"""Statutory cap tools (welfare spending, passenger-car depreciation, per-unit expenses)."""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from app.core.cit_math import (
    format_vnd_human,
    money_representations,
    normalize_number_token,
)
from app.core.legal_params import (
    PerUnitExpenseCap,
    parse_car_depreciation_cap,
    parse_per_unit_expense_caps,
    parse_welfare_cap_months,
)
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.formula_math import (
    VERIFIED_HEADER,
    MissingFacts,
    _ask,
)
from app.modules.rag.tools.registry import TaxToolContext, TaxToolSpec, ToolRegistry


class WelfareCapArgs(BaseModel):
    """Arguments for computing deductible and excess employee welfare spending."""

    avg_monthly_salary: float | None = Field(
        default=None,
        description="Average monthly salary in VND when stated directly.",
    )
    annual_payroll: float | None = Field(
        default=None,
        description="Total annual realized payroll in VND when average monthly salary is not directly stated.",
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
    seat_count: int | None = Field(
        default=None,
        description="Number of seats of the car when stated in the question.",
    )
    is_exempt_business: bool = Field(
        default=False,
        description=(
            "True if the car is used in passenger transport, tourism, hotel business, "
            "or is a sample/test-drive/specialized car exempt from the original-cost cap."
        ),
    )


class StatutoryExpenseCapArgs(BaseModel):
    """Arguments for computing per-unit or per-period statutory expense caps (uniforms, voluntary pension, etc.)."""

    expense_label: str = Field(
        default="khoản chi",
        description="Short Vietnamese label of the expense (e.g., 'chi trang phục bằng tiền', 'bảo hiểm hưu trí tự nguyện').",
    )
    actual_spending: float | None = Field(
        default=None,
        description="Actual total spending for this expense in VND.",
    )
    unit_count: int = Field(
        default=1,
        description="Number of employees/units when the statutory cap applies per person.",
    )
    months: int = Field(
        default=1,
        description="Number of months when the statutory cap applies per month.",
    )
    statutory_cap_per_unit: float | None = Field(
        default=None,
        description="Statutory cap per unit/period in VND if stated.",
    )


_STOP_LABEL_TOKENS = frozenset(
    {
        "chi",
        "phi",
        "tien",
        "khoan",
        "muc",
        "bang",
        "cho",
        "cua",
        "moi",
        "nam",
        "thang",
        "nguoi",
        "lao",
        "dong",
        "thuc",
        "te",
    }
)

_EXPENSE_SYNONYM_MAP: dict[str, tuple[str, ...]] = {
    "dong phuc": ("trang phuc", "uniform"),
    "trang phuc": ("uniform",),
    "huu tri": ("voluntary_pension", "bao hiem"),
    "nhan tho": ("voluntary_pension", "bao hiem"),
    "tai tro": ("sponsorship",),
}


def _normalized_label_tokens(label: str) -> set[str]:
    ascii_text = strip_vietnamese_accents((label or "").lower())
    expanded = [ascii_text]
    for phrase, extras in _EXPENSE_SYNONYM_MAP.items():
        if phrase in ascii_text:
            expanded.extend(extras)
    tokens: set[str] = set()
    for part in expanded:
        for tok in re.findall(r"[a-z0-9_]+", part):
            if len(tok) >= 2 and tok not in _STOP_LABEL_TOKENS:
                tokens.add(tok)
    return tokens


def _match_per_unit_cap(
    law_caps: list[PerUnitExpenseCap],
    statutory_cap_per_unit: float | None,
    expense_label: str,
) -> PerUnitExpenseCap | None:
    if not law_caps:
        return None

    if statutory_cap_per_unit is not None:
        candidates = [
            cap for cap in law_caps if abs(cap.cap_vnd - statutory_cap_per_unit) <= 1.0
        ]
        if not candidates:
            return None
    else:
        candidates = list(law_caps)

    if len(candidates) == 1:
        return candidates[0]

    label_tokens = _normalized_label_tokens(expense_label)
    if not label_tokens:
        return None

    scored: list[tuple[int, PerUnitExpenseCap]] = []
    for cap in candidates:
        clause_ascii = strip_vietnamese_accents(cap.raw_clause.lower())
        clause_tokens = set(re.findall(r"[a-z0-9_]+", f"{clause_ascii} {cap.expense_type.lower()}"))
        score = len(label_tokens & clause_tokens)
        if score > 0:
            scored.append((score, cap))

    if not scored:
        return None
    max_score = max(score for score, _ in scored)
    best = [cap for score, cap in scored if score == max_score]
    return best[0] if len(best) == 1 else None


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
        monthly_salary = float(args.annual_payroll) / 12.0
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
        authorized |= money_representations(float(args.annual_payroll)) | {"12"}

    if welfare is None:
        q_low = (ctx.question or "").lower()
        if ("tối đa" in q_low or "mức trần" in q_low) and "vượt" not in q_low:
            lines: list[str] = []
            if used_annual_payroll and args.annual_payroll is not None:
                lines.append(
                    f"- Quỹ tiền lương thực hiện năm = {format_vnd_human(float(args.annual_payroll))}; "
                    f"lương bình quân 1 tháng = {format_vnd_human(float(args.annual_payroll))} / 12 = {format_vnd_human(monthly_salary)}"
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
            f"lương bình quân 1 tháng = {format_vnd_human(float(args.annual_payroll))} / 12 = {format_vnd_human(monthly_salary)}"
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


def _execute_car_depreciation_cap(
    args: CarDepreciationCapArgs, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    cap_info = parse_car_depreciation_cap(ctx.law_text)
    if cap_info is None:
        return None

    is_exempt = bool(args.is_exempt_business) or (
        args.seat_count is not None
        and cap_info.max_seats is not None
        and args.seat_count > cap_info.max_seats
    )

    if is_exempt:
        authorized: set[str] = {"0"} | money_representations(cap_info.cap_vnd)
        if args.seat_count is not None:
            authorized.add(str(args.seat_count))
        if cap_info.max_seats is not None:
            authorized.add(str(cap_info.max_seats))

        lines: list[str] = []
        if (
            args.seat_count is not None
            and cap_info.max_seats is not None
            and args.seat_count > cap_info.max_seats
        ):
            lines.append(
                f"- Xe {args.seat_count} chỗ (trên {cap_info.max_seats} chỗ) thuộc trường hợp KHÔNG bị khống chế nguyên giá {format_vnd_human(cap_info.cap_vnd)}."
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
    if args.seat_count is not None:
        authorized.add(str(args.seat_count))
    if cap_info.max_seats is not None:
        authorized.add(str(cap_info.max_seats))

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
    )
    if matched_cap is None:
        return None

    if args.actual_spending is None:
        if args.unit_count <= 1 and args.months <= 1:
            return None
        return _ask(
            [f"số tiền {args.expense_label} thực tế đã chi"],
            f"phần {args.expense_label} vượt mức, không được trừ",
        )

    effective_units = max(args.unit_count, 1) if matched_cap.per_person else 1
    effective_months = max(args.months, 1) if matched_cap.per_month else 1
    total_cap = matched_cap.cap_vnd * effective_units * effective_months
    actual = max(float(args.actual_spending), 0.0)
    excess = max(actual - total_cap, 0.0)
    deductible = min(actual, total_cap)

    authorized = (
        money_representations(matched_cap.cap_vnd)
        | money_representations(total_cap)
        | money_representations(actual)
        | money_representations(deductible)
        | {str(effective_units), str(effective_months)}
    )
    if excess > 0:
        authorized |= money_representations(excess)
    else:
        authorized.add("0")

    unit_factors: list[str] = [format_vnd_human(matched_cap.cap_vnd)]
    if matched_cap.per_person:
        unit_factors.append(f"{effective_units} người")
    if matched_cap.per_month:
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
                "average-monthly-salary cap (dividing annual payroll by 12 when average monthly salary is not given)."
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
                "accounting for seat count and exempt transport/tourism/hotel/specialized businesses."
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
