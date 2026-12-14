"""Formula tool wrappers reusing fact_extractor models and deterministic evaluators."""

from __future__ import annotations

from app.core.legal_params import (
    parse_filing_periods,
    parse_late_payment_daily_rate,
    parse_loss_carry_years,
    parse_revenue_reduction,
)
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.fact_extractor import (
    CharterInterestFacts,
    FilingDeadlineFacts,
    LatePaymentFacts,
    LossCarryFacts,
    RevenueReductionFacts,
)
from app.modules.rag.calculation.formula_evaluators import (
    _eval_filing_deadline,
    _eval_loss_carry,
)
from app.modules.rag.calculation.formula_financial_evaluators import (
    _eval_charter_interest,
    _eval_late_payment,
    _eval_revenue_reduction,
)
from app.modules.rag.calculation.formula_math import MissingFacts
from app.modules.rag.tools.registry import TaxToolContext, TaxToolSpec, ToolRegistry


def _has_filing_periods(ctx: TaxToolContext) -> bool:
    periods = parse_filing_periods(ctx.law_text)
    return bool(periods.months_after_year_end or periods.days_after_decision)


def _has_charter_interest_law(ctx: TaxToolContext) -> bool:
    law = ctx.law_text.lower()
    return "vốn điều lệ" in law and "lãi" in law


def _execute_filing_deadline(
    args: FilingDeadlineFacts, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    periods = parse_filing_periods(ctx.law_text)
    return _eval_filing_deadline(args, periods)


def _execute_loss_carry(
    args: LossCarryFacts, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    max_years = parse_loss_carry_years(ctx.law_text)
    if max_years is None:
        return None
    return _eval_loss_carry(args, max_years)


def _execute_late_payment(
    args: LatePaymentFacts, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    daily_rate = parse_late_payment_daily_rate(ctx.law_text)
    if daily_rate is None:
        return None
    return _eval_late_payment(args, daily_rate, ctx.law_text)


def _execute_charter_interest(
    args: CharterInterestFacts, _ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    return _eval_charter_interest(args)


def _execute_revenue_reduction(
    args: RevenueReductionFacts, ctx: TaxToolContext
) -> CitCalcHint | MissingFacts | None:
    rule = parse_revenue_reduction(ctx.law_text)
    if rule is None:
        return None
    return _eval_revenue_reduction(args, rule)


def register_formula_tools(registry: ToolRegistry) -> None:
    """Register the five statutory formula tools on the registry."""
    registry.register(
        TaxToolSpec(
            name="calc_filing_deadline",
            description=(
                "Calculate the annual CIT finalization filing deadline from fiscal year end "
                "or dissolution/reorganization decision date (not for quarterly provisional payments)."
            ),
            args_model=FilingDeadlineFacts,
            is_available=_has_filing_periods,
            execute=_execute_filing_deadline,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_loss_carry_forward",
            description=(
                "Calculate the maximum loss carry-forward year window and deductible loss amounts "
                "across subsequent profitable years."
            ),
            args_model=LossCarryFacts,
            is_available=lambda ctx: parse_loss_carry_years(ctx.law_text) is not None,
            execute=_execute_loss_carry,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_late_payment_interest",
            description=(
                "Calculate late tax payment interest from tax amount, late days, or due date and payment date."
            ),
            args_model=LatePaymentFacts,
            is_available=lambda ctx: parse_late_payment_daily_rate(ctx.law_text) is not None,
            execute=_execute_late_payment,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_charter_shortfall_interest",
            description=(
                "Calculate non-deductible loan interest corresponding to unpaid charter capital shortfall."
            ),
            args_model=CharterInterestFacts,
            is_available=_has_charter_interest_law,
            execute=_execute_charter_interest,
        )
    )
    registry.register(
        TaxToolSpec(
            name="calc_revenue_tax_reduction",
            description=(
                "Check CIT revenue-based reduction eligibility and compute tax reduction and final tax payable."
            ),
            args_model=RevenueReductionFacts,
            is_available=lambda ctx: parse_revenue_reduction(ctx.law_text) is not None,
            execute=_execute_revenue_reduction,
        )
    )
