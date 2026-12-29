import re
from decimal import Decimal, ROUND_HALF_UP
from dataclasses import dataclass, field

from app.schemas.chat_dto import revenue_band
from app.core.cit_math import (
    VND_AMOUNT_PATTERN,
    VND_AMOUNT_RE,
    tax_before_reductions,
    taxable_from_revenue,
    UNIT_SCALE_VND,
    format_vnd_human,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
    resolve_statutory_cit_rate,
)
from app.modules.rag.query.tax_intent import asks_payable, costs_unavailable, directly_negated, intent_for
from app.core.legal_params import (
    REDUCTION_PERCENT_RE,
    RevenueReduction,
    parse_revenue_reduction,
)

CALCULATION_QUESTION_RE = VND_AMOUNT_RE
EXPLICIT_CIT_RATE_RE = re.compile(
    r"\b(?:thuế\s+suất|tax\s+rate)\s*(?:áp\s+dụng\s+)?(?:là\s+|ở\s+mức\s+)?(\d+(?:[.,]\d+)?)\s*%",
    re.IGNORECASE,
)


def conflicting_expense(text: str) -> bool:
    """Reject an expense operand whose own clause explicitly denies deductibility."""
    text = " ".join(text.lower().split())
    for match in VND_AMOUNT_RE.finditer(text):
        before = re.split(r"[,;\n]|(?<!\d)\.|\.(?!\d)", text[:match.start()])[-1]
        after = re.split(r"[,;\n]|(?<!\d)\.|\.(?!\d)", text[match.end():])[0]
        clause = before + " " + after
        if directly_negated(clause, "được trừ") and not directly_negated(clause, "chi phí"):
            return True
    return False


def requests_general_rate(question: str) -> bool:
    intent = intent_for(question)
    if intent:
        return intent.goal == "general_rate"
    # Legacy direct calculator clients have no scope classification.
    return any(term in question.lower() for term in (
        "phổ thông", "thuế suất chung", "thông thường", "thuế suất cơ bản",
    ))


def revenue_tier_label(revenue_tier: str | None) -> str | None:
    band = revenue_band(revenue_tier)
    return band.label if band else None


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
    calculation_steps: str | None = None


_PERIOD_YEAR_RE = re.compile(
    r"\b((?:năm|kỳ)(?:\s+tính\s+thuế)?)\s+(?:19|20)\d{2}\b", re.IGNORECASE
)


def _extract_labeled_vnd(
    text: str, label_regex: str, *, matched: list[int] | None = None,
) -> float | None:
    # Mask period years without changing the position of monetary evidence.
    text = _PERIOD_YEAR_RE.sub(lambda m: m[1].ljust(len(m[0])), text)
    match = re.search(rf"(?:{label_regex})[^0-9;\n]{{0,65}}?{VND_AMOUNT_PATTERN}", text, re.I)
    if not match:
        return None
    if matched is not None:
        matched.append(match.start(1))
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


def compute_chat_cit_hint(
    question: str,
    retrieved_chunks: list,
    *,
    revenue_tier: str | None = None,
) -> CitCalcHint | None:
    """Deterministically compute CIT payable in Python for calculation queries."""
    q_norm = " ".join((question or "").lower().split())
    if not CALCULATION_QUESTION_RE.search(q_norm) or not asks_payable(q_norm):
        return None
    if costs_unavailable(q_norm):
        return None
    intent = intent_for(q_norm)
    if (intent and intent.goal == "complex") or conflicting_expense(q_norm):
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Bài toán có nhiều khoản điều chỉnh chi tiết; "
                "chỉ nêu công thức pháp lý và mức thuế suất áp dụng theo căn cứ, KHÔNG tự tính nhẩm ra số tiền cuối cùng."
            ),
            formula_only=True,
        )

    matched: list[int] = []

    def operand(label: str) -> float | None:
        return _extract_labeled_vnd(q_norm, label, matched=matched)

    revenue = operand(r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?")
    deductible_exp = operand(r"\b(?:tổng\s+)?chi\s+phí(?:\s+được\s+trừ|\s+hợp\s+lệ)?")
    assessable_inc = operand(r"\bthu\s+nhập\s+chịu\s+thuế")
    taxable_inc = operand(r"\bthu\s+nhập\s+tính\s+thuế")
    exempt_inc = operand(r"\bthu\s+nhập\s+miễn\s+thuế") or 0.0
    loss_carry = operand(
        r"\b(?:chuyển\s+lỗ|lỗ\s+kết\s+chuyển|khoản\s+lỗ|số\s+lỗ|lỗ(?:\s+năm\s+(?:trước|\d{4}))?)"
    ) or 0.0

    # Each amount must have exactly one role, independent of connecting words.
    if sorted(matched) != [m.start() for m in CALCULATION_QUESTION_RE.finditer(q_norm)]:
        return CitCalcHint(
            prompt_block="Chưa xác định được vai trò của từng khoản tiền. Chỉ nêu công thức, không tự tính.",
            formula_only=True,
        )

    net_taxable: float | None = None
    if taxable_inc is not None:
        # Two amounts alone do not establish whether the loss is already deducted.
        # Let the structured tool resolve this or request the missing fact.
        net_taxable = None if loss_carry else taxable_inc
    elif assessable_inc is not None:
        net_taxable = max(assessable_inc - exempt_inc - loss_carry, 0.0)
    elif revenue is not None and deductible_exp is not None:
        net_taxable = taxable_from_revenue(revenue, deductible_exp, 0, exempt_inc, loss_carry)

    if net_taxable is None:
        return CitCalcHint(
            prompt_block=(
                "HƯỚNG DẪN TÍNH THUẾ: Chỉ nêu công thức xác định thuế TNDN và mức thuế suất theo căn cứ; "
                "KHÔNG tự tính nhẩm ra con số không có trong câu hỏi."
            ),
            formula_only=True,
        )

    law_text = "\n".join(
        str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks
    ).lower()
    stated_rates = list(EXPLICIT_CIT_RATE_RE.finditer(q_norm))
    if len(stated_rates) > 1:
        return CitCalcHint(prompt_block="Có nhiều thuế suất, chưa thể xác định một mức duy nhất.", formula_only=True)
    explicit_rate_m = stated_rates[0] if stated_rates else None
    explicit_rate = (
        float(explicit_rate_m.group(1).replace(",", ".")) if explicit_rate_m else None
    )
    asks_general_rate = requests_general_rate(q_norm)
    rate = resolve_statutory_cit_rate(
        revenue_vnd=revenue,
        revenue_tier=None if asks_general_rate else revenue_tier,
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

    base_tax = float(tax_before_reductions(net_taxable, rate))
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
        and explicit_rate is None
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
        f"- Thuế suất áp dụng = {rate_str}%" + (" (giả định do người dùng cung cấp)" if explicit_rate_m else ""),
    ]
    calculation_steps = None
    if (explicit_rate_m and revenue is not None and deductible_exp is not None
            and taxable_inc is None and assessable_inc is None
            and not exempt_inc and not loss_carry and revenue >= deductible_exp):
        steps[0] = (
            f"- Thu nhập tính thuế = {format_vnd_human(revenue)} - "
            f"{format_vnd_human(deductible_exp)} = {format_vnd_human(net_taxable)}"
        )
        steps.append(f"- Thuế trước giảm = {format_vnd_human(net_taxable)} × {rate_str}% = {format_vnd_human(base_tax)}")
        if not asks_reduction:
            calculation_steps = (
                f"Theo dữ kiện và thuế suất {rate_str}% bạn cung cấp, trước các khoản giảm nếu có:\n"
                f"{steps[0]}\n{steps[-1]}"
            )
        steps.append("Nêu rõ kết quả theo giả định người dùng cung cấp, trước các khoản giảm nếu có. Dẫn căn cứ về phương pháp tính khi có.")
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
        calculation_steps=calculation_steps,
    )

@dataclass(frozen=True)
class CitEstimate:
    taxable: float
    rate: float | None
    amount: int | None


def estimate_cit(taxable: float, rate: float | None) -> CitEstimate:
    """Round only the final amount to whole VND."""
    if rate is None:
        return CitEstimate(taxable, None, None)
    amount = tax_before_reductions(taxable, rate)
    return CitEstimate(taxable, rate, int(amount.quantize(Decimal(1), rounding=ROUND_HALF_UP)))
