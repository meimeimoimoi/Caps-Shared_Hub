import re
from typing import Any
from decimal import Decimal

NUMBER_TOKEN_RE = re.compile(r"\b\d{1,3}(?:[.,]\d{3})+\b|\b\d+(?:[.,]\d+)?\b")
GROUPED_THOUSANDS_RE = re.compile(r"^\d{1,3}(?:[.,]\d{3})+$")
SCALED_MONEY_SPAN_RE = re.compile(
    r"\b(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn)(?:\s+đồng|\s+vnd)?\b",
    re.IGNORECASE,
)

UNIT_SCALE_VND: dict[str, float] = {
    "tỷ": 1_000_000_000.0,
    "triệu": 1_000_000.0,
    "nghìn": 1_000.0,
    "ngàn": 1_000.0,
    "đồng": 1.0,
    "vnd": 1.0,
    # Unaccented spellings typed without Vietnamese input ("doanh thu 2 ty").
    "tỉ": 1_000_000_000.0,
    "tr": 1_000_000.0,
    "vnđ": 1.0,
    "ty": 1_000_000_000.0,
    "trieu": 1_000_000.0,
    "nghin": 1_000.0,
    "ngan": 1_000.0,
    "dong": 1.0,
}


VND_AMOUNT_PATTERN = (
    r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*("
    + "|".join(map(re.escape, UNIT_SCALE_VND)) + r")\b"
)
VND_AMOUNT_RE = re.compile(r"\b" + VND_AMOUNT_PATTERN, re.I)


def stated_vnd(text: str) -> list[float]:
    """Preserve repeated amounts. Each occurrence needs its own operand."""
    return [
        parse_numeric_scalar(match[1]) * UNIT_SCALE_VND[match[2].lower()]
        for match in VND_AMOUNT_RE.finditer(text)
    ]


def normalize_number_token(raw: str) -> str:
    """Normalize integer, thousands-grouped, and decimal tokens into a canonical string."""
    cleaned = raw.strip()
    if GROUPED_THOUSANDS_RE.fullmatch(cleaned):
        digits = re.sub(r"[.,]", "", cleaned)
        return digits.lstrip("0") or "0"
    if cleaned.isdigit():
        return cleaned.lstrip("0") or "0"
    normalized = cleaned.replace(",", ".")
    if "." in normalized:
        normalized = normalized.rstrip("0").rstrip(".")
    return normalized.lstrip("0") or "0"


def parse_numeric_scalar(value: Any) -> float | None:
    """Parse int, float, or Vietnamese/English formatted number strings into float."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, str):
        return None
    cleaned = value.strip().rstrip("%").strip()
    if not cleaned:
        return None
    if not value.strip().endswith("%") and GROUPED_THOUSANDS_RE.fullmatch(cleaned):
        return float(re.sub(r"[.,]", "", cleaned))
    try:
        return float(cleaned.replace(",", "."))
    except ValueError:
        return None


def money_representations(amount_vnd: float, *, include_comma_decimal: bool = False) -> set[str]:
    """Return normalized representations of a VND amount across đồng, nghìn, triệu, and tỷ."""
    reps: set[str] = set()
    divisors = (
        (1.0, 1_000.0, 1_000_000.0, 1_000_000_000.0)
        if include_comma_decimal
        else (1.0, 1_000_000.0, 1_000_000_000.0)
    )
    for divisor in divisors:
        scaled = amount_vnd / divisor
        if scaled < 0.001:
            continue
        rounded = round(scaled, 4)
        if abs(rounded - round(rounded)) < 1e-6:
            reps.add(str(int(round(rounded))))
        else:
            clean = f"{rounded:.4f}".rstrip("0").rstrip(".")
            reps.add(normalize_number_token(clean) if not include_comma_decimal else clean)
            if include_comma_decimal:
                reps.add(clean.replace(".", ","))
    return reps


def format_vnd_human(amount_vnd: float) -> str:
    """Format a VND amount into natural Vietnamese units (tỷ đồng, triệu đồng, or đồng)."""
    if amount_vnd >= 1_000_000_000 and amount_vnd % 1_000_000 == 0:
        in_ty = amount_vnd / 1_000_000_000
        if abs(in_ty - round(in_ty)) < 1e-6:
            return f"{int(round(in_ty))} tỷ đồng"
        return f"{f'{in_ty:.3f}'.rstrip('0').rstrip('.').replace('.', ',')} tỷ đồng"
    in_trieu = amount_vnd / 1_000_000
    if amount_vnd >= 1_000_000 and abs(in_trieu * 100 - round(in_trieu * 100)) < 1e-4:
        if abs(in_trieu - round(in_trieu)) < 1e-6:
            return f"{int(round(in_trieu))} triệu đồng"
        return f"{f'{in_trieu:.2f}'.rstrip('0').rstrip('.').replace('.', ',')} triệu đồng"
    return f"{int(round(amount_vnd)):,}".replace(",", ".") + " đồng"


def resolve_statutory_cit_rate(
    revenue_vnd: float | None,
    law_text: str,
    explicit_rate: float | None = None,
    *,
    revenue_tier: str | None = None,
    allow_standard_without_revenue_when_sme_present: bool = True,
) -> float | None:
    """Resolve CIT rate (%) from explicit input or statutory revenue brackets in retrieved law."""
    # All callers supply percentage points, including values below one percent.
    if explicit_rate is not None:
        return explicit_rate if 0 < explicit_rate <= 100 else None

    # Imported here: legal_params builds on the number helpers of this module.
    from app.core.legal_params import parse_rate_schedule, rate_for_revenue, rate_for_tier

    if not (law_text or "").strip():
        return None
    # Brackets and the general rate come from the retrieved law, never from constants.
    schedule = parse_rate_schedule(law_text)
    if revenue_vnd is not None:
        return rate_for_revenue(schedule, revenue_vnd)
    if revenue_tier:
        return rate_for_tier(schedule, revenue_tier)
    if schedule.general_rate is not None and (
        not schedule.brackets or allow_standard_without_revenue_when_sme_present
    ):
        return schedule.general_rate
    return None


def taxable_from_revenue(revenue: float, deductible: float, other: float, exempt: float, loss: float) -> float:
    return max(revenue - deductible + other - exempt - loss, 0.0)


def tax_before_reductions(taxable: float, rate_pct: float) -> Decimal:
    """Compute once in percentage points. Each output contract applies its own rounding."""
    if taxable < 0 or not 0 < rate_pct <= 100:
        raise ValueError("Invalid tax base or percentage")
    return Decimal(str(taxable)) * Decimal(str(rate_pct)) / 100
