"""Deterministic cap-excess calculators (welfare spending, passenger-car depreciation)."""

import re

from app.core.cit_math import (
    UNIT_SCALE_VND,
    format_vnd_human,
    money_representations,
    parse_numeric_scalar,
)
from app.modules.rag.calculation.cit_calculator import CitCalcHint

_CAR_EXEMPTION_MARKERS = (
    "vận tải",
    "du lịch",
    "khách sạn",
    "chuyên dùng",
    "kinh doanh hành khách",
    "16 chỗ",
    "24 chỗ",
    "29 chỗ",
    "45 chỗ",
    "trên 9 chỗ",
    "trên 09 chỗ",
)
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
# "phần trích khấu hao tương ứng với nguyên giá vượt trên 1,6 tỷ đồng/xe" (passenger cars up to 9 seats).
_CAR_CAP_RE = re.compile(
    r"nguyên\s+giá\s+vượt\s+(?:trên\s+|quá\s+)?(\d+(?:[.,]\d+)?)\s*tỷ", re.IGNORECASE
)


def _money(raw: str, unit: str) -> float | None:
    val = parse_numeric_scalar(
        raw.replace(",", ".") if re.fullmatch(r"\d+,\d+", raw) else raw
    )
    return val * UNIT_SCALE_VND[unit.lower()] if val is not None else None


def _cap_hint(
    lines: list[str],
    numbers: list[float],
    result: float,
    result_name: str,
    extra_authorized: set[str] | None = None,
) -> CitCalcHint:
    """Build a cap hint whose result, the non-deductible part, the conclusion must state."""
    authorized: set[str] = set(extra_authorized or ())
    for amount in numbers:
        authorized |= money_representations(amount)
    return CitCalcHint(
        prompt_block="KẾT QUẢ TÍNH ĐÃ KIỂM TOÁN BẰNG CODE (BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):\n"
        + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=money_representations(result),
        expected_tax_label=format_vnd_human(result),
        expected_result_name=result_name,
    )


def compute_cap_excess_hint(
    question: str, retrieved_chunks: list
) -> CitCalcHint | None:
    """Compute the non-deductible part above a statutory cap (welfare spending or passenger-car depreciation).

    The cap must be stated in a retrieved chunk; otherwise no figure is produced.
    """
    q_norm = " ".join((question or "").lower().split())
    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()

    salary_m, welfare_m = (
        _WELFARE_SALARY_RE.search(q_norm),
        _WELFARE_SPEND_RE.search(q_norm),
    )
    if (
        salary_m
        and welfare_m
        and "phúc lợi" in law_text
        and re.search(r"\b0?1\s+tháng\s+lương", law_text)
    ):
        salary, welfare = _money(*salary_m.groups()), _money(*welfare_m.groups())
        if salary is not None and welfare is not None:
            excess = max(welfare - salary, 0.0)
            return _cap_hint(
                [
                    f"- Mức chi phúc lợi tối đa được trừ = 01 tháng lương bình quân = {format_vnd_human(salary)}",
                    f"- Chi phúc lợi trong năm = {format_vnd_human(welfare)}",
                    f"- Phần chi phúc lợi vượt mức, không được trừ = {format_vnd_human(excess)}",
                ],
                [salary, welfare, excess],
                excess,
                "phần chi phúc lợi vượt mức, không được trừ",
                extra_authorized={"1"},
            )

    cost_m, years_m = _CAR_COST_RE.search(q_norm), _CAR_YEARS_RE.search(q_norm)
    cap_m = _CAR_CAP_RE.search(law_text) if "ô tô" in law_text else None
    seats_m = re.search(r"\b(\d+)\s*chỗ\b", q_norm)
    is_car_exempt = any(m in q_norm for m in _CAR_EXEMPTION_MARKERS) or (
        seats_m is not None and int(seats_m.group(1)) > 9
    )
    if "ô tô" in q_norm and not is_car_exempt and cost_m and years_m and cap_m:
        cost = _money(*cost_m.groups())
        cap = _money(cap_m.group(1), "tỷ")
        years = int(years_m.group(1))
        if cost is not None and cap is not None and years > 0 and cost > cap:
            excess = cost - cap
            per_year = excess / years
            return _cap_hint(
                [
                    f"- Nguyên giá được trích khấu hao tối đa theo đoạn căn cứ = {format_vnd_human(cap)}",
                    f"- Phần nguyên giá vượt mức = {format_vnd_human(cost)} − {format_vnd_human(cap)} = {format_vnd_human(excess)}",
                    f"- Khấu hao phần vượt mỗi năm, không được trừ = {format_vnd_human(excess)} / {years} năm = {format_vnd_human(per_year)}",
                ],
                [cost, cap, excess, per_year],
                per_year,
                "phần khấu hao không được trừ mỗi năm",
            )
    return None
