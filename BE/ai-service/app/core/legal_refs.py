import re

# Legal reference mentions (document type + number, "Điều N", or a bare "N/YYYY/<suffix>" number).
LEGAL_REF_RE = re.compile(
    r"(?:"
    r"\b(?:nghị\s+định|thông\s+tư|quyết\s+định|luật|nghị\s+quyết|công\s+văn)\s+(?:số\s+)?\d+(?:/\d{4})?(?:/[\w\-]+)?\b"
    r"|\bđiều\s+\d+\b"
    r"|\b\d+/\d{4}/(?:nđ-cp|nd-cp|tt-btc|qh\d+|qđ-ttg|qd-ttg)\b"
    r")",
    re.IGNORECASE,
)

# Document numbers such as "320/2025/NĐ-CP" or "43/2026"; the lookbehind skips dates like "15/12/2025".
_DOCUMENT_NUMBER_RE = re.compile(r"(?<![\d/])(\d{1,4})/((?:19|20)\d{2})(?!\d)")
# Official letters (Công văn) such as "Công văn 1234/CTHN-TTHT" or "CV số 567/TCT-CS".
_OFFICIAL_LETTER_RE = re.compile(
    r"\b(?:công\s+văn|cv)\s+(?:số\s+)?(\d{1,6})/([A-Za-zÀ-ỹ]{2,12}(?:-[A-Za-zÀ-ỹ0-9]{2,12})+)\b",
    re.IGNORECASE,
)
# "tháng 8/2026" or "quý 3/2026" is a month or quarter, not document number 8/2026.
_MONTH_OR_QUARTER_RE = re.compile(r"\b(?:tháng|quý)\s+\d{1,2}/(?:19|20)\d{2}(?!\d)", re.IGNORECASE)


def extract_document_numbers(text: str | None) -> set[str]:
    """Return normalized document keys ("number/year" or "number/AGENCY-UNIT" for official letters)."""
    if not text:
        return set()
    cleaned = _MONTH_OR_QUARTER_RE.sub(" ", text)
    refs = {f"{int(number)}/{year}" for number, year in _DOCUMENT_NUMBER_RE.findall(cleaned)}
    for number, agency in _OFFICIAL_LETTER_RE.findall(cleaned):
        refs.add(f"{int(number)}/{agency.upper()}")
    return refs
