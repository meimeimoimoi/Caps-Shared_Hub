from dataclasses import dataclass, field
import re

from app.core.cit_math import (
    UNIT_SCALE_VND,
    format_vnd_human,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
    resolve_statutory_cit_rate,
)
from app.core.legal_params import (
    REDUCTION_PERCENT_RE,
    RevenueReduction,
    parse_rate_schedule,
    parse_revenue_reduction,
)

CALCULATION_QUESTION_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:tỷ|triệu|nghìn|ngàn|đồng|vnd|ty|trieu|nghin|ngan)\b",
    re.IGNORECASE,
)
CALC_INTENT_KEYWORDS = (
    "tính thuế",
    "thuế phải nộp",
    "thuế tndn phải nộp",
    "số thuế phải nộp",
    "số thuế tndn",
    "nộp bao nhiêu",
    "phải nộp là bao nhiêu",
    "thuế tndn là bao nhiêu",
)
_SECTOR_KEYWORDS = (
    "dịch vụ",
    "hàng hóa",
    "phân phối",
    "cung cấp hàng",
    "sản xuất",
    "vận tải",
    "xây dựng",
    "giáo dục",
    "y tế",
    "nghệ thuật",
    "chứng khoán",
    "tài chính",
    "bất động sản",
)
_SPECIFIC_CASE_SUBJECT_RE = re.compile(
    r"\b(?:công\s+ty\s+(?:tôi|em|mình|[a-z]{1,8})\b|doanh\s+nghiệp\s+(?:tôi|em|mình|[a-z]{1,8})\b)",
    re.IGNORECASE,
)
_AMBIGUOUS_CALC_MARKERS = (
    "chi phí không được trừ",
    "chênh lệch tỷ giá",
    "ebitda",
    "thu nhập từ nước ngoài",
    "đã nộp ở nước ngoài",
    "thu nhập khác",
    "không có hóa đơn",
    "không đủ chứng từ",
    "tiền phạt",
    "lãi vay",
    "tài trợ",
    "dự phòng",
    "trong đó",
)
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


@dataclass
class CitCalcHint:
    prompt_block: str
    authorized_numbers: set[str] = field(default_factory=set)
    expected_tax_numbers: set[str] = field(default_factory=set)
    expected_tax_label: str | None = None
    # What the expected figure is, named in the retry note when the conclusion omits it.
    expected_result_name: str = "số thuế TNDN phải nộp"
    formula_only: bool = False
    # (day, month) pairs the code computed, so a yes/no premise check does not reject a correct date.
    authorized_dates: set[tuple[int, int]] = field(default_factory=set)


_PERIOD_YEAR_RE = re.compile(
    r"\b((?:năm|kỳ)(?:\s+tính\s+thuế)?)\s+(?:19|20)\d{2}\b", re.IGNORECASE
)


def _extract_labeled_vnd(text: str, label_regex: str) -> float | None:
    # Drop period years ("năm 2026") so they do not block the label-to-amount match.
    text = _PERIOD_YEAR_RE.sub(r"\1", text)
    pattern = re.compile(
        rf"(?:{label_regex})[^0-9;\n]{{0,65}}?(\d{{1,3}}(?:[.,]\d{{3}})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng|vnd|ty|trieu|nghin|ngan|dong)\b",
        re.IGNORECASE,
    )
    match = pattern.search(text)
    if not match:
        return None
    val = parse_numeric_scalar(match.group(1))
    return (
        val * UNIT_SCALE_VND.get(match.group(2).lower(), 1.0)
        if val is not None
        else None
    )


_NAMED_DOCUMENT_RE = re.compile(
    r"\b(?:nghị\s+định|nghị\s+quyết|thông\s+tư|luật)\s+(?:số\s+)?(\d{1,4})\b",
    re.IGNORECASE,
)


def asks_about_reduction(
    q_norm: str, rule: RevenueReduction, retrieved_chunks: list
) -> bool:
    """True when the question names the reduction: its percentage, or a document the reduction clause cites."""
    for m in REDUCTION_PERCENT_RE.finditer(q_norm):
        if parse_numeric_scalar(m.group(1).replace(",", ".")) == rule.rate_pct:
            return True
    named = {m.group(1) for m in _NAMED_DOCUMENT_RE.finditer(q_norm)}
    if not named:
        return False
    for hit in retrieved_chunks:
        payload = hit.payload or {}
        text = f"{payload.get('document_number') or ''} {payload.get('text_content') or ''}"
        if parse_revenue_reduction(text) is not None and any(
            re.search(rf"(?<!\d){num}/(?:19|20)\d{{2}}", text) for num in named
        ):
            return True
    return False


def detect_missing_case_clarification(
    question: str, retrieved_chunks: list
) -> str | None:
    """Return a clarification prompt when a case-specific CIT question omits mandatory revenue or sector."""
    q_norm = " ".join((question or "").lower().split())
    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()

    has_revenue = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?doanh\s+thu"
    ) is not None or (
        "doanh thu" in q_norm and bool(CALCULATION_QUESTION_RE.search(q_norm))
    )
    has_explicit_rate = bool(re.search(r"\bthuế\s+suất\s+\d+(?:[.,]\d+)?\s*%", q_norm))
    asks_concrete_tax = any(kw in q_norm for kw in CALC_INTENT_KEYWORDS)
    has_income_figure = (
        _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+(?:tính|chịu)\s+thuế") is not None
    )

    if (
        "không xác định được chi phí" in q_norm
        and has_revenue
        and asks_concrete_tax
        and not any(sec in q_norm for sec in _SECTOR_KEYWORDS)
    ):
        return (
            "Theo quy định, tỷ lệ % thuế TNDN tính trên doanh thu phụ thuộc vào lĩnh vực hoạt động "
            "(phân phối/cung cấp hàng hóa, dịch vụ, sản xuất, vận tải, giáo dục, y tế...). "
            "Vui lòng cho biết doanh nghiệp hoạt động trong ngành nghề/lĩnh vực nào?"
        )

    schedule = parse_rate_schedule(law_text)
    has_multiple_brackets = bool(schedule.brackets)
    has_tiered_rates = has_multiple_brackets or (
        "15%" in law_text and "17%" in law_text
    )
    if (
        has_income_figure
        and asks_concrete_tax
        and not has_revenue
        and not has_explicit_rate
        and has_multiple_brackets
    ):
        rates = ", ".join(f"{r:g}%" for r in sorted(schedule.rates))
        return (
            f"Để xác định mức thuế suất TNDN áp dụng ({rates}) và tính chính xác số thuế phải nộp, "
            "vui lòng cho biết tổng doanh thu năm của doanh nghiệp là bao nhiêu?"
        )

    asks_general_rule = any(
        p in q_norm
        for p in (
            "phổ thông",
            "thuế suất chung",
            "điều kiện",
            "quy định thế nào",
            "những mức nào",
        )
    )
    if (
        _SPECIFIC_CASE_SUBJECT_RE.search(q_norm)
        and not has_revenue
        and not has_explicit_rate
        and not asks_general_rule
        and (
            ("thuế suất" in q_norm and has_tiered_rates)
            or (
                REDUCTION_PERCENT_RE.search(q_norm)
                and ("tỷ" in law_text or "doanh thu" in law_text)
            )
        )
    ):
        return (
            "Mức thuế suất / ưu đãi giảm thuế TNDN áp dụng phụ thuộc vào quy mô tổng doanh thu năm trước liền kề của doanh nghiệp. "
            "Vui lòng cho biết tổng doanh thu năm trước liền kề của công ty bạn là bao nhiêu?"
        )
    return _missing_own_case_facts(q_norm, has_rate_brackets=has_tiered_rates)


_OWN_CASE_RE = re.compile(
    r"\b(?:công\s+ty|doanh\s+nghiệp)\s+(?:tôi|em|mình)\b|\b(?:giúp|cho)\s+(?:tôi|em|mình)\b"
    r"|\b(?:khoản\s+chi|chi\s+phí)\s+(?:này|đó|trên)\b",
    re.IGNORECASE,
)
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")


def _missing_own_case_facts(
    q_norm: str, *, has_rate_brackets: bool = True
) -> str | None:
    """Ask for the facts when a question about the user's own case gives no figure or description.

    For example "Khoản chi này của công ty tôi có được trừ không?" names no expense and no amount, so any
    answer would assume facts the user never gave.
    """
    if not _OWN_CASE_RE.search(q_norm) or re.search(r"\d", _YEAR_RE.sub(" ", q_norm)):
        return None
    if (
        re.search(r"\b(?:khoản\s+chi|chi\s+phí)\s+(?:này|đó|trên)\b", q_norm)
        and "trừ" in q_norm
    ):
        return (
            "Để xác định khoản chi có được trừ hay không, vui lòng cho biết nội dung khoản chi, số tiền, "
            "chứng từ (hóa đơn) và cách thanh toán (tiền mặt hay chuyển khoản)."
        )
    if re.search(r"\blỗ\b", q_norm):
        return "Để xác định số lỗ được chuyển, vui lòng cho biết số lỗ, năm phát sinh lỗ và thu nhập tính thuế của năm nay."
    # Short questions only: a longer one usually names the project or sector the incentive depends on.
    if len(q_norm) <= 90 and re.search(
        r"\b(?:được\s+giảm|giảm\s+thuế|ưu\s+đãi|miễn\s+thuế)\b", q_norm
    ):
        return (
            "Việc giảm hoặc ưu đãi thuế TNDN phụ thuộc vào doanh thu, ngành nghề và loại ưu đãi. "
            "Vui lòng cho biết tổng doanh thu năm, ngành nghề kinh doanh và loại ưu đãi bạn muốn hỏi."
        )
    if any(kw in q_norm for kw in CALC_INTENT_KEYWORDS) or "tính giúp" in q_norm:
        return (
            "Để tính số thuế TNDN phải nộp, vui lòng cho biết tổng doanh thu năm và thu nhập tính thuế "
            "(hoặc doanh thu và chi phí được trừ, số lỗ được chuyển nếu có)."
        )
    asks_general_rate = any(
        p in q_norm
        for p in (
            "phổ thông",
            "thuế suất chung",
            "điều kiện",
            "quy định thế nào",
            "những mức nào",
        )
    )
    if has_rate_brackets and "thuế suất" in q_norm and not asks_general_rate:
        return (
            "Thuế suất thuế TNDN áp dụng phụ thuộc vào tổng doanh thu năm trước liền kề của doanh nghiệp. "
            "Vui lòng cho biết tổng doanh thu năm trước liền kề của doanh nghiệp bạn là bao nhiêu?"
        )
    return None


def compute_chat_cit_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    """Deterministically compute CIT payable in Python for calculation queries."""
    q_norm = " ".join((question or "").lower().split())
    if not CALCULATION_QUESTION_RE.search(q_norm) or not any(
        kw in q_norm for kw in CALC_INTENT_KEYWORDS
    ):
        return None
    if "không xác định được chi phí" in q_norm:
        return None
    if any(m in q_norm for m in _AMBIGUOUS_CALC_MARKERS):
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Bài toán có nhiều khoản điều chỉnh chi tiết; "
                "chỉ nêu công thức pháp lý và mức thuế suất áp dụng theo căn cứ, KHÔNG tự tính nhẩm ra số tiền cuối cùng."
            ),
            formula_only=True,
        )

    revenue = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?"
    )
    deductible_exp = _extract_labeled_vnd(
        q_norm, r"\b(?:tổng\s+)?chi\s+phí(?:\s+được\s+trừ|\s+hợp\s+lệ)?"
    )
    assessable_inc = _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+chịu\s+thuế")
    taxable_inc = _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+tính\s+thuế")
    exempt_inc = _extract_labeled_vnd(q_norm, r"\bthu\s+nhập\s+miễn\s+thuế") or 0.0
    loss_carry = (
        _extract_labeled_vnd(
            q_norm,
            r"\b(?:chuyển\s+lỗ|lỗ\s+kết\s+chuyển|khoản\s+lỗ|số\s+lỗ|lỗ(?:\s+năm\s+(?:trước|\d{4}))?)",
        )
        or 0.0
    )

    net_taxable: float | None = None
    if taxable_inc is not None:
        net_taxable = (
            max(taxable_inc - loss_carry, 0.0)
            if ("chưa trừ lỗ" in q_norm or "trước khi chuyển lỗ" in q_norm)
            else taxable_inc
        )
    elif assessable_inc is not None:
        net_taxable = max(assessable_inc - exempt_inc - loss_carry, 0.0)
    elif revenue is not None and deductible_exp is not None:
        net_taxable = max(revenue - deductible_exp - exempt_inc - loss_carry, 0.0)

    if net_taxable is None:
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Chỉ nêu công thức xác định thuế TNDN và mức thuế suất theo căn cứ; "
                "KHÔNG tự tính nhẩm ra con số không có trong câu hỏi."
            ),
            formula_only=True,
        )

    law_text = " ".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()
    explicit_rate_m = re.search(r"\bthuế\s+suất\s+(\d+(?:[.,]\d+)?)\s*%", q_norm)
    explicit_rate = (
        parse_numeric_scalar(explicit_rate_m.group(1)) if explicit_rate_m else None
    )
    rate = resolve_statutory_cit_rate(
        revenue_vnd=revenue,
        law_text=law_text,
        explicit_rate=explicit_rate,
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

    base_tax = net_taxable * (rate / 100.0)
    # The reduction rate, revenue limit and tax years are read from the retrieved reduction clause.
    rule = parse_revenue_reduction(law_text)
    asks_reduction = rule is not None and asks_about_reduction(
        q_norm, rule, retrieved_chunks
    )
    # The reduction needs revenue within the limit: above it, the payable figure stays the pre-reduction amount;
    # without a revenue figure, both amounts are given and the reduction stays conditional.
    reduction_denied = (
        asks_reduction and revenue is not None and not rule.applies(revenue)
    )
    reduction_unknown = asks_reduction and revenue is None
    asks_reduction = asks_reduction and not reduction_denied and not reduction_unknown
    # When the user does not ask about it, the reduction is only mentioned as conditional: the payable figure
    # stays the pre-reduction amount and the reduced amount is given with the revenue condition.
    mention_reduction = reduction_unknown or (
        rule is not None
        and not asks_reduction
        and not reduction_denied
        and revenue is not None
        and rule.applies(revenue)
    )
    keep_share = 1 - rule.rate_pct / 100 if rule is not None else 1.0
    final_tax = base_tax * keep_share if asks_reduction else base_tax
    reduced_tax = base_tax * keep_share

    authorized = (
        money_representations(net_taxable)
        | money_representations(base_tax)
        | money_representations(final_tax)
        | {normalize_number_token(str(rate))}
    )
    if rule is not None:
        pct, limit_label = f"{rule.rate_pct:g}", format_vnd_human(rule.revenue_limit)
        if reduction_denied:
            authorized |= {pct} | money_representations(rule.revenue_limit)
        if asks_reduction or mention_reduction:
            authorized |= (
                money_representations(base_tax - reduced_tax)
                | money_representations(reduced_tax)
                | {pct, f"{100 - rule.rate_pct:g}"}
                | money_representations(rule.revenue_limit)
            )

    rate_str = (
        str(int(rate)) if float(rate).is_integer() else str(rate).replace(".", ",")
    )
    final_label = format_vnd_human(final_tax)
    steps = [
        f"- Thu nhập tính thuế = {format_vnd_human(net_taxable)}",
        f"- Thuế suất áp dụng = {rate_str}%",
    ]
    if asks_reduction:
        steps.append(f"- Thuế TNDN trước giảm = {format_vnd_human(base_tax)}")
        steps.append(f"- Số thuế TNDN phải nộp sau khi giảm {pct}% = {final_label}")
    elif mention_reduction:
        steps.append(f"- Thuế TNDN trước giảm = {format_vnd_human(base_tax)}")
        steps.append(
            f"- Nếu doanh thu năm không quá {limit_label} và đáp ứng điều kiện giảm {pct}% theo đoạn căn cứ thì số thuế sau giảm = {format_vnd_human(reduced_tax)} "
            f"(trường hợp có điều kiện — BẮT BUỘC nêu đủ cả 3 ý trong kết luận: số thuế trước giảm, số thuế sau giảm {pct}%, và điều kiện doanh thu năm không quá {limit_label})"
        )
    elif reduction_denied:
        steps.append(
            f"- Doanh thu năm {format_vnd_human(revenue)} vượt {limit_label}: KHÔNG được giảm {pct}%; "
            f"số thuế TNDN phải nộp = {final_label}"
        )
    else:
        steps.append(f"- Số thuế TNDN phải nộp = {final_label}")

    all_money_vals = [
        val * UNIT_SCALE_VND.get(u.lower(), 1.0)
        for raw, u in re.findall(
            r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng|vnd|ty|trieu|nghin|ngan|dong)\b",
            q_norm,
            re.IGNORECASE,
        )
        if (val := parse_numeric_scalar(raw)) is not None
    ]
    captured_vals = [
        v
        for v in (
            revenue,
            deductible_exp,
            assessable_inc,
            taxable_inc,
            exempt_inc,
            loss_carry,
        )
        if v
    ]
    if any(not any(abs(m - c) < 1.0 for c in captured_vals) for m in all_money_vals):
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Bài toán có nhiều khoản số liệu chi tiết; "
                "chỉ nêu công thức pháp lý và mức thuế suất áp dụng theo căn cứ, KHÔNG tự tính nhẩm ra số tiền cuối cùng."
            ),
            formula_only=True,
        )

    return CitCalcHint(
        prompt_block=(
            "KẾT QUẢ TÍNH THUẾ ĐÃ KIỂM TOÁN BẰNG CODE (BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):\n"
            + "\n".join(steps)
        ),
        authorized_numbers=authorized,
        # A conditional reduction accepts either the pre-reduction or the reduced figure.
        expected_tax_numbers=money_representations(final_tax)
        | (money_representations(reduced_tax) if mention_reduction else set()),
        expected_tax_label=final_label,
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
    """Compute the non-deductible part above a statutory cap (for example welfare spending or passenger-car depreciation).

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
