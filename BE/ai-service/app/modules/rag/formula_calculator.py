"""Deterministic answers for CIT questions that follow a fixed legal formula.

The 7B model quotes the right article but miscounts days and multiplies wrongly, so the figure is computed
here and the model only phrases it. Each rule is a small pure function; each parser builds a `CitCalcHint`
only when the question gives every fact the rule needs and the retrieved law states the rule. A question
that clearly asks for its own figure but leaves out a fact gets `MissingFacts`, so the caller asks back
instead of guessing a number.
"""

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
import re

from app.core.cit_math import (
    UNIT_SCALE_VND,
    format_vnd_human,
    money_representations,
    normalize_number_token,
    parse_numeric_scalar,
)
from app.core.legal_params import (
    REDUCTION_PERCENT_RE,
    RevenueReduction,
    parse_filing_periods,
    parse_late_payment_daily_rate,
    parse_loss_carry_years,
    parse_revenue_reduction,
)
from app.modules.rag.cit_calculator import (
    CitCalcHint,
    _extract_labeled_vnd,
)

MISSING_FACTS = "thiếu dữ kiện"
VERIFIED_HEADER = "KẾT QUẢ TÍNH ĐÃ KIỂM TOÁN BẰNG CODE (BẮT BUỘC DÙNG ĐÚNG KẾT QUẢ NÀY, KHÔNG TỰ TÍNH KHÁC):"

# No statutory figure lives in this module: filing periods, loss carry years, late-payment rates and
# reduction rules are read from the retrieved law by `app.core.legal_params` and passed in.


@dataclass(frozen=True)
class MissingFacts:
    """A calculation question without the facts its formula needs; `message` asks the user for them."""

    facts: tuple[str, ...]
    message: str
    status: str = MISSING_FACTS


# ---------------------------------------------------------------------------
# Pure rules
# ---------------------------------------------------------------------------


def _last_day_of_month_after(start: date, months: int) -> date:
    index = start.month - 1 + months
    year, month = start.year + index // 12, index % 12 + 1
    return date(year, month, calendar.monthrange(year, month)[1])


def filing_deadline(
    fiscal_year_end: date | None = None,
    decision_date: date | None = None,
    *,
    months_after_year_end: int | None = None,
    days_after_decision: int | None = None,
) -> date:
    """Deadline of the annual CIT finalization return, with the periods the law states.

    With a dissolution/division/split/termination decision, the Nth day counted from the day after the
    decision (Civil Code day counting); otherwise the last day of the Nth month after the fiscal year end.
    """
    if decision_date is not None:
        if not days_after_decision:
            raise ValueError("days_after_decision is required with a decision date")
        return decision_date + timedelta(days=days_after_decision)
    if fiscal_year_end is None:
        raise ValueError("fiscal_year_end or decision_date is required")
    if not months_after_year_end:
        raise ValueError("months_after_year_end is required with a fiscal year end")
    return _last_day_of_month_after(fiscal_year_end, months_after_year_end)


@dataclass(frozen=True)
class LossCarryForward:
    loss_year: int
    first_year: int
    last_year: int
    remaining_before: float
    current_year: int | None = None
    deductible_now: float | None = None
    remaining_after: float | None = None
    # Loss that can never be carried again: the window has closed with this amount still unused.
    forfeited: float = 0.0
    expired: bool = False


def carry_forward_loss(
    loss_year: int,
    loss_amount: float,
    already_used: float = 0.0,
    current_year: int | None = None,
    current_income: float | None = None,
    *,
    max_years: int,
) -> LossCarryForward:
    """Last year a loss may be carried to (`max_years` from the law) and, with this year's income, the part used now."""
    if loss_amount <= 0:
        raise ValueError("loss_amount must be positive")
    if max_years <= 0:
        raise ValueError("max_years must be positive")
    first, last = loss_year + 1, loss_year + max_years
    remaining = max(loss_amount - max(already_used, 0.0), 0.0)
    if current_year is None:
        return LossCarryForward(loss_year, first, last, remaining)
    if current_year <= loss_year:
        raise ValueError("current_year must come after loss_year")
    if current_year > last:
        return LossCarryForward(
            loss_year, first, last, remaining, current_year, 0.0, 0.0, forfeited=remaining, expired=True
        )
    if current_income is None:
        return LossCarryForward(loss_year, first, last, remaining, current_year)
    deductible = min(remaining, max(current_income, 0.0))
    after = remaining - deductible
    forfeited = after if current_year == last else 0.0
    return LossCarryForward(loss_year, first, last, remaining, current_year, deductible, after, forfeited)


def late_payment_days(due_date: date, paid_date: date) -> int:
    """Late days: from the day after the due date up to the day before the payment date."""
    return max((paid_date - due_date).days - 1, 0)


def late_payment_interest(amount: float, days: int, daily_rate: float) -> float:
    """Late-payment interest at the daily rate the law states (a fraction: 0,03%/ngày is 0.0003)."""
    if amount < 0 or days < 0 or daily_rate <= 0:
        raise ValueError("amount and days must not be negative")
    return round(amount * daily_rate * days)


@dataclass(frozen=True)
class NonDeductibleInterest:
    capital_shortfall: float
    total_loans: float
    total_interest: float
    ratio: float
    non_deductible: float


def non_deductible_loan_interest(
    capital_shortfall: float, loans: list[float], total_interest: float
) -> NonDeductibleInterest:
    """Interest that matches the unpaid charter capital (NĐ 320/2025 Điều 10 Khoản 9).

    One loan: the interest on the part of that loan equal to the shortfall. Several loans: shortfall / total
    loans × total interest. Both reduce to the same ratio, capped at the whole interest.
    """
    total_loans = sum(loans)
    if total_loans <= 0 or total_interest < 0:
        raise ValueError("loans must be positive and interest must not be negative")
    ratio = min(max(capital_shortfall, 0.0) / total_loans, 1.0)
    return NonDeductibleInterest(capital_shortfall, total_loans, total_interest, ratio, round(ratio * total_interest))


# ---------------------------------------------------------------------------
# Question parsing helpers
# ---------------------------------------------------------------------------

_SLASH_DATE_RE = re.compile(r"(?<![\d/])(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)\d{2})(?![\d/])")
_WORDED_DATE_RE = re.compile(r"\bngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+((?:19|20)\d{2})\b", re.IGNORECASE)
_AMOUNT_RE = re.compile(
    r"\b(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng|ty|trieu|nghin|ngan|dong)\b",
    re.IGNORECASE,
)
_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_ASKS_FIGURE_RE = re.compile(
    r"\b(?:bao\s+nhiêu|tính\s+giúp|hãy\s+tính|tính\s+(?:số|tiền|phần|thuế)|là\s+bao\s+nhiêu|ngày\s+nào|năm\s+nào|"
    r"khi\s+nào|chậm\s+nhất|còn\s+(?:được|lại)|bao\s+giờ|đến\s+năm)\b",
    re.IGNORECASE,
)


def _norm(text: str) -> str:
    return " ".join((text or "").lower().split())


def _law_text(retrieved_chunks: list) -> str:
    return _norm(" ".join(str((hit.payload or {}).get("text_content") or "") for hit in retrieved_chunks))


def _dates_with_pos(text: str) -> list[tuple[int, date]]:
    found: list[tuple[int, date]] = []
    for regex in (_SLASH_DATE_RE, _WORDED_DATE_RE):
        for m in regex.finditer(text):
            day, month, year = (int(g) for g in m.groups())
            try:
                found.append((m.start(), date(year, month, day)))
            except ValueError:
                continue  # A date that does not exist is left to the calendar check.
    return sorted(found)


def _amount(raw: str, unit: str) -> float | None:
    value = parse_numeric_scalar(raw)
    return value * UNIT_SCALE_VND[unit.lower()] if value is not None else None


def _amounts(text: str) -> list[float]:
    return [a for raw, unit in _AMOUNT_RE.findall(text) if (a := _amount(raw, unit)) is not None]


def _fmt_date(value: date) -> str:
    return f"{value.day:02d}/{value.month:02d}/{value.year}"


def _date_numbers(*values: date) -> set[str]:
    numbers: set[str] = set()
    for value in values:
        numbers |= {str(value.day), str(value.month), str(value.year)}
    return numbers


def _money_numbers(*amounts: float) -> set[str]:
    numbers: set[str] = set()
    for amount in amounts:
        if amount > 0:
            numbers |= money_representations(amount)
    return numbers


def _hint(
    lines: list[str],
    authorized: set[str],
    *,
    expected: set[str] | None = None,
    expected_label: str | None = None,
    expected_name: str = "kết quả",
    dates: set[tuple[int, int]] | None = None,
) -> CitCalcHint:
    return CitCalcHint(
        prompt_block=VERIFIED_HEADER + "\n" + "\n".join(lines),
        authorized_numbers=authorized,
        expected_tax_numbers=expected or set(),
        expected_tax_label=expected_label,
        expected_result_name=expected_name,
        authorized_dates=dates or set(),
    )


def _premise_line(question_dates: list[date], result: date) -> list[str]:
    """Tell the model whether a date the question proposes matches the computed one."""
    lines = []
    for asked in question_dates:
        if asked == result:
            lines.append(f"- Ngày {_fmt_date(asked)} nêu trong câu hỏi KHỚP với kết quả tính.")
        else:
            lines.append(
                f"- Ngày {_fmt_date(asked)} nêu trong câu hỏi KHÔNG khớp với kết quả tính: kết luận mở đầu bằng \"Sai\"."
            )
    return lines


# ---------------------------------------------------------------------------
# 1. Filing deadline of the annual finalization return
# ---------------------------------------------------------------------------

_DEADLINE_INTENT_RE = re.compile(r"\b(?:hạn|thời\s+hạn|chậm\s+nhất|ngày\s+nào|khi\s+nào|bao\s+giờ)\b", re.IGNORECASE)
_DECISION_EVENT_RE = re.compile(r"\b(?:giải\s+thể|chia|tách|chấm\s+dứt\s+hoạt\s+động)\b", re.IGNORECASE)
_DECISION_DATE_RE = re.compile(r"\bquyết\s+định\b", re.IGNORECASE)
_YEAR_END_RE = re.compile(r"\b(?:kết\s+thúc|cuối\s+năm\s+tài\s+chính|ngày\s+cuối)\b", re.IGNORECASE)
_RANGE_RE = re.compile(r"\btừ\b[^.;?]{0,25}?\bđến\b", re.IGNORECASE)
_PERIOD_YEAR_RE = re.compile(
    r"\b(?:quyết\s+toán|năm\s+tài\s+chính|kỳ\s+tính\s+thuế)(?:\s+thuế)?(?:\s+tndn)?(?:\s+năm)?\s+((?:19|20)\d{2})\b",
    re.IGNORECASE,
)
_NON_CALENDAR_RE = re.compile(r"không\s+(?:theo|trùng(?:\s+với)?)\s+năm\s+dương\s+lịch", re.IGNORECASE)
_QUARTERLY_RE = re.compile(r"\b(?:tạm\s+nộp|quý)\b", re.IGNORECASE)


def _date_after(q: str, marker: re.Pattern, dated: list[tuple[int, date]], window: int = 60) -> date | None:
    for m in marker.finditer(q):
        for pos, value in dated:
            if m.end() <= pos <= m.end() + window:
                return value
    return None


def compute_filing_deadline_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    q = _norm(question)
    if not _DEADLINE_INTENT_RE.search(q) or _QUARTERLY_RE.search(q):
        return None
    law = _law_text(retrieved_chunks)
    periods = parse_filing_periods(law)
    dated = _dates_with_pos(q)
    has_event = bool(_DECISION_EVENT_RE.search(q)) and bool(_DECISION_DATE_RE.search(q))

    if has_event and (days := periods.days_after_decision):
        decision = _date_after(q, _DECISION_DATE_RE, dated)
        if decision is None:
            return None
        result = filing_deadline(decision_date=decision, days_after_decision=days)
        asked = [value for _, value in dated if value > decision]
        lines = [
            f"- Ngày có quyết định = {_fmt_date(decision)}",
            f"- Hạn nộp hồ sơ quyết toán = ngày thứ {days:02d} kể từ ngày có quyết định = {_fmt_date(result)}",
        ] + _premise_line(asked, result)
        return _hint(
            lines,
            _date_numbers(decision, result) | {str(days)},
            expected={str(result.day)},
            expected_label=_fmt_date(result),
            expected_name="hạn nộp hồ sơ quyết toán",
            dates={(result.day, result.month), (decision.day, decision.month)},
        )

    months = periods.months_after_year_end
    if "quyết toán" not in q or not months:
        return None
    year_end: date | None = None
    if (range_m := _RANGE_RE.search(q)) and (in_range := [v for p, v in dated if range_m.start() <= p <= range_m.end() + 25]):
        year_end = max(in_range)
    year_end = year_end or _date_after(q, _YEAR_END_RE, dated, window=30)
    if year_end is None and not _NON_CALENDAR_RE.search(q) and (year_m := _PERIOD_YEAR_RE.search(q)):
        year_end = date(int(year_m.group(1)), 12, 31)
    if year_end is None:
        return None
    result = filing_deadline(fiscal_year_end=year_end, months_after_year_end=months)
    asked = [value for _, value in dated if value > year_end]
    lines = [
        f"- Ngày kết thúc năm tài chính = {_fmt_date(year_end)}",
        f"- Hạn nộp hồ sơ quyết toán = ngày cuối cùng của tháng thứ {months:02d} kể từ ngày kết thúc năm tài chính "
        f"= {_fmt_date(result)}",
    ] + _premise_line(asked, result)
    return _hint(
        lines,
        _date_numbers(year_end, result) | {str(months)},
        expected={str(result.day)},
        expected_label=_fmt_date(result),
        expected_name="hạn nộp hồ sơ quyết toán",
        dates={(result.day, result.month), (year_end.day, year_end.month)},
    )


# ---------------------------------------------------------------------------
# 2. Loss carry-forward
# ---------------------------------------------------------------------------

_LOSS_INTENT_RE = re.compile(r"\b(?:chuyển|trừ|bù)\b", re.IGNORECASE)
_LOSS_YEAR_RES = (
    re.compile(r"(?<!chuyển\s)\blỗ\b[^.;?\d]{0,30}?\b(?:năm|kỳ\s+tính\s+thuế)\s+((?:19|20)\d{2})\b", re.IGNORECASE),
    re.compile(r"\bnăm\s+((?:19|20)\d{2})\b[^.;?\d]{0,30}?(?<!chuyển\s)\blỗ\b", re.IGNORECASE),
    # "lỗ 600 triệu năm 2024": the amount sits between the word and the year.
    re.compile(
        r"(?<!chuyển\s)\blỗ\s+(?:là\s+)?\d[\d.,]*\s*(?:tỷ|triệu|nghìn|ngàn|đồng)\s+(?:(?:trong|của|vào)\s+)?"
        r"(?:năm|kỳ\s+tính\s+thuế)\s+((?:19|20)\d{2})\b",
        re.IGNORECASE,
    ),
)
_LOSS_AMOUNT_LABEL = r"(?<!chuyển\s)(?<!bù\s)\b(?:số\s+)?lỗ(?:\s+phát\s+sinh)?"
_USED_RE = re.compile(
    r"\bđã\s+(?:chuyển|trừ|bù)(?:\s+lỗ)?(?:\s+được)?[^0-9;\n]{0,25}?"
    r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng)\b",
    re.IGNORECASE,
)
_INCOME_RE = re.compile(
    r"\bthu\s+nhập\s+(?:tính|chịu)\s+thuế(?:\s+(?:của\s+)?năm\s+((?:19|20)\d{2}))?[^0-9;\n]{0,25}?"
    r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng)\b",
    re.IGNORECASE,
)
_ASKS_YEAR_RE = re.compile(
    r"\bnăm\s+((?:19|20)\d{2})\b(?=[^.;?\d]{0,30}?\b(?:còn\s+được|có\s+được|được)\s+(?:chuyển|trừ))", re.IGNORECASE
)


def _loss_year(q: str) -> int | None:
    for regex in _LOSS_YEAR_RES:
        if m := regex.search(q):
            return int(m.group(1))
    return None


def _loss_facts(q: str) -> tuple[int | None, float | None]:
    return _loss_year(q), _extract_labeled_vnd(q, _LOSS_AMOUNT_LABEL)


def _is_loss_question(q: str, law: str) -> bool:
    return (
        bool(re.search(r"\blỗ\b", q))
        and bool(_LOSS_INTENT_RE.search(q))
        and parse_loss_carry_years(law) is not None
    )


def compute_loss_carry_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    q, law = _norm(question), _law_text(retrieved_chunks)
    if not _is_loss_question(q, law):
        return None
    max_years = parse_loss_carry_years(law)
    loss_year, loss_amount = _loss_facts(q)
    if loss_year is None:
        return None
    used_text = re.sub(r"\bnăm\s+(?:19|20)\d{2}\b", "năm", q)
    already_used = sum(a for raw, unit in _USED_RE.findall(used_text) if (a := _amount(raw, unit)) is not None)
    income_m = _INCOME_RE.search(q)
    current_income = _amount(income_m.group(2), income_m.group(3)) if income_m else None
    current_year = int(income_m.group(1)) if income_m and income_m.group(1) else None
    if current_year is None and (asks_m := _ASKS_YEAR_RE.search(q)) and int(asks_m.group(1)) > loss_year:
        current_year = int(asks_m.group(1))
    if current_year is not None and current_year <= loss_year:
        current_year = None

    first, last = loss_year + 1, loss_year + max_years
    lines = [
        f"- Năm phát sinh lỗ = {loss_year}",
        f"- Thời gian chuyển lỗ tối đa {max_years:02d} năm liên tục: từ năm {first} đến hết năm {last} "
        f"(năm cuối cùng được chuyển = {last})",
    ]
    authorized = {str(loss_year), str(first), str(last), str(max_years)}
    if loss_amount is None:
        if current_year is not None:
            authorized.add(str(current_year))
            lines.append(
                f"- Năm {current_year} đã quá năm {last}: KHÔNG còn được chuyển lỗ"
                if current_year > last
                else f"- Năm {current_year} vẫn trong thời gian chuyển lỗ (đến hết năm {last})"
            )
        return _hint(
            lines, authorized, expected={str(last)}, expected_label=str(last), expected_name="năm cuối cùng được chuyển lỗ"
        )

    result = carry_forward_loss(
        loss_year, loss_amount, already_used, current_year, current_income, max_years=max_years
    )
    authorized |= _money_numbers(loss_amount, already_used, result.remaining_before)
    lines.append(f"- Số lỗ phát sinh = {format_vnd_human(loss_amount)}")
    if already_used:
        lines.append(f"- Số lỗ đã chuyển các năm trước = {format_vnd_human(already_used)}")
    lines.append(f"- Số lỗ còn được chuyển = {format_vnd_human(result.remaining_before)}")
    expected, label, name = {str(last)}, str(last), "năm cuối cùng được chuyển lỗ"
    if result.current_year is not None:
        authorized.add(str(result.current_year))
        if result.expired:
            lines.append(
                f"- Năm {result.current_year} đã quá năm {last}: KHÔNG được chuyển tiếp; "
                f"số lỗ {format_vnd_human(result.forfeited)} không được trừ nữa"
            )
            authorized |= _money_numbers(result.forfeited)
        elif result.deductible_now is not None:
            authorized |= _money_numbers(current_income or 0.0, result.deductible_now, result.remaining_after or 0.0)
            lines.append(f"- Thu nhập tính thuế năm {result.current_year} = {format_vnd_human(current_income or 0.0)}")
            lines.append(f"- Số lỗ được trừ vào năm {result.current_year} = {format_vnd_human(result.deductible_now)}")
            if result.forfeited:
                lines.append(
                    f"- Năm {result.current_year} là năm cuối cùng: số lỗ còn lại {format_vnd_human(result.forfeited)} "
                    "không được chuyển tiếp"
                )
            else:
                lines.append(f"- Số lỗ còn lại chuyển sang năm sau = {format_vnd_human(result.remaining_after or 0.0)}")
            expected = _money_numbers(result.deductible_now) or {"0"}
            label, name = format_vnd_human(result.deductible_now), "số lỗ được trừ năm nay"
    return _hint(lines, authorized, expected=expected, expected_label=label, expected_name=name)


# ---------------------------------------------------------------------------
# 3. Late-payment interest
# ---------------------------------------------------------------------------

_LATE_INTENT_RE = re.compile(r"\b(?:chậm\s+nộp|nộp\s+chậm|nộp\s+trễ|nộp\s+muộn)\b", re.IGNORECASE)
_LATE_DAYS_RE = re.compile(
    r"\b(?:chậm|trễ|muộn)(?:\s+nộp)?(?:\s+(?:mất|tổng\s+cộng|là))?\s+(\d{1,4})\s+ngày\b"
    r"|\b(\d{1,4})\s+ngày\s+(?:chậm|trễ|muộn)",
    re.IGNORECASE,
)
_ANY_DAYS_RE = re.compile(r"(?<!thứ\s)\b(\d{1,4})\s+ngày\b", re.IGNORECASE)
_LATE_AMOUNT_LABEL = (
    r"\b(?:số\s+)?(?:tiền\s+)?thuế(?:\s+tndn)?(?:\s+(?:phải\s+nộp|còn\s+nợ|nợ|chậm\s+nộp|nộp\s+chậm|nộp\s+trễ))?"
)


def _late_facts(q: str, law: str) -> tuple[float | None, int | None, date | None, date | None]:
    amounts = _amounts(q)
    amount = amounts[0] if len(amounts) == 1 else _extract_labeled_vnd(q, _LATE_AMOUNT_LABEL)
    days_m = _LATE_DAYS_RE.search(q)
    days = int(days_m.group(1) or days_m.group(2)) if days_m else None
    if days is None and len(spans := _ANY_DAYS_RE.findall(q)) == 1:
        # A single "N ngày" in a late-payment question is the late period ("nộp chậm 90 triệu 12 ngày").
        days = int(spans[0])
    due = paid = None
    dated = [value for _, value in _dates_with_pos(q)]
    if days is None and len(dated) == 2 and dated[0] != dated[1]:
        due, paid = min(dated), max(dated)
        # The law counts from the day after the due date to the day before payment; use it only when quoted.
        if "liền kề trước" in law:
            days = late_payment_days(due, paid)
    return amount, days, due, paid


def compute_late_payment_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    q, law = _norm(question), _law_text(retrieved_chunks)
    daily_rate = parse_late_payment_daily_rate(law)
    if not _LATE_INTENT_RE.search(q) or daily_rate is None:
        return None
    amount, days, due, paid = _late_facts(q, law)
    if amount is None or days is None:
        return None
    interest = late_payment_interest(amount, days, daily_rate)
    rate_label = f"{daily_rate * 100:g}".replace(".", ",")
    lines = [f"- Số tiền thuế chậm nộp = {format_vnd_human(amount)}"]
    authorized = _money_numbers(amount, interest) | {str(days), normalize_number_token(rate_label)}
    if due and paid:
        lines.append(
            f"- Số ngày chậm nộp (từ ngày tiếp theo ngày {_fmt_date(due)} đến ngày liền kề trước ngày {_fmt_date(paid)}) = {days} ngày"
        )
        authorized |= _date_numbers(due, paid)
    else:
        lines.append(f"- Số ngày chậm nộp = {days} ngày")
    lines.append(
        f"- Tiền chậm nộp = {format_vnd_human(amount)} × {rate_label}%/ngày × {days} ngày = {format_vnd_human(interest)}"
    )
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(interest) or {"0"},
        expected_label=format_vnd_human(interest),
        expected_name="số tiền chậm nộp",
    )


# ---------------------------------------------------------------------------
# 4. Loan interest matching unpaid charter capital
# ---------------------------------------------------------------------------

_MONEY = r"(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|triệu|nghìn|ngàn|đồng)\b"
_SHORTFALL_RE = re.compile(
    r"\b(?:còn\s+thiếu|góp\s+thiếu|chưa\s+góp(?:\s+đủ)?|thiếu)(?:\s+(?:vốn|số\s+vốn))?(?:\s+điều\s+lệ)?(?:\s+là)?\s+" + _MONEY,
    re.IGNORECASE,
)
_CHARTER_RE = re.compile(r"\bvốn\s+điều\s+lệ(?:\s+(?:đăng\s+ký|cam\s+kết|phải\s+góp))?(?:\s+là)?\s+" + _MONEY, re.IGNORECASE)
_CONTRIBUTED_RE = re.compile(r"\b(?:đã|mới|thực|chỉ)\s+góp(?:\s+(?:được|đủ))?(?:\s+là)?\s+" + _MONEY, re.IGNORECASE)
_INTEREST_RE = re.compile(
    r"\b(?:tổng\s+)?(?:chi\s+phí\s+)?(?:tiền\s+)?lãi(?:\s+vay)?(?!\s+suất)"
    r"(?:\s+(?:phải\s+trả|đã\s+trả|trả|phát\s+sinh))?(?:\s+trong\s+năm)?(?:\s+là)?\s+" + _MONEY,
    re.IGNORECASE,
)
_LOAN_START_RE = re.compile(r"(?<!lãi\s)\b(?:khoản\s+vay|các\s+khoản\s+vay|vay)\b", re.IGNORECASE)
_LOAN_STOP_RE = re.compile(r"\blãi\b|\bvốn\b|\bgóp\b|\bthiếu\b|[.;?]", re.IGNORECASE)
_RATE_RE = re.compile(r"\blãi\s+suất\s+(\d+(?:[.,]\d+)?)\s*%\s*/\s*năm", re.IGNORECASE)
_MONTHS_RE = re.compile(r"\b(?:trong|thời\s+hạn|kỳ\s+hạn)\s+(\d{1,2})\s+tháng\b", re.IGNORECASE)
_FULL_YEAR_RE = re.compile(r"\b(?:cả\s+năm|trọn\s+năm|12\s+tháng|(?:trong\s+)?0?1\s+năm)\b", re.IGNORECASE)


def _loans(q: str) -> list[float]:
    m = _LOAN_START_RE.search(q)
    if m is None:
        return []
    rest = q[m.start():]
    stop = _LOAN_STOP_RE.search(rest, len(m.group(0)))
    return _amounts(rest[: stop.start()] if stop else rest)


def _interest_facts(q: str) -> tuple[float | None, list[float], float | None]:
    shortfall: float | None = None
    if m := _SHORTFALL_RE.search(q):
        shortfall = _amount(*m.groups())
    elif (charter := _CHARTER_RE.search(q)) and (paid := _CONTRIBUTED_RE.search(q)):
        total, done = _amount(*charter.groups()), _amount(*paid.groups())
        if total is not None and done is not None:
            shortfall = max(total - done, 0.0)
    loans = _loans(q)
    interest = _amount(*m.groups()) if (m := _INTEREST_RE.search(q)) else None
    if interest is None and len(loans) == 1 and (rate_m := _RATE_RE.search(q)):
        months_m = _MONTHS_RE.search(q)
        months = int(months_m.group(1)) if months_m else (12 if _FULL_YEAR_RE.search(q) else None)
        rate = parse_numeric_scalar(rate_m.group(1))
        if months and rate is not None:
            interest = round(loans[0] * rate / 100 * months / 12)
    return shortfall, loans, interest


def _is_interest_question(q: str, law: str) -> bool:
    return "lãi" in q and "vay" in q and "vốn điều lệ" in q and "vốn điều lệ" in law and "lãi" in law


def compute_charter_interest_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    q = _norm(question)
    if not _is_interest_question(q, _law_text(retrieved_chunks)):
        return None
    shortfall, loans, interest = _interest_facts(q)
    if shortfall is None or not loans or interest is None:
        return None
    result = non_deductible_loan_interest(shortfall, loans, interest)
    pct = round(result.ratio * 100, 2)
    pct_label = (f"{pct:g}").replace(".", ",")
    lines = [f"- Vốn điều lệ còn thiếu = {format_vnd_human(shortfall)}"]
    if len(loans) == 1:
        lines.append(f"- Khoản vay = {format_vnd_human(loans[0])}; lãi vay = {format_vnd_human(interest)}")
        lines.append(
            f"- Lãi vay tương ứng phần vốn điều lệ còn thiếu = {format_vnd_human(interest)} × "
            f"{format_vnd_human(min(shortfall, loans[0]))} / {format_vnd_human(loans[0])} = {format_vnd_human(result.non_deductible)}"
        )
    else:
        lines.append(
            f"- Tổng các khoản vay = {' + '.join(format_vnd_human(a) for a in loans)} = {format_vnd_human(result.total_loans)}"
        )
        lines.append(f"- Tổng lãi vay = {format_vnd_human(interest)}")
        lines.append(
            f"- Tỷ lệ = vốn còn thiếu / tổng tiền vay = {format_vnd_human(shortfall)} / {format_vnd_human(result.total_loans)}"
            f" = {pct_label}%"
        )
        lines.append(
            f"- Lãi vay không được trừ = {pct_label}% × {format_vnd_human(interest)} = {format_vnd_human(result.non_deductible)}"
        )
    deductible = interest - result.non_deductible
    lines.append(f"- Lãi vay còn lại được trừ (nếu đủ điều kiện khác) = {format_vnd_human(deductible)}")
    authorized = _money_numbers(shortfall, *loans, result.total_loans, interest, result.non_deductible, deductible)
    authorized |= {normalize_number_token(str(pct)), str(len(loans))}
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(result.non_deductible) or {"0"},
        expected_label=format_vnd_human(result.non_deductible),
        expected_name="phần lãi vay không được trừ",
    )


# ---------------------------------------------------------------------------
# 5. Revenue-based reduction of the CIT payable (stated tax amount)
# ---------------------------------------------------------------------------

_REDUCTION_INTENT_RE = re.compile(r"\b(?:được\s+giảm|giảm\s+thuế)\b", re.IGNORECASE)
_TAX_AMOUNT_LABEL = r"\b(?:số\s+)?thuế\s+(?:tndn|thu\s+nhập\s+doanh\s+nghiệp)(?:\s+(?:phải\s+nộp|tính\s+được|phát\s+sinh))?"
_REVENUE_LABEL = r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?"


def _reduction_rule(q: str, law: str) -> RevenueReduction | None:
    """The reduction clause in the retrieved law, when the question asks about a reduction."""
    rule = parse_revenue_reduction(law)
    if rule is None:
        return None
    asks = bool(_REDUCTION_INTENT_RE.search(q)) or any(
        parse_numeric_scalar(m.group(1).replace(",", ".")) == rule.rate_pct for m in REDUCTION_PERCENT_RE.finditer(q)
    )
    return rule if asks else None


def _tax_year(q: str, rule: RevenueReduction) -> int | None:
    """The tax year asked about: one the rule covers when the question names it, else the earliest named."""
    years = {int(y) for y in _YEAR_RE.findall(q)}
    if not years:
        return None
    covered = years & rule.tax_years
    return min(covered) if covered else min(years)


def _years_label(rule: RevenueReduction) -> str:
    return ", ".join(str(y) for y in sorted(rule.tax_years))


def compute_reduction_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    q = _norm(question)
    rule = _reduction_rule(q, _law_text(retrieved_chunks))
    if rule is None:
        return None
    revenue = _extract_labeled_vnd(q, _REVENUE_LABEL)
    tax_before = _extract_labeled_vnd(q, _TAX_AMOUNT_LABEL)
    if revenue is None:
        return None
    tax_year = _tax_year(q, rule)
    pct, limit_label, years_label = f"{rule.rate_pct:g}", format_vnd_human(rule.revenue_limit), _years_label(rule)
    not_eligible = f"doanh thu vượt {limit_label} hoặc kỳ tính thuế không thuộc năm {years_label}"
    lines = [f"- Tổng doanh thu năm = {format_vnd_human(revenue)} (điều kiện: không quá {limit_label})"]
    authorized = _money_numbers(revenue, rule.revenue_limit) | {pct} | {str(y) for y in rule.tax_years}
    if tax_year is not None:
        authorized.add(str(tax_year))
    if tax_before is None:
        eligible = rule.applies(revenue, tax_year)
        lines.append(
            f"- Kết quả: ĐỦ điều kiện về doanh thu để được giảm {pct}% số thuế TNDN phải nộp kỳ tính thuế năm {years_label}"
            if eligible
            else f"- Kết quả: KHÔNG đủ điều kiện giảm {pct}% ({not_eligible})"
        )
        return _hint(lines, authorized)
    result = rule.reduce(tax_before, revenue, tax_year)
    authorized |= _money_numbers(tax_before, result.reduction, result.tax_after) | {f"{100 - rule.rate_pct:g}"}
    lines.append(f"- Số thuế TNDN trước giảm = {format_vnd_human(tax_before)}")
    if result.eligible:
        lines.append(f"- Số thuế được giảm {pct}% = {format_vnd_human(result.reduction)}")
        lines.append(f"- Số thuế TNDN phải nộp sau giảm = {format_vnd_human(result.tax_after)}")
    else:
        lines.append(
            f"- KHÔNG đủ điều kiện giảm {pct}% ({not_eligible}): "
            f"số thuế phải nộp giữ nguyên {format_vnd_human(result.tax_after)}"
        )
    return _hint(
        lines,
        authorized,
        expected=_money_numbers(result.tax_after) or {"0"},
        expected_label=format_vnd_human(result.tax_after),
        expected_name="số thuế TNDN phải nộp sau giảm",
    )


# ---------------------------------------------------------------------------
# Entry points used by the generator
# ---------------------------------------------------------------------------

_FORMULA_HINTS = (
    compute_filing_deadline_hint,
    compute_late_payment_hint,
    compute_charter_interest_hint,
    compute_reduction_hint,
    compute_loss_carry_hint,
)


def compute_formula_hint(question: str, retrieved_chunks: list) -> CitCalcHint | None:
    """The first formula whose facts are all in the question and whose rule is in the retrieved law."""
    for compute in _FORMULA_HINTS:
        if hint := compute(question, retrieved_chunks):
            return hint
    return None


def _ask(facts: list[str], topic: str) -> MissingFacts:
    return MissingFacts(
        tuple(facts), f"Để tính {topic}, vui lòng cho biết thêm: " + ", ".join(facts) + "."
    )


def detect_missing_formula_facts(question: str, retrieved_chunks: list) -> MissingFacts | None:
    """A question that asks for its own figure under one of the formulas but leaves out a needed fact.

    Only questions that already give some of their own figures count: a question about the rule itself
    ("tiền chậm nộp tính thế nào?") is answered from the law, not asked back.
    """
    q, law = _norm(question), _law_text(retrieved_chunks)
    if not _ASKS_FIGURE_RE.search(q):
        return None

    if _LATE_INTENT_RE.search(q) and parse_late_payment_daily_rate(law) is not None and "tiền chậm nộp" in q:
        amount, days, due, paid = _late_facts(q, law)
        if (amount is not None) != (days is not None or due is not None):
            missing = []
            if amount is None:
                missing.append("số tiền thuế chậm nộp")
            if days is None and due is None:
                missing.append("số ngày chậm nộp (hoặc ngày hết hạn nộp và ngày đã nộp)")
            return _ask(missing, "tiền chậm nộp")

    if _is_interest_question(q, law) and _amounts(q):
        shortfall, loans, interest = _interest_facts(q)
        missing = []
        if shortfall is None:
            missing.append("số vốn điều lệ còn thiếu (hoặc vốn điều lệ đăng ký và số đã góp)")
        if not loans:
            missing.append("số tiền từng khoản vay")
        if interest is None:
            missing.append("tổng số lãi vay phát sinh (hoặc lãi suất và thời gian vay)")
        if missing:
            return _ask(missing, "phần lãi vay không được trừ")

    if (rule := _reduction_rule(q, law)) and _extract_labeled_vnd(q, _TAX_AMOUNT_LABEL) is not None:
        if _extract_labeled_vnd(q, _REVENUE_LABEL) is None:
            return _ask(
                [f"tổng doanh thu năm của kỳ tính thuế (năm {_years_label(rule)})"],
                f"số thuế TNDN được giảm {rule.rate_pct:g}%",
            )

    if _is_loss_question(q, law):
        loss_year, loss_amount = _loss_facts(q)
        asks_loss_carry = bool(re.search(r"\b(?:được\s+chuyển|chuyển\s+lỗ|còn\s+lại|tối\s+đa|đến\s+năm)\b", q))
        asks_tax_payable = bool(re.search(r"\bthuế\s+(?:tndn\s+)?phải\s+nộp\b", q))
        if asks_loss_carry and not asks_tax_payable:
            if loss_year is None and (loss_amount is not None or _amounts(q)):
                return _ask(["năm phát sinh lỗ"], "số lỗ được chuyển")
            if loss_year is not None and loss_amount is None and re.search(r"\b(?:bao\s+nhiêu|còn\s+lại|số\s+lỗ\s+được)\b", q) and _amounts(q):
                return _ask(["số lỗ phát sinh"], "số lỗ được chuyển")
    return None
