"""Replay filtered user turns into an annual CIT case. No process-wide conversation cache."""
from dataclasses import dataclass, replace
from functools import lru_cache
import json
import logging
import time
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, create_model

from app.config import settings
from app.core.cit_math import NUMBER_TOKEN_RE, format_vnd_human, parse_numeric_scalar
from app.core.legal_refs import extract_document_numbers
from app.core.ollama_tools import invoke_ollama_structured
from app.modules.rag.calculation.cit_calculator import EXPLICIT_CIT_RATE_RE, _AMBIGUOUS_CALC_MARKERS
from app.modules.rag.generation.prompts import CIT_TURN_PROMPT
from app.modules.rag.query.period_parser import extract_unique_period_from_question, parse_tax_period
from app.modules.rag.query.tax_intent import normalize_terms, taxes_in
from app.modules.rag.tools.dispatcher import (
    _DISPATCHER_MONEY_RE, _DISPATCHER_UNIT_SCALE, _PERCENT_VALUE_RE,
)

logger = logging.getLogger(__name__)


class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["new", "continue", "scenario", "restore", "revenue", "taxable", "other"]
    labels: list[Literal["revenue", "expenses", "taxable", "unknown", "other", "loss"]]


class ClassifiedTurn(Turn):
    percentages: list[Literal["cit_rate", "other", "uncertain"]]




@lru_cache(maxsize=12)
def _schema(size: int):
    return create_model("Transcript", **{f"turn{i}": (ClassifiedTurn, ...) for i in range(size)})


def classify(lines: list[str], deadline: float) -> list[Turn]:
    items = {f"turn{i}": {"message": line, "amounts": [m[0] for m in _DISPATCHER_MONEY_RE.finditer(line)],
                          "percentages": _PERCENT_VALUE_RE.findall(line)}
             for i, line in enumerate(lines)}
    schema = _schema(len(items))
    data = invoke_ollama_structured(
        [{"role": "system", "content": CIT_TURN_PROMPT},
         {"role": "user", "content": json.dumps(items, ensure_ascii=False)}],
        schema, deadline=deadline,
    )
    return [getattr(data, key) for key in items]


@dataclass
class CitCase:
    clarification: str | None = None
    continued: bool = False
    year: int | None = None
    revenue: float | None = None
    taxable: float | None = None
    expenses: float | None = None
    rate: float | None = None
    unknown: float | None = None
    other: float | None = None
    loss: float | None = None

    def missing(self) -> str | None:
        if self.clarification:
            return self.clarification
        if self.unknown is not None:
            amount = format_vnd_human(self.unknown)
            if self.continued:
                return (f"Chưa thể tính số tiền phải nộp vì chưa rõ khoản {amount}. "
                        "Nếu đây là doanh thu, bạn cho biết thêm chi phí được trừ. "
                        "Nếu đây là thu nhập tính thuế, bạn xác nhận giúp mình.")
            return f"{amount} là doanh thu hay thu nhập tính thuế của doanh nghiệp?"
        if self.taxable is None:
            if self.revenue is None:
                return "Bạn cho biết doanh thu hoặc thu nhập tính thuế của doanh nghiệp trong kỳ?"
            if self.expenses is None:
                return "Chi phí được trừ trong kỳ là bao nhiêu? Nếu không phát sinh, bạn có thể ghi 0 đồng."
        return None

    def summary(self) -> str:
        values = [f"{label} {format_vnd_human(value)}" for label, value in (
            ("doanh thu", self.revenue), ("chi phí được trừ", self.expenses),
            ("thu nhập tính thuế", self.taxable), ("thu nhập khác", self.other),
            ("lỗ kết chuyển", self.loss),
        ) if value is not None]
        if self.rate is not None:
            values.append(f"thuế suất giả định {self.rate:g}%")
        return "Tính thuế TNDN với " + ", ".join(values)


class SpecializedCase(ValueError):
    """Needs an existing specialist calculator or document workflow."""


class ExtractionUnavailable(Exception):
    """The model did not produce a valid transcript."""


def _apply_rate(case: CitCase, text: str, turn: Turn) -> None:
    rates = list(_PERCENT_VALUE_RE.finditer(text))
    roles = turn.percentages if isinstance(turn, ClassifiedTurn) else None
    if not rates:
        return
    if roles is not None and len(roles) != len(rates):
        raise ValueError("Unmatched percentage evidence")
    stated = {match.start(1) for match in EXPLICIT_CIT_RATE_RE.finditer(text)}
    selected = []
    for i, match in enumerate(rates):
        explicit = match.start(1) in stated
        if not explicit:
            if roles and roles[i] == "other":
                continue
            if not (case.continued and text == match[0] and not case.missing() and case.rate is None):
                case.clarification = "Tỷ lệ nào là thuế suất TNDN áp dụng cho phép tính này?"
                continue
        if roles and roles[i] == "other":
            raise ValueError("Conflicting rate role")
        selected.append(float(match[1].replace(",", ".")))
    if selected:
        if len(selected) != 1 or not 0 < selected[0] <= 100:
            raise ValueError("Ambiguous rate")
        case.rate = selected[0]
        case.clarification = None


def _apply(case: CitCase, line: str, turn: Turn) -> None:
    text = " ".join(normalize_terms(line).lower().split())
    if (taxes_in(line) - {"TNDN"} or extract_document_numbers(line)
            or any(marker in text for marker in _AMBIGUOUS_CALC_MARKERS if marker != "thu nhập khác")
            or any(marker in text for marker in ("giảm thuế", "miễn thuế", "ưu đãi", "giảm trừ", "chậm nộp"))):
        raise SpecializedCase("Requires specialized tax workflow")
    period = parse_tax_period(text) or extract_unique_period_from_question(text)
    # Never silently ignore unparsed amounts or multiple years.
    residual = _PERCENT_VALUE_RE.sub(" ", _DISPATCHER_MONEY_RE.sub(" ", text))
    remaining = set(NUMBER_TOKEN_RE.findall(residual))
    if len(remaining) > 1 and all(parse_tax_period(token) for token in remaining):
        raise SpecializedCase("Multiple periods")
    if remaining and (not period or remaining != {str(period[0].year)}):
        raise ValueError("Unsupported numeric facts")
    if period:
        if period != parse_tax_period(str(period[0].year)):
            raise SpecializedCase("Not an annual case")
        case.year = period[0].year
    _apply_rate(case, text, turn)
    matches = list(_DISPATCHER_MONEY_RE.finditer(text))
    if matches and len(matches) != len(turn.labels):
        raise ValueError("Unmatched monetary evidence")
    if case.unknown is not None and turn.action in ("revenue", "taxable") and not text.startswith(("không", "chưa")):
        if not matches or turn.action not in turn.labels:
            setattr(case, turn.action, case.unknown)
        case.unknown = None
    seen = set()
    offset = 0
    for match, label in zip(matches, turn.labels):
        prefix = text[offset:match.start()].strip()
        if prefix.endswith(("-", "−")):
            raise ValueError("Negative amount")
        kind = label
        # Contradictory evidence requires clarification, never silent relabelling.
        if (label in ("taxable", "revenue") and "thu nhập" in prefix
                and "tính thuế" not in prefix and "doanh thu" not in prefix):
            # Preserve the amount without accepting an unsupported tax base.
            kind = "unknown"
        if ((label == "revenue" and "chi phí" in prefix and "doanh thu" not in prefix)
                or (label == "expenses" and "doanh thu" in prefix and "chi phí" not in prefix)):
            raise ValueError("Conflicting amount role")
        if (_DISPATCHER_MONEY_RE.fullmatch(text.strip(" .?!")) and case.revenue is not None
                and case.expenses is None and case.taxable is None):
            kind = "expenses"
        if kind in seen:
            raise ValueError("Multiple amounts for the same field")
        seen.add(kind)
        amount = parse_numeric_scalar(match[1]) * _DISPATCHER_UNIT_SCALE[match[2].lower()]
        if not amount.is_integer() or amount > 2**53:
            raise ValueError("Unsupported VND amount")
        setattr(case, kind, amount)
        offset = match.end()
    # Explicit negatives are distinct from omitted adjustments.
    if "không có thu nhập khác" in text and "other" not in seen:
        case.other = 0
    if ("không có lỗ kết chuyển" in text or "không có thu nhập khác và lỗ kết chuyển" in text) and "loss" not in seen:
        case.loss = 0
    if case.taxable is not None and any((case.expenses is not None, case.other, case.loss)):
        raise ValueError("Cannot infer whether adjustments are already included")


def replay(lines: list[str], turns: list[Turn]) -> CitCase | None:
    case = original = None
    for line, turn in zip(lines, turns, strict=True):
        # Short numeric replies have no reliable semantic labels in small models.
        if case is not None:
            value = line.lower().strip(" .?!")
            if _DISPATCHER_MONEY_RE.fullmatch(value):
                turn = Turn(action="continue", labels=["unknown"])
            elif parse_tax_period(value) or _PERCENT_VALUE_RE.fullmatch(value.removeprefix("thuế suất ")):
                turn = Turn(action="continue", labels=[])
        if turn.action == "other":
            case = original = None
            continue
        if turn.action == "new":
            case, original = CitCase(), None
        if case is None:
            continue
        case.continued = turn.action != "new"
        if turn.action == "scenario" and original is None:
            original = replace(case)
        if turn.action == "restore":
            case, original = original, None
            if case is None:
                continue
            case.continued = True
        _apply(case, line, turn)
    return case


def extract_case(question: str, history: list, deadline: float) -> CitCase | None:
    """Restrict the structured path to single-year, simple payable calculations."""
    if settings.CIT_CONVERSATION_MODE == "off":
        return None
    lines = [turn.content for turn in history if turn.role == "user"]
    for line in question.split("\nClarification:"):
        if line.strip() and (not lines or lines[-1] != line.strip()):
            lines.append(line.strip())
    lines = lines[-12:]
    if not question or sum(map(len, lines)) > 4200 or not any(_DISPATCHER_MONEY_RE.search(s) for s in lines):
        return None
    if extract_document_numbers(question) or taxes_in(question) - {"TNDN"}:
        return None
    start = time.monotonic()
    try:
        turns = classify(lines, deadline)
    except (ValueError, httpx.HTTPError, TimeoutError) as exc:
        if time.monotonic() >= deadline:
            raise TimeoutError("CIT classification exceeded request deadline") from exc
        logger.warning("CIT classification unavailable (%s)", type(exc).__name__)
        if settings.CIT_CONVERSATION_MODE == "active":
            raise ExtractionUnavailable() from exc
        return None
    try:
        case = replay(lines, turns)
    except SpecializedCase:
        return None
    except ValueError:
        case = CitCase(clarification="Bạn xác nhận lại từng khoản tiền, đơn vị và thuế suất TNDN để mình tính chính xác nhé?")
    logger.info("CIT mode=%s selected=%s turns=%d latency_ms=%d", settings.CIT_CONVERSATION_MODE,
                case is not None, len(lines), (time.monotonic() - start) * 1000)
    if settings.CIT_CONVERSATION_MODE != "active" or not case:
        return None
    if not case.clarification and all(value is None for value in (case.unknown, case.taxable, case.revenue, case.expenses)):
        return None
    return case
