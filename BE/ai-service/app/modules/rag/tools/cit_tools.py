"""Corporate income tax (CIT) payable calculator tool."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.core.cit_math import (
    stated_vnd,
    tax_before_reductions,
    taxable_from_revenue,
    format_vnd_human,
    money_representations,
    normalize_number_token,
    resolve_statutory_cit_rate,
)
from app.core.legal_params import parse_rate_schedule, parse_revenue_reduction
from app.modules.rag.calculation.cit_calculator import (
    EXPLICIT_CIT_RATE_RE,
    requests_general_rate,
    CitCalcHint,
    asks_about_reduction,
    conflicting_expense,
)
from app.modules.rag.calculation.formula_math import VERIFIED_HEADER, MissingFacts, _ask
from app.modules.rag.tools.registry import TaxToolContext, TaxToolSpec, ToolRegistry


class CitPayableArgs(BaseModel):
    """Arguments for computing annual corporate income tax (CIT) payable."""

    revenue: float | None = Field(
        default=None,
        description="Annual taxable revenue (doanh thu) in VND.",
    )
    total_expenses: float | None = Field(
        default=None,
        description="Total accounting expenses in VND when non-deductible expenses are subtracted separately.",
    )
    deductible_expenses: float | None = Field(
        default=None,
        description="Total deductible expenses (chi phí được trừ) in VND.",
    )
    non_deductible_expenses: float = Field(
        default=0.0,
        description="Explicitly stated non-deductible expenses (e.g., expenses without valid invoices) in VND.",
    )
    assessable_income: float | None = Field(
        default=None,
        description="Assessable income (thu nhập chịu thuế) in VND if directly stated.",
    )
    taxable_income: float | None = Field(
        default=None,
        description="Taxable income (thu nhập tính thuế) in VND if directly stated.",
    )
    exempt_income: float = Field(
        default=0.0,
        description="Tax-exempt income (thu nhập miễn thuế) in VND.",
    )
    loss_already_deducted: bool | None = Field(
        default=None, description="Whether taxable_income already accounts for the stated loss. Null if unclear."
    )
    loss_carry_forward: float = Field(
        default=0.0,
        description="Prior-year tax loss carried forward (chuyển lỗ) in VND.",
    )
    other_income: float = Field(
        default=0.0,
        description="Other taxable income (thu nhập khác) in VND.",
    )
    explicit_rate_pct: float | None = Field(
        default=None,
        description="Explicit CIT rate percentage stated in the question (e.g., 17 for 17%).",
    )
    asks_reduction: bool = Field(
        default=False,
        description="True if the user explicitly asks to apply a statutory CIT reduction.",
    )
    tax_year: int | None = Field(
        default=None,
        description="Four-digit tax year (kỳ tính thuế) if stated.",
    )
    has_unmodeled_adjustments: bool = Field(
        default=False,
        description=(
            "True when the question contains complex unmodeled adjustments such as EBITDA interest caps, "
            "foreign tax credits, FX differences, or unquantified provisions."
        ),
    )


def _is_cit_tool_available(ctx: TaxToolContext) -> bool:
    schedule = parse_rate_schedule(ctx.law_text)
    if schedule.general_rate is not None or schedule.brackets:
        return True
    return bool(EXPLICIT_CIT_RATE_RE.search(ctx.question or ""))


def _add_money_if_set(authorized: set[str], amount: float | None) -> None:
    if amount is None:
        return
    if amount > 0:
        authorized |= money_representations(amount)
    elif amount == 0:
        authorized.add("0")


def _complete_operands(args: CitPayableArgs, ctx: TaxToolContext) -> bool:
    """Only count operands the chosen formula actually consumes."""
    if args.taxable_income is not None:
        # Revenue also selects the rate or the reduction even with a stated tax base.
        operands = [args.revenue, args.taxable_income, args.loss_carry_forward]
    elif args.assessable_income is not None:
        operands = [args.revenue, args.assessable_income, args.exempt_income, args.loss_carry_forward]
    else:
        operands = [args.revenue, args.other_income, args.exempt_income, args.loss_carry_forward]
        if args.deductible_expenses is not None:
            if args.non_deductible_expenses or args.total_expenses is not None:
                return False
            operands.append(args.deductible_expenses)
        else:
            operands.extend([args.total_expenses, args.non_deductible_expenses])
            if args.non_deductible_expenses > (args.total_expenses or 0):
                return False
    stated = stated_vnd(ctx.question)
    used = [value for value in (*operands, *ctx.independent_amounts) if value]
    return sorted(value for value in stated if value) == sorted(used)


def _execute_cit_payable(args: CitPayableArgs, ctx: TaxToolContext) -> CitCalcHint | MissingFacts:
    if (args.has_unmodeled_adjustments or not _complete_operands(args, ctx)
            or (not args.non_deductible_expenses and conflicting_expense(ctx.question.lower()))):
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Bài toán có nhiều khoản điều chỉnh chi tiết; "
                "chỉ nêu công thức pháp lý và mức thuế suất áp dụng theo căn cứ, KHÔNG tự tính nhẩm ra số tiền cuối cùng."
            ),
            formula_only=True,
        )

    if args.total_expenses is not None and args.deductible_expenses is None:
        effective_deductible: float | None = max(
            float(args.total_expenses) - max(float(args.non_deductible_expenses), 0.0),
            0.0,
        )
    elif args.deductible_expenses is not None:
        effective_deductible = max(float(args.deductible_expenses), 0.0)
    else:
        effective_deductible = None

    exempt_inc = max(float(args.exempt_income), 0.0)
    loss_carry = max(float(args.loss_carry_forward), 0.0)
    other_inc = float(args.other_income)
    q_norm = " ".join((ctx.question or "").lower().split())

    net_taxable: float | None = None
    if args.taxable_income is not None:
        taxable_val = max(float(args.taxable_income), 0.0)
        if loss_carry and args.loss_already_deducted is None:
            return _ask(["thu nhập tính thuế đã trừ khoản lỗ kết chuyển hay chưa"], "thuế TNDN")
        net_taxable = taxable_val if args.loss_already_deducted else max(taxable_val - loss_carry, 0.0)
    elif args.assessable_income is not None:
        net_taxable = max(float(args.assessable_income) - exempt_inc - loss_carry, 0.0)
    elif args.revenue is not None and effective_deductible is not None:
        net_taxable = taxable_from_revenue(
            float(args.revenue), effective_deductible, other_inc, exempt_inc, loss_carry,
        )

    if net_taxable is None:
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Chỉ nêu công thức xác định thuế TNDN và mức thuế suất theo căn cứ; "
                "KHÔNG tự tính nhẩm ra con số không có trong câu hỏi."
            ),
            formula_only=True,
        )

    asks_general_rate = requests_general_rate(q_norm)
    rate = resolve_statutory_cit_rate(
        revenue_vnd=args.revenue,
        revenue_tier=None if asks_general_rate else ctx.revenue_tier,
        law_text=ctx.law_text,
        explicit_rate=args.explicit_rate_pct,
        allow_standard_without_revenue_when_sme_present=False,
    )
    if rate is None:
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Chưa đủ dữ kiện doanh thu để chốt duy nhất một mức thuế suất; "
                "hãy nêu công thức tính thuế và các mức thuế suất tương ứng trong căn cứ, KHÔNG tự chọn bừa để tính nhẩm."
            ),
            formula_only=True,
        )

    base_tax = float(tax_before_reductions(net_taxable, rate))
    rule = parse_revenue_reduction(ctx.law_text)
    asks_reduction_flag = rule is not None and (
        bool(args.asks_reduction)
        or asks_about_reduction(q_norm, rule, ctx.retrieved_chunks)
    )
    # Revenue-reduction eligibility must rely solely on explicit question revenue, never tier probes.
    explicit_revenue = float(args.revenue) if args.revenue is not None else None
    reduction_denied = (
        asks_reduction_flag
        and explicit_revenue is not None
        and not rule.applies(explicit_revenue, args.tax_year)
    )
    reduction_unknown = asks_reduction_flag and explicit_revenue is None
    apply_reduction = (
        asks_reduction_flag and not reduction_denied and not reduction_unknown
    )
    mention_reduction = reduction_unknown or (
        rule is not None
        and not apply_reduction
        and not reduction_denied
        and explicit_revenue is not None
        and rule.applies(explicit_revenue, args.tax_year)
    )
    keep_share = 1.0 - rule.rate_pct / 100.0 if rule is not None else 1.0
    final_tax = base_tax * keep_share if apply_reduction else base_tax
    reduced_tax = base_tax * keep_share

    authorized: set[str] = {normalize_number_token(str(rate))}
    for amount in (
        explicit_revenue,
        args.assessable_income,
        other_inc if other_inc > 0 else None,
        exempt_inc if exempt_inc > 0 else None,
        loss_carry if loss_carry > 0 else None,
        args.total_expenses,
        args.non_deductible_expenses if args.non_deductible_expenses > 0 else None,
        effective_deductible,
        net_taxable,
        base_tax,
        final_tax,
    ):
        _add_money_if_set(authorized, amount)
    if args.tax_year is not None:
        authorized.add(str(args.tax_year))

    pct = ""
    limit_label = ""
    if rule is not None:
        pct = f"{rule.rate_pct:g}"
        limit_label = format_vnd_human(rule.revenue_limit)
        if reduction_denied:
            authorized |= {pct} | money_representations(rule.revenue_limit)
        if apply_reduction or mention_reduction:
            authorized |= (
                money_representations(base_tax - reduced_tax)
                | money_representations(reduced_tax)
                | {pct, f"{100 - rule.rate_pct:g}"}
                | money_representations(rule.revenue_limit)
            )
        authorized |= {str(y) for y in rule.tax_years}

    rate_str = (
        str(int(rate)) if float(rate).is_integer() else str(rate).replace(".", ",")
    )
    final_label = format_vnd_human(final_tax)

    steps: list[str] = []
    if explicit_revenue is not None:
        steps.append(f"- Doanh thu tính thuế = {format_vnd_human(explicit_revenue)}")
    if args.total_expenses is not None:
        steps.append(f"- Tổng chi phí = {format_vnd_human(float(args.total_expenses))}")
    if args.non_deductible_expenses > 0:
        steps.append(
            f"- Chi phí không được trừ = {format_vnd_human(float(args.non_deductible_expenses))}"
        )
    if effective_deductible is not None:
        steps.append(f"- Chi phí được trừ = {format_vnd_human(effective_deductible)}")
    if other_inc > 0:
        steps.append(f"- Thu nhập khác = {format_vnd_human(other_inc)}")
    if args.assessable_income is not None and explicit_revenue is None:
        steps.append(
            f"- Thu nhập chịu thuế = {format_vnd_human(float(args.assessable_income))}"
        )
    if exempt_inc > 0:
        steps.append(f"- Thu nhập miễn thuế = {format_vnd_human(exempt_inc)}")
    if loss_carry > 0:
        steps.append(f"- Lỗ kết chuyển = {format_vnd_human(loss_carry)}")
    steps.extend(
        [
            f"- Thu nhập tính thuế = {format_vnd_human(net_taxable)}",
            f"- Thuế suất áp dụng = {rate_str}%",
        ]
    )

    if apply_reduction:
        steps.append(f"- Thuế TNDN trước giảm = {format_vnd_human(base_tax)}")
        steps.append(f"- Số thuế TNDN phải nộp sau khi giảm {pct}% = {final_label}")
    elif mention_reduction:
        steps.append(f"- Thuế TNDN trước giảm = {format_vnd_human(base_tax)}")
        steps.append(
            f"- Nếu doanh thu năm không quá {limit_label} và đáp ứng điều kiện giảm {pct}% theo đoạn căn cứ thì số thuế sau giảm = {format_vnd_human(reduced_tax)} "
            f"(trường hợp có điều kiện — BẮT BUỘC nêu đủ cả 3 ý trong kết luận: số thuế trước giảm, số thuế sau giảm {pct}%, và điều kiện doanh thu năm không quá {limit_label})"
        )
    elif reduction_denied and explicit_revenue is not None and rule is not None:
        exceeds_revenue = explicit_revenue > rule.revenue_limit
        outside_years = (
            args.tax_year is not None
            and bool(rule.tax_years)
            and args.tax_year not in rule.tax_years
        )
        years_label = ", ".join(str(y) for y in sorted(rule.tax_years))
        if exceeds_revenue and outside_years:
            steps.append(
                f"- Doanh thu năm {format_vnd_human(explicit_revenue)} vượt {limit_label} "
                f"và kỳ tính thuế năm {args.tax_year} không thuộc phạm vi áp dụng (năm {years_label}): "
                f"KHÔNG được giảm {pct}%; số thuế TNDN phải nộp = {final_label}"
            )
        elif exceeds_revenue:
            steps.append(
                f"- Doanh thu năm {format_vnd_human(explicit_revenue)} vượt {limit_label}: KHÔNG được giảm {pct}%; "
                f"số thuế TNDN phải nộp = {final_label}"
            )
        else:
            steps.append(
                f"- Kỳ tính thuế năm {args.tax_year} không thuộc thời gian áp dụng giảm thuế (năm {years_label}): "
                f"KHÔNG được giảm {pct}%; số thuế TNDN phải nộp = {final_label}"
            )
    else:
        steps.append(f"- Số thuế TNDN phải nộp = {final_label}")

    expected_numbers = money_representations(final_tax) | (
        money_representations(reduced_tax) if mention_reduction else set()
    )
    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(steps),
        authorized_numbers=authorized,
        expected_tax_numbers=expected_numbers,
        expected_tax_label=final_label,
        expected_result_name="số thuế TNDN phải nộp",
    )


def register_cit_tools(registry: ToolRegistry) -> None:
    """Register the corporate income tax payable calculator tool."""
    registry.register(
        TaxToolSpec(
            name="calc_cit_payable",
            description=(
                "Calculate corporate income tax (CIT) payable from revenue, expenses "
                "(including non-deductible expenses), assessable/taxable income, exempt income, "
                "loss carry-forward, statutory rate brackets, and eligible revenue reductions."
            ),
            args_model=CitPayableArgs,
            is_available=_is_cit_tool_available,
            execute=_execute_cit_payable,
        )
    )
