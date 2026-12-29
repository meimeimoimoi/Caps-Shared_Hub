"""Replay filtered user turns into an annual CIT case. No process-wide conversation cache."""
from dataclasses import dataclass, field, replace
from functools import lru_cache
import json
import logging
import time
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, create_model

from app.config import settings
from app.schemas.ai_results import QueryIntent
from app.core.cit_math import NUMBER_TOKEN_RE, format_vnd_human, parse_numeric_scalar
from app.core.legal_refs import extract_document_numbers
from app.core.ollama_tools import invoke_ollama_structured
from app.modules.rag.calculation.cit_calculator import EXPLICIT_CIT_RATE_RE, conflicting_expense
from app.modules.rag.generation.prompts import CIT_TURN_PROMPT
from app.modules.rag.query.period_parser import extract_unique_period_from_question, parse_tax_period
from app.modules.rag.query.tax_intent import directly_negated, normalize_terms, taxes_in
from app.modules.rag.tools.dispatcher import (
    _DISPATCHER_MONEY_RE, _DISPATCHER_UNIT_SCALE, _PERCENT_VALUE_RE,
)

logger = logging.getLogger(__name__)


class Absence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fields: list[Literal["expenses", "other", "loss"]]
    quote: str


class ClassifiedAbsence(Absence):
    meaning: Literal["unknown", "absent"]
    negation: str


class Turn(BaseModel):
    sector: str = ""
    model_config = ConfigDict(extra="forbid")
    action: Literal["new", "continue", "scenario", "previous", "restore", "revenue", "taxable", "complex", "deemed", "resume", "other"]
    labels: list[Literal["revenue", "expenses", "taxable", "unknown", "other", "loss"]]
    absences: tuple[Absence, ...] = ()


class ClassifiedTurn(Turn):
    percentages: list[Literal["cit_rate", "other", "uncertain"]]
    absences: tuple[ClassifiedAbsence, ...]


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
        schema, deadline=deadline, timeout_seconds=settings.OLLAMA_TIMEOUT_SECONDS,
    )
    turns = []
    for key, item in items.items():
        turn = getattr(data, key)
        if turn.action not in ("complex", "other", "deemed") and conflicting_expense(item["message"]):
            # An explicit contradiction invalidates the simple path even when the model missed it.
            turn = turn.model_copy(update={"action": "complex"})
        turns.append(turn)
    return turns


@dataclass(frozen=True)
class UserEvidence:
    turn: int
    quote: str
    status: Literal["stated", "ambiguous", "assumed", "scenario"]
    confirmed_at: int | None = None


@dataclass
class CitCase:
    clarification: str | None = None
    pending_rate: bool = False
    continued: bool = False
    year: int | None = None
    revenue: float | None = None
    taxable: float | None = None
    expenses: float | None = None
    rate: float | None = None
    unknown: float | None = None
    other: float | None = None
    loss: float | None = None
    evidence: dict[str, UserEvidence] = field(default_factory=dict, repr=False)
    scenario: bool = False
    started_at: int = 0

    def record(self, name: str, value: float, index: int, quote: str) -> None:
        status = "scenario" if self.scenario else "stated"
        if name == "unknown":
            status = "ambiguous"
        elif name == "rate":
            status = "assumed"
        setattr(self, name, value)
        self.evidence[name] = UserEvidence(index, quote, status)

    @property
    def pending(self) -> str | None:
        if self.pending_rate:
            return "rate"
        if self.unknown is not None:
            return "income_type"
        if self.taxable is None:
            if self.revenue is None:
                return "base"
            if self.expenses is None:
                return "expenses"
        if self.rate is None and self.revenue is None:
            return "rate"
        return None

    def missing(self) -> str | None:
        if self.clarification:
            return self.clarification
        if self.pending_rate:
            return "Bạn muốn dùng thuế suất TNDN nào cho phép tính này?"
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


def _apply_rate(case: CitCase, text: str, turn: Turn, index: int) -> None:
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
            if not (case.continued and text.strip(" .?!") == match[0] and case.pending == "rate"):
                case.pending_rate = True
                continue
        if roles and roles[i] == "other":
            raise ValueError("Conflicting rate role")
        selected.append(match)
    if selected:
        rate = float(selected[0][1].replace(",", "."))
        if len(selected) != 1 or not 0 < rate <= 100:
            raise ValueError("Ambiguous rate")
        case.record("rate", rate, index, selected[0][0])
        case.pending_rate = False


def _is_negative(quote: str) -> bool:
    words = set(quote.split())
    return bool(words & {"không", "chẳng", "zero", "no", "none"})


def _verified_absence(quote: str, absence: Absence) -> bool:
    if not quote or NUMBER_TOKEN_RE.search(quote):
        return False
    if not isinstance(absence, ClassifiedAbsence):
        return _is_negative(quote)
    negation = " ".join(normalize_terms(absence.negation).lower().split())
    # Qwen sometimes labels unavailable records as zero. Accept only a
    # direct assertion of absence, never an arbitrary negative span.
    return (
        absence.meaning == "absent" and bool(negation)
        and quote.startswith(negation + " ") and _is_negative(negation)
    )


def _supports_absence(kind: str, quote: str) -> bool:
    # A quote must identify the same adjustment. Never infer zero from silence.
    concepts = {
        "other": ("thu nhập", "khoản thu", "nguồn thu", "income"),
        "loss": ("lỗ", "loss"),
        "expenses": ("chi phí", "khoản chi", "expense"),
    }
    # Coordinated subjects may share a single negation.
    for subject in concepts[kind]:
        if directly_negated(quote, subject):
            return True
        if f" và {subject}" in quote:
            first = quote.split(f" và {subject}", 1)[0]
            return any(directly_negated(first, term) for terms in concepts.values() for term in terms)
    return False


def _apply(case: CitCase, line: str, turn: Turn, index: int) -> None:
    text = " ".join(normalize_terms(line).lower().split())
    if taxes_in(line) - {"TNDN"} or extract_document_numbers(line) or conflicting_expense(text):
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
        case.record("year", period[0].year, index, str(period[0].year))
    _apply_rate(case, text, turn, index)
    matches = list(_DISPATCHER_MONEY_RE.finditer(text))
    if matches and len(matches) != len(turn.labels):
        raise ValueError("Unmatched monetary evidence")
    if case.unknown is not None and turn.action in ("revenue", "taxable") and not _is_negative(text.split(",")[0]):
        if not matches or turn.action not in turn.labels:
            setattr(case, turn.action, case.unknown)
            case.evidence[turn.action] = replace(
                case.evidence["unknown"], confirmed_at=index,
                status="scenario" if case.scenario else "stated",
            )
        del case.evidence["unknown"]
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
        if (_DISPATCHER_MONEY_RE.fullmatch(text.strip(" .?!")) and case.pending == "expenses"):
            kind = "expenses"
        if kind in seen:
            raise ValueError("Multiple amounts for the same field")
        seen.add(kind)
        amount = parse_numeric_scalar(match[1]) * _DISPATCHER_UNIT_SCALE[match[2].lower()]
        if not amount.is_integer() or amount > 2**53:
            raise ValueError("Unsupported VND amount")
        case.record(kind, amount, index, match[0])
        offset = match.end()
    for absence in turn.absences:
        quote = " ".join(normalize_terms(absence.quote).lower().split())
        if quote not in text or not _verified_absence(quote, absence):
            continue
        for kind in absence.fields:
            if not _supports_absence(kind, quote):
                continue
            if kind in seen:
                if getattr(case, kind) != 0:
                    raise ValueError("Conflicting amount and absence")
                continue
            case.record(kind, 0, index, quote)
    if case.taxable is not None and any((case.expenses is not None, case.other, case.loss)):
        raise ValueError("Cannot infer whether adjustments are already included")


def replay(lines: list[str], turns: list[Turn]) -> CitCase | None:
    case = None
    scenarios: list[CitCase] = []
    suspended = None
    for index, (line, turn) in enumerate(zip(lines, turns, strict=True), start=1):
        # Short numeric replies have no reliable semantic labels in small models.
        if case is not None:
            value = line.lower().strip(" .?!")
            if _DISPATCHER_MONEY_RE.fullmatch(value):
                turn = Turn(action="continue", labels=["unknown"])
            elif parse_tax_period(value) or _PERCENT_VALUE_RE.fullmatch(value.removeprefix("thuế suất ")):
                turn = Turn(action="continue", labels=[])
        if turn.action in ("other", "complex", "deemed"):
            if turn.action == "other" and case is not None:
                suspended = (case, scenarios)
            elif turn.action != "other":
                suspended = None
            scenarios = []
            case = None
            continue
        if turn.action == "resume" and suspended:
            case, scenarios = suspended
            suspended = None
        if turn.action == "new":
            suspended = None
            scenarios.clear()
            case = CitCase(started_at=index)
        if case is None:
            continue
        case.continued = turn.action != "new"
        if turn.action == "scenario":
            scenarios.append(replace(case, evidence=case.evidence.copy()))
            case.scenario = True
        if turn.action in ("previous", "restore"):
            if not scenarios:
                case.clarification = "Không tìm thấy kịch bản trước trong lịch sử hiện có. Bạn muốn dùng lại dữ kiện nào?"
            elif turn.action == "previous":
                case = scenarios.pop()
            else:
                case = scenarios[0]
                scenarios.clear()
            case.continued = True
            continue
        case.clarification = None
        _apply(case, line, turn, index)
    return case


def extract_case(question: str, history: list, deadline: float) -> CitCase | QueryIntent | None:
    """Replay simple annual cases and pass specialist intent on to the document path."""
    if settings.CIT_CONVERSATION_MODE == "off":
        return None
    user_turns = [turn for turn in history if turn.role == "user"]
    lines = [turn.content for turn in user_turns]
    # A repeated answer can confirm a pending field. Only deduplicate the
    # original question embedded in a clarification request.
    parts = question.split("\nClarification:")
    if len(parts) > 1 and lines and lines[-1] == parts[0].strip():
        parts = parts[1:]
    lines.extend(part.strip() for part in parts if part.strip())
    offset = max(0, len(lines) - settings.CIT_HISTORY_MAX_TURNS)
    lines = lines[offset:]
    if not question or sum(map(len, lines)) > settings.CIT_HISTORY_MAX_CHARS or not any(_DISPATCHER_MONEY_RE.search(s) for s in lines):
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
    if settings.CIT_CONVERSATION_MODE == "active" and turns and turns[-1].action in ("complex", "deemed"):
        return QueryIntent(goal=turns[-1].action, sector=turns[-1].sector, missing="none", tax_item="none",
                           treatment="none", employee=False)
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
    if case.started_at:
        case.started_at += offset
    return case
