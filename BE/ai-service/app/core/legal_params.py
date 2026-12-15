"""Statutory parameters read from the retrieved law text instead of being written in code.

Every figure the calculators use (rate brackets, revenue limits, reduction rates, filing periods, loss carry
years, late-payment rates) comes from the approved legal chunks in the knowledge store. When the law in the
store changes, the calculators follow it; when a parameter is not in the retrieved text, the parser returns
None and the calculator does not compute anything, so the model answers from the quoted law instead.
"""

from dataclasses import dataclass
import re

from app.core.cit_math import UNIT_SCALE_VND, parse_numeric_scalar

_NUM = r"(\d+(?:[.,]\d+)?)"
_MONEY_UNIT = r"(tỷ|triệu)"


def _number(raw: str) -> float | None:
    return parse_numeric_scalar(raw.replace(",", ".") if re.fullmatch(r"\d+,\d+", raw) else raw)


def _money(raw: str, unit: str) -> float | None:
    value = _number(raw)
    return value * UNIT_SCALE_VND[unit.lower()] if value is not None else None


# ---------------------------------------------------------------------------
# CIT rate by annual revenue
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class RateBracket:
    """A CIT rate for revenue in (above, up_to]; `above` None means from zero."""

    rate: float
    above: float | None
    up_to: float

    def covers(self, revenue: float) -> bool:
        return (self.above is None or revenue > self.above) and revenue <= self.up_to


@dataclass(frozen=True)
class RateSchedule:
    general_rate: float | None
    brackets: tuple[RateBracket, ...]

    @property
    def rates(self) -> set[float]:
        found = {b.rate for b in self.brackets}
        return found | ({self.general_rate} if self.general_rate is not None else set())


# The general rate: "Thuế suất thuế thu nhập doanh nghiệp là 20%, trừ trường hợp ..." or "thuế suất phổ thông là 20%".
_GENERAL_RATE_RE = re.compile(
    rf"thuế\s+suất\s+(?:thuế\s+(?:thu\s+nhập\s+doanh\s+nghiệp|TNDN)|phổ\s+thông)\s+(?:là\s+)?{_NUM}\s*%",
    re.IGNORECASE,
)
# Clauses are split on sentence ends and semicolons, but not on decimal points ("2.5 tỷ").
_CLAUSE_SPLIT_RE = re.compile(r"(?<!\d)[.;](?!\d)|\n")
_PERCENT_IN_CLAUSE_RE = re.compile(rf"{_NUM}\s*%")
_ABOVE_RE = re.compile(rf"từ\s+trên\s+{_NUM}\s*{_MONEY_UNIT}")
_UP_TO_RE = re.compile(rf"(?:không\s+quá|đến(?:\s+không\s+quá)?)\s+{_NUM}\s*{_MONEY_UNIT}")


def _bracket_from_clause(clause: str) -> RateBracket | None:
    """A revenue bracket stated in one clause, in any word order.

    "Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng" and
    "doanh nghiệp doanh thu từ trên 03 tỷ đến 50 tỷ áp dụng 17%" both work. A clause that reduces tax
    ("giảm 30% ...") is a reduction, not a rate, and is skipped.
    """
    low = clause.lower()
    if "doanh thu" not in low or "giảm" in low or not ("thuế suất" in low or "áp dụng" in low):
        return None
    percents = _PERCENT_IN_CLAUSE_RE.findall(low)
    up_to_matches = list(_UP_TO_RE.finditer(low))
    if len(percents) != 1 or not up_to_matches:
        return None
    above_m = _ABOVE_RE.search(low)
    rate = _number(percents[0])
    up_to = _money(up_to_matches[-1].group(1), up_to_matches[-1].group(2))
    above = _money(above_m.group(1), above_m.group(2)) if above_m else None
    if rate is None or up_to is None or not 0 < rate < 100 or (above is not None and above >= up_to):
        return None
    return RateBracket(rate, above, up_to)


def parse_rate_schedule(law_text: str) -> RateSchedule:
    """Rate brackets and the general rate stated in the retrieved law (empty when none is quoted)."""
    text = law_text or ""
    general_m = _GENERAL_RATE_RE.search(text)
    general = _number(general_m.group(1)) if general_m else None
    brackets: dict[float, RateBracket] = {}
    for clause in _CLAUSE_SPLIT_RE.split(text):
        bracket = _bracket_from_clause(clause)
        if bracket is not None and bracket.rate != general:
            brackets.setdefault(bracket.rate, bracket)
    ordered = tuple(sorted(brackets.values(), key=lambda b: b.up_to))
    return RateSchedule(general, ordered)


def rate_for_revenue(schedule: RateSchedule, revenue: float) -> float | None:
    """The bracket rate covering the revenue; the general rate above every bracket or when none is quoted."""
    for bracket in schedule.brackets:
        if bracket.covers(revenue):
            return bracket.rate
    if schedule.general_rate is not None and (
        not schedule.brackets or revenue > max(b.up_to for b in schedule.brackets)
    ):
        return schedule.general_rate
    return None


# ---------------------------------------------------------------------------
# CIT reduction by annual revenue (for example a resolution reducing CIT for small companies)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class RevenueReduction:
    """A reduction of the CIT payable for the listed tax years when annual revenue is at most the limit."""

    rate_pct: float
    revenue_limit: float
    tax_years: frozenset[int]

    def applies(self, revenue: float, tax_year: int | None = None) -> bool:
        return revenue <= self.revenue_limit and (tax_year is None or tax_year in self.tax_years)

    def reduce(self, tax_before: float, revenue: float, tax_year: int | None = None) -> "ReductionResult":
        eligible = self.applies(revenue, tax_year)
        reduction = round(tax_before * self.rate_pct / 100) if eligible else 0.0
        return ReductionResult(eligible, tax_before, reduction, tax_before - reduction)


@dataclass(frozen=True)
class ReductionResult:
    eligible: bool
    tax_before: float
    reduction: float
    tax_after: float


# "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp của kỳ tính thuế năm 2026 và năm 2027 đối với ...
#  có mức doanh thu hằng năm của năm 2026, năm 2027 không quá 10 tỷ đồng"
_REDUCTION_RE = re.compile(
    rf"giảm\s+{_NUM}\s*%\s+số\s+thuế\s+(?:thu\s+nhập\s+doanh\s+nghiệp|TNDN)\s+phải\s+nộp\s+của\s+kỳ\s+tính\s+thuế\s+"
    rf"(năm\s+\d{{4}}(?:\s*(?:,|và)\s*(?:năm\s+)?\d{{4}})*)"
    rf"[^.;]{{0,300}}?doanh\s+thu[^.;]{{0,120}}?không\s+quá\s+{_NUM}\s*{_MONEY_UNIT}\s+đồng",
    re.IGNORECASE,
)
# Any "giảm N%" in a question or chunk, without assuming N.
REDUCTION_PERCENT_RE = re.compile(rf"\bgiảm\s+{_NUM}\s*%", re.IGNORECASE)


def parse_revenue_reduction(law_text: str) -> RevenueReduction | None:
    m = _REDUCTION_RE.search(law_text or "")
    if m is None:
        return None
    rate = _number(m.group(1))
    limit = _money(m.group(3), m.group(4))
    years = frozenset(int(y) for y in re.findall(r"\d{4}", m.group(2)))
    if rate is None or limit is None or not 0 < rate < 100 or not years:
        return None
    return RevenueReduction(rate, limit, years)


# ---------------------------------------------------------------------------
# Filing periods, loss carry-forward, late-payment interest
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FilingPeriods:
    """Annual finalization deadline: last day of the Nth month after year end; Nth day after a decision."""

    months_after_year_end: int | None
    days_after_decision: int | None


# "Chậm nhất là ngày cuối cùng của tháng thứ 03 kể từ ngày kết thúc kỳ quyết toán thuế"
_MONTHS_AFTER_YEAR_END_RE = re.compile(
    r"ngày\s+cuối\s+cùng\s+của\s+tháng\s+thứ\s+(\d{1,2})\s+kể\s+từ\s+ngày\s+kết\s+thúc", re.IGNORECASE
)
# "Chậm nhất là ngày thứ 45 kể từ ngày người nộp thuế có quyết định về việc chấm dứt hoạt động, giải thể ..."
_DAYS_AFTER_DECISION_RE = re.compile(
    r"ngày\s+thứ\s+(\d{1,3})\s+kể\s+từ\s+ngày\s+(?:người\s+nộp\s+thuế\s+)?có\s+quyết\s+định", re.IGNORECASE
)


def parse_filing_periods(law_text: str) -> FilingPeriods:
    text = law_text or ""
    months_m = _MONTHS_AFTER_YEAR_END_RE.search(text)
    days_m = _DAYS_AFTER_DECISION_RE.search(text)
    months = int(months_m.group(1)) if months_m else None
    days = int(days_m.group(1)) if days_m else None
    return FilingPeriods(months if months and months <= 12 else None, days or None)


# "Thời gian chuyển lỗ tính liên tục không quá 05 năm, kể từ năm tiếp theo năm phát sinh lỗ."
_LOSS_CARRY_YEARS_RE = re.compile(r"\blỗ\b[^.;]{0,120}?không\s+quá\s+(\d{1,2})\s+năm", re.IGNORECASE)


def parse_loss_carry_years(law_text: str) -> int | None:
    m = _LOSS_CARRY_YEARS_RE.search(law_text or "")
    years = int(m.group(1)) if m else 0
    return years or None


# "mức 0,03%/ngày tính trên số tiền chậm nộp"
_DAILY_RATE_RE = re.compile(r"(\d+,\d+|\d+\.\d+)\s*%\s*/\s*(?:01\s+|1\s+|một\s+)?ngày", re.IGNORECASE)


def parse_late_payment_daily_rate(law_text: str) -> float | None:
    """The daily late-payment rate as a fraction (0,03%/ngày -> 0.0003)."""
    m = _DAILY_RATE_RE.search(law_text or "")
    pct = _number(m.group(1)) if m else None
    return pct / 100 if pct is not None and 0 < pct < 1 else None


# ---------------------------------------------------------------------------
# Expense and depreciation caps (welfare, passenger car, per-unit expenses)
# ---------------------------------------------------------------------------

_VI_WORD_NUMBERS: dict[str, float] = {
    "một": 1.0,
    "hai": 2.0,
    "ba": 3.0,
    "bốn": 4.0,
    "năm": 5.0,
    "sáu": 6.0,
    "bảy": 7.0,
    "tám": 8.0,
    "chín": 9.0,
    "mười": 10.0,
}

_WELFARE_CAP_MONTHS_RE = re.compile(
    r"(?:không\s+(?:vượt\s+)?quá|vượt\s+(?:quá|trên)|tối\s+đa)\s+"
    r"(\d+(?:[.,]\d+)?|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười)\s+tháng\s+lương",
    re.IGNORECASE,
)


def parse_welfare_cap_months(law_text: str) -> float | None:
    """Return the statutory welfare cap in months of average salary, or None when absent."""
    text = law_text or ""
    if "phúc lợi" not in text.lower():
        return None
    for clause in _CLAUSE_SPLIT_RE.split(text):
        if "phúc lợi" not in clause.lower():
            continue
        match = _WELFARE_CAP_MONTHS_RE.search(clause)
        if match is not None:
            raw = match.group(1).lower()
            value = _VI_WORD_NUMBERS[raw] if raw in _VI_WORD_NUMBERS else _number(raw)
            if value is not None and value > 0:
                return float(value)
    match = _WELFARE_CAP_MONTHS_RE.search(text)
    if match is None:
        return None
    raw = match.group(1).lower()
    value = _VI_WORD_NUMBERS[raw] if raw in _VI_WORD_NUMBERS else _number(raw)
    return float(value) if value is not None and value > 0 else None


@dataclass(frozen=True)
class CarDepreciationCap:
    """Statutory original-cost cap for passenger-car depreciation."""

    cap_vnd: float
    max_seats: int | None = None


_GROUPED_OR_DEC_NUM = r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)"
_CAR_CAP_RE = re.compile(
    rf"nguyên\s+giá\s+vượt\s+(?:trên\s+|quá\s+)?{_GROUPED_OR_DEC_NUM}\s*(tỷ|triệu)",
    re.IGNORECASE,
)
_CAR_MAX_SEATS_RE = re.compile(r"từ\s+(\d+)\s+chỗ(?:\s+ngồi)?\s+trở\s+xuống", re.IGNORECASE)


def parse_car_depreciation_cap(law_text: str) -> CarDepreciationCap | None:
    """Parse passenger-car depreciation cap and optional seat threshold from retrieved law."""
    text = law_text or ""
    if "ô tô" not in text.lower():
        return None
    target_clause = ""
    cap_match = None
    for clause in _CLAUSE_SPLIT_RE.split(text):
        if "ô tô" not in clause.lower():
            continue
        m = _CAR_CAP_RE.search(clause)
        if m is not None:
            target_clause = clause
            cap_match = m
            break
    if cap_match is None:
        cap_match = _CAR_CAP_RE.search(text)
        target_clause = text
    if cap_match is None:
        return None
    cap_vnd = _money(cap_match.group(1), cap_match.group(2))
    if cap_vnd is None or cap_vnd <= 0:
        return None
    seats_match = _CAR_MAX_SEATS_RE.search(target_clause) or _CAR_MAX_SEATS_RE.search(text)
    max_seats = int(seats_match.group(1)) if seats_match is not None else None
    return CarDepreciationCap(cap_vnd=cap_vnd, max_seats=max_seats)


def parse_car_depreciation_cap_vnd(law_text: str) -> float | None:
    """Return the passenger-car original-cost cap in VND, or None when absent."""
    parsed = parse_car_depreciation_cap(law_text)
    return parsed.cap_vnd if parsed is not None else None


@dataclass(frozen=True)
class PerUnitExpenseCap:
    """Statutory per-unit/per-period expense cap parsed from retrieved law."""

    expense_type: str
    cap_vnd: float
    per_month: bool
    per_person: bool
    raw_clause: str


_CAP_MARKERS = (
    "vượt",
    "tối đa",
    "không quá",
    "không vượt quá",
    "không được trừ",
    "không tính vào",
)
_CAP_MARKER_RE = re.compile(
    r"(?:vượt(?:\s+(?:trên|quá|mức))?|tối\s+đa|không\s+(?:vượt\s+)?quá|không\s+được\s+trừ|không\s+tính\s+vào)",
    re.IGNORECASE,
)
_PER_UNIT_QUALIFIERS = (
    "/người",
    "/tháng",
    "/năm",
    "mỗi người",
    "1 người",
    "01 người",
    "một người",
    "người lao động",
    "nhân viên",
)
_PER_PERSON_RE = re.compile(
    r"(?:/người|mỗi\s+người|\b(?:0?1|một)\s+người\b|người\s+lao\s+động|nhân\s+viên)",
    re.IGNORECASE,
)
_COMMA_SUBCLAUSE_RE = re.compile(
    r",\s+(?=(?:chi|khoản|phần|tối\s+đa|không\s+(?:vượt\s+)?quá|vượt|mức)\b)",
    re.IGNORECASE,
)
_PER_UNIT_MONEY_RE = re.compile(
    rf"{_GROUPED_OR_DEC_NUM}\s*(tỷ|triệu|nghìn|ngàn|đồng)",
    re.IGNORECASE,
)


def _classify_per_unit_expense(low_clause: str) -> str:
    if "trang phục" in low_clause:
        return "uniform"
    if any(k in low_clause for k in ("hưu trí", "bảo hiểm nhân thọ", "bảo hiểm hưu trí")):
        return "voluntary_pension"
    if "tài trợ" in low_clause:
        return "sponsorship"
    return "general"


def _iter_per_unit_clauses(text: str) -> list[str]:
    clauses: list[str] = []
    for raw_clause in _CLAUSE_SPLIT_RE.split(text):
        clause = " ".join(raw_clause.split())
        if not clause:
            continue
        subclauses = [part.strip() for part in _COMMA_SUBCLAUSE_RE.split(clause) if part.strip()]
        if len(subclauses) > 1 and sum(1 for sub in subclauses if _PER_UNIT_MONEY_RE.search(sub)) >= 2:
            clauses.extend(subclauses)
        else:
            clauses.append(clause)
    return clauses


def parse_per_unit_expense_caps(law_text: str) -> list[PerUnitExpenseCap]:
    """Extract per-unit or per-period statutory expense caps from retrieved law clauses."""
    text = law_text or ""
    if not text.strip():
        return []
    results: list[PerUnitExpenseCap] = []
    seen: set[tuple[float, bool, bool, str]] = set()
    for clause in _iter_per_unit_clauses(text):
        low = clause.lower()
        if "ô tô" in low and "nguyên giá" in low:
            continue
        if "tháng lương" in low:
            continue
        if not any(marker in low for marker in _CAP_MARKERS):
            continue
        if not any(qualifier in low for qualifier in _PER_UNIT_QUALIFIERS):
            continue

        money_match = None
        marker_match = _CAP_MARKER_RE.search(clause)
        if marker_match is not None:
            money_match = _PER_UNIT_MONEY_RE.search(clause, pos=marker_match.end())
        if money_match is None:
            money_match = _PER_UNIT_MONEY_RE.search(clause)
        if money_match is None:
            continue

        value = _number(money_match.group(1))
        unit = money_match.group(2).lower()
        cap_vnd = value * UNIT_SCALE_VND[unit] if value is not None else None
        if cap_vnd is None or cap_vnd <= 0:
            continue

        per_month = (
            "/tháng" in low
            or "mỗi tháng" in low
            or "hàng tháng" in low
            or "hằng tháng" in low
        )
        per_person = _PER_PERSON_RE.search(low) is not None
        expense_type = _classify_per_unit_expense(low)
        key = (cap_vnd, per_month, per_person, expense_type)
        if key in seen:
            continue
        seen.add(key)
        results.append(
            PerUnitExpenseCap(
                expense_type=expense_type,
                cap_vnd=cap_vnd,
                per_month=per_month,
                per_person=per_person,
                raw_clause=clause,
            )
        )
    return results
