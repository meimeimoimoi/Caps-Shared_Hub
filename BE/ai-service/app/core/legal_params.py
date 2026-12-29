"""Statutory parameters read from the retrieved law text instead of being written in code.

Every figure the calculators use (rate brackets, revenue limits, reduction rates, filing periods, loss carry
years, late-payment rates) comes from the approved legal chunks in the knowledge store. When the law in the
store changes, the calculators follow it; when a parameter is not in the retrieved text, the parser returns
None and the calculator does not compute anything, so the model answers from the quoted law instead.
"""

from dataclasses import dataclass
import re

from app.core.business_metadata import metadata
from app.core.cit_math import UNIT_SCALE_VND, parse_numeric_scalar
from app.core.text_utils import strip_vietnamese_accents
from app.schemas.chat_dto import revenue_band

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
_ABOVE_RE = re.compile(rf"\btrên\s+{_NUM}\s*{_MONEY_UNIT}")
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
    if len(percents) != 1 or len(up_to_matches) != 1:
        return None
    above_m = _ABOVE_RE.search(low)
    # A partial range with an unrecognized lower bound must not become a zero-based bracket.
    if above_m is None and up_to_matches[0].group(0).startswith("đến"):
        return None
    rate = float(percents[0].replace(",", "."))
    up_to = _money(up_to_matches[-1].group(1), up_to_matches[-1].group(2))
    above = _money(above_m.group(1), above_m.group(2)) if above_m else None
    if rate is None or up_to is None or not 0 < rate < 100 or (above is not None and above >= up_to):
        return None
    return RateBracket(rate, above, up_to)


def parse_rate_schedule(law_text: str) -> RateSchedule:
    """Rate brackets and the general rate stated in the retrieved law (empty when none is quoted)."""
    text = law_text or ""
    general_rates = set()
    brackets: set[RateBracket] = set()
    for clause in _CLAUSE_SPLIT_RE.split(text):
        bracket = _bracket_from_clause(clause)
        if bracket is not None:
            brackets.add(bracket)
        elif "doanh thu" not in clause.lower():
            general_rates.update(float(raw.replace(",", ".")) for raw in _GENERAL_RATE_RE.findall(clause))
    general = general_rates.pop() if len(general_rates) == 1 else None
    if general is not None and not 0 < general <= 100:
        general = None
    ordered = tuple(sorted(brackets, key=lambda b: (b.up_to, b.rate, b.above or 0)))
    return RateSchedule(general, ordered)


def rate_for_revenue(schedule: RateSchedule, revenue: float) -> float | None:
    """The bracket rate covering the revenue; the general rate above every bracket or when none is quoted."""
    matches = {b.rate for b in schedule.brackets if b.covers(revenue)}
    if matches:
        return matches.pop() if len(matches) == 1 else None
    if schedule.general_rate is not None and (
        not schedule.brackets or revenue > max(b.up_to for b in schedule.brackets)
    ):
        return schedule.general_rate
    return None


def rate_for_tier(schedule: RateSchedule, tier: str) -> float | None:
    """Verify the whole band, including gaps, overlaps and both sides of every change."""
    band = revenue_band(tier)
    if band is None or not schedule.brackets:
        return None
    # Rates are piecewise constant. Every change occurs immediately after an exclusive
    # lower bound or inclusive upper bound. Never turn a profile into an actual revenue.
    boundaries = {band.minimum}
    for bracket in schedule.brackets:
        for bound in (bracket.above, bracket.up_to):
            if bound is None:
                continue
            following = int(bound) + 1
            if following >= band.minimum and (band.maximum is None or following <= band.maximum):
                boundaries.add(following)
    rates = {rate_for_revenue(schedule, boundary) for boundary in boundaries}
    return rates.pop() if len(rates) == 1 else None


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

_COUNT_WORDS = {**_VI_WORD_NUMBERS, "mười một": 11, "mười hai": 12}
COUNT_PATTERN = r"(?<![\d.,-])\b(\d+|" + "|".join(sorted(_COUNT_WORDS, key=len, reverse=True)) + r")\s*"


def positive_counts(pattern: re.Pattern, text: str) -> set[int]:
    return {int(n) if n.isdigit() else int(_COUNT_WORDS[n.lower()]) for n in pattern.findall(text)}


_WELFARE_CAP_MONTHS_RE = re.compile(
    r"(?:không\s+(?:vượt\s+)?quá|vượt\s+(?:quá|trên)|tối\s+đa)\s+"
    r"(\d+(?:[.,]\d+)?|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười)\s+tháng\s+lương",
    re.IGNORECASE,
)


def parse_welfare_cap_months(law_text: str) -> float | None:
    """Return the statutory welfare cap in months of average salary, or None when absent."""
    values = set()
    for clause in _CLAUSE_SPLIT_RE.split(law_text or ""):
        if "phúc lợi" not in clause.lower():
            continue
        for match in _WELFARE_CAP_MONTHS_RE.finditer(clause):
            raw = match.group(1).lower()
            value = _VI_WORD_NUMBERS[raw] if raw in _VI_WORD_NUMBERS else _number(raw)
            if value is not None and value > 0:
                values.add(float(value))
    return values.pop() if len(values) == 1 else None


@dataclass(frozen=True)
class CarDepreciationCap:
    """Statutory original-cost cap for passenger-car depreciation."""

    cap_vnd: float
    max_seats: int | None = None
    exception_text: str | None = None

    @property
    def has_exceptions(self) -> bool:
        return self.exception_text is not None


_GROUPED_OR_DEC_NUM = r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)"
_CAR_CAP_RE = re.compile(
    rf"nguyên\s+giá\s+vượt\s+(?:trên\s+|quá\s+)?{_GROUPED_OR_DEC_NUM}\s*(tỷ|triệu)",
    re.IGNORECASE,
)
_CAR_MAX_SEATS_RE = re.compile(r"từ\s+(\d+)\s+chỗ(?:\s+ngồi)?\s+trở\s+xuống", re.IGNORECASE)


_CAR_EXCEPTION_RE = re.compile(
    r"\b(?:trừ\s+(?=trường hợp|xe|ô tô)|ngoại trừ|ngoại lệ)\s*([^)]*)", re.I
)


def parse_car_depreciation_cap(law_text: str) -> CarDepreciationCap | None:
    """Parse passenger-car depreciation cap and optional seat threshold from retrieved law."""
    text = law_text or ""
    if "ô tô" not in text.lower():
        return None
    caps = set()
    # A parenthesized list of uses may contain semicolons within the same rule.
    text = re.sub(r"\([^()\n]*\)", lambda m: m[0].replace(";", ","), text)
    for clause in _CLAUSE_SPLIT_RE.split(text):
        if "ô tô" not in clause.lower():
            continue
        limits = {int(value) for value in _CAR_MAX_SEATS_RE.findall(clause)}
        if len(limits) > 1:
            return None
        for match in _CAR_CAP_RE.finditer(clause):
            amount = _money(*match.groups())
            if amount is not None and amount > 0:
                exception = _CAR_EXCEPTION_RE.search(clause)
                exceptions = " ".join(exception[1].lower().split()) if exception else None
                caps.add(CarDepreciationCap(amount, next(iter(limits), None), exceptions))
    return caps.pop() if len(caps) == 1 else None


def parse_car_depreciation_cap_vnd(law_text: str) -> float | None:
    """Return the passenger-car original-cost cap in VND, or None when absent."""
    parsed = parse_car_depreciation_cap(law_text)
    return parsed.cap_vnd if parsed is not None else None


def _expense_text(text: str) -> str:
    normalized = " ".join(strip_vietnamese_accents(text.lower()).split())
    for alias, term in metadata.term_aliases.items():
        source = re.escape(strip_vietnamese_accents(alias))
        normalized = re.sub(rf"\b{source}\b", strip_vietnamese_accents(term), normalized)
    return normalized


def expense_subject(text: str) -> str:
    """Keep all distinguishing words, including modifiers of the expense."""
    value = _expense_text(text)
    value = re.split(r"\bchi\b(?:\s+phi\b)?", value)[-1]
    value = re.sub(r"\b(?:bang tien|cho (?:moi )?(?:nguoi lao dong|nhan vien))\b", " ", value)
    return " ".join(re.findall(r"[a-z]+", value))


@dataclass(frozen=True)
class PerUnitExpenseCap:
    """Statutory per-unit/per-period expense cap parsed from retrieved law."""

    expense_type: str
    cap_vnd: float
    per_month: bool
    per_person: bool
    raw_clause: str

    @property
    def subject(self) -> str:
        """Keep qualifiers attached to the subject before the limit, not other provisions."""
        lead = _CAP_MARKER_RE.split(self.raw_clause.lower(), maxsplit=1)[0].strip()
        return expense_subject(lead)

    def applies_to(self, question: str) -> bool:
        name = self.subject
        if not name:
            return False
        value = _expense_text(question)
        if "bang tien" in _expense_text(self.raw_clause) and "hien vat" in value:
            return False
        return bool(re.search(rf"\b{re.escape(name)}\b", value))


_CAP_MARKER_RE = re.compile(
    r"(?:vượt(?:\s+(?:trên|quá|mức))?|tối\s+đa|không\s+(?:vượt\s+)?quá|không\s+được\s+trừ|không\s+tính\s+vào)",
    re.IGNORECASE,
)
_PER_UNIT_QUALIFIERS = (
    "/người",
    "/tháng",
    "mỗi tháng",
    "hàng tháng",
    "hằng tháng",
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
        low = re.sub(r"\s*/\s*", "/", clause.lower())
        if "ô tô" in low and "nguyên giá" in low:
            continue
        if "tháng lương" in low:
            continue
        if not _CAP_MARKER_RE.search(low):
            continue
        if not any(qualifier in low for qualifier in _PER_UNIT_QUALIFIERS):
            continue

        amounts = list(_PER_UNIT_MONEY_RE.finditer(clause))
        if len(amounts) != 1:
            continue
        money_match = amounts[0]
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
        key = (cap_vnd, per_month, per_person, low)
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
