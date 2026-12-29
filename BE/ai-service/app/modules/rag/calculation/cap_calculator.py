"""Deterministic cap-excess calculators (welfare spending, passenger-car depreciation)."""

import re

from app.core.cit_math import UNIT_SCALE_VND, parse_numeric_scalar
from app.modules.rag.calculation.cit_calculator import CitCalcHint

_WELFARE_SALARY_RE = re.compile(
    r"lương\s+bình\s+quân(?:\s+(?:một|1|01))?\s+tháng[^0-9;\n]{0,15}?(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng)",
    re.IGNORECASE,
)
_WELFARE_SPEND_RE = re.compile(
    r"(?:chi\s+)?phúc\s+lợi[^0-9;\n]{0,30}?(\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng)",
    re.IGNORECASE,
)
_CAR_COST_RE = re.compile(
    r"nguyên\s+giá[^0-9;\n]{0,10}?(\d+(?:[.,]\d+)?)\s*(tỷ|triệu)", re.IGNORECASE
)
_CAR_YEARS_RE = re.compile(r"khấu\s+hao[^0-9;\n]{0,20}?(\d+)\s*năm", re.IGNORECASE)


def _money(raw: str, unit: str) -> float | None:
    val = parse_numeric_scalar(
        raw.replace(",", ".") if re.fullmatch(r"\d+,\d+", raw) else raw
    )
    return val * UNIT_SCALE_VND[unit.lower()] if val is not None else None


def compute_cap_excess_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    """Extract unambiguous operands offline and reuse the registered tools' legal rules."""
    # The tool dispatcher imports this fallback during initialization.
    from app.modules.rag.tools.cap_tools import (
        CarDepreciationCapArgs, WelfareCapArgs, _execute_car_depreciation_cap, _execute_welfare_cap,
    )
    from app.modules.rag.tools.registry import TaxToolContext

    text = " ".join((question or "").lower().split())
    ctx = TaxToolContext.from_chunks(question, retrieved_chunks)
    salaries = _WELFARE_SALARY_RE.findall(text)
    spending = _WELFARE_SPEND_RE.findall(text)
    costs = _CAR_COST_RE.findall(text)
    years = _CAR_YEARS_RE.findall(text)
    seats = re.findall(r"\b(\d+)\s*chỗ\b", text)
    if len(salaries) == len(spending) == 1 and not costs:
        result = _execute_welfare_cap(WelfareCapArgs(
            avg_monthly_salary=_money(*salaries[0]), welfare_spending=_money(*spending[0]),
        ), ctx)
    elif len(costs) == len(years) == len(seats) == 1 and not spending and "ô tô" in text:
        result = _execute_car_depreciation_cap(CarDepreciationCapArgs(
            original_cost=_money(*costs[0]), seat_count=int(seats[0]), depreciation_years=int(years[0]),
        ), ctx)
    else:
        return None
    return result if isinstance(result, CitCalcHint) else None
