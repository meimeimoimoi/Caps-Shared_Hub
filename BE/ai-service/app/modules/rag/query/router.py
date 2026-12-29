from datetime import date
import re
import time

import httpx

from app.config import settings
from app.core.ai_response import parse_ai_response
from app.core.concurrency import get_request_deadline
from app.core.models import invoke_chat_ollama, llm_model, scope_llm_model
from app.core.ollama_tools import invoke_ollama_structured
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.query.period_parser import (
    _HISTORICAL_YEAR_CONTEXT_RE,
    extract_clarification_suffix,
    extract_unique_period_from_question,
    format_period_label,
    is_multi_year_period,
    is_subperiod_of,
    parse_tax_period,
)
from app.modules.rag.generation.prompts import INTENT_INSTRUCTIONS, build_scope_prompt
from app.modules.rag.query.tax_intent import normalize_terms, taxes_in
from app.schemas.ai_results import ClassifiedIntent, QueryIntent, ScopeAnalysis, TaxFacets
from app.schemas.answers import INVESTMENT_INCENTIVE_OUT_OF_SCOPE_ANSWER

# Constrain the existing scope call, excluding server-owned fields.
_scope_format = ScopeAnalysis.model_json_schema()
_scope_format["properties"]["domain"] = _scope_format["properties"]["domain"]["anyOf"][0]
for key in ("facets", "is_cit", "out_of_scope_msg", "used_default_period"):
    del _scope_format["properties"][key]
_scope_format["properties"]["intent"] = ClassifiedIntent.model_json_schema()
_scope_format["required"] = list(_scope_format["properties"])
scope_llm_model = scope_llm_model.bind(format=_scope_format)

_cross_format = {
    **_scope_format,
    "properties": {"facets": TaxFacets.model_json_schema(), **_scope_format["properties"]},
    "required": ["facets", *_scope_format["required"]],
}
_cross_model = scope_llm_model.bind(format=_cross_format)

# Snapshot original model references so unit tests patching router.llm_model or router.scope_llm_model remain compatible.
_ORIG_LLM_MODEL = llm_model
_ORIG_LLM_INVOKE = llm_model.invoke
_ORIG_SCOPE_LLM_MODEL = scope_llm_model
_ORIG_SCOPE_LLM_INVOKE = scope_llm_model.invoke

_NON_CIT_KEYWORDS = (
    "giảm trừ gia cảnh",
    "người phụ thuộc",
    "thuế tncn",
    "thu nhập cá nhân",
    "biểu thuế lũy tiến",
    "thu nhập vãng lai",
    "hộ kinh doanh",
    "cá nhân kinh doanh",
    "thuế khoán",
    "thuế gtgt",
    "thuế giá trị gia tăng",
    "hoàn thuế gtgt",
    "khấu trừ thuế gtgt",
    "lệ phí môn bài",
    "thuế môn bài",
    "lệ phí trước bạ",
)
_EXPLICIT_CIT_TAX_KEYWORDS = (
    "tndn",
    "thu nhập doanh nghiệp",
    "cit",
    "chi phí được trừ",
    "chi phí không được trừ",
    "chi phí hợp lý",
    "khấu hao",
    "chuyển lỗ",
    "quyết toán thuế",
)
_INVESTMENT_PROJECT_CONTEXT_KEYWORDS = (
    "đầu tư",
    "dự án",
    "địa bàn",
    "khu kinh tế",
    "khu công nghệ cao",
    "khu công nghiệp",
)
_INCENTIVE_INTENT_KEYWORDS = (
    "ưu đãi",
    "miễn thuế",
    "giảm thuế",
    "miễn giảm",
    "thời gian miễn",
    "thời gian giảm",
)
_PROMPT_LEAK_MARKERS = (
    "kỳ thuế do người dùng cung cấp",
    "kỳ thuế đi kèm",
    "user_tax_period",
    "period_start",
    "period_end",
)
_VI_ACCENT_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.IGNORECASE,
)
_ATTACHMENT_REF_KEYWORDS = (
    "tai lieu dinh kem",
    "hoa don dinh kem",
    "file dinh kem",
    "dinh kem",
)
_REDUCTION_PCT_RE = re.compile(r"\bgiam\s+\d+(?:[.,]\d+)?\s*%")
_DOC_NUMBER_SPAN_RE = re.compile(
    r"(?<!thang )(?<!quy )(?<![\d/])\d{1,4}/(?:19|20)\d{2}(?:/[\w\-]+)?",
    re.IGNORECASE,
)
_FOUR_DIGIT_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")


def _investment_refusal() -> ScopeAnalysis:
    return ScopeAnalysis(
        is_cit=False, period_start=None, period_end=None, needs_clarification=False,
        out_of_scope_msg=INVESTMENT_INCENTIVE_OUT_OF_SCOPE_ANSWER,
    )


def _sanitize_clarification_msg(msg: str | None) -> str | None:
    if not msg:
        return None
    cleaned = " ".join(msg.strip().split())
    if not cleaned or cleaned.lower() in ("null", "none", "..."):
        return None
    if any(marker in cleaned.lower() for marker in _PROMPT_LEAK_MARKERS):
        return None
    return cleaned


def _resolve_clarification_period(clarification_suffix: str | None) -> tuple[date, date] | None:
    """Extract an unambiguous tax period from the appended Clarification suffix, if present."""
    clarification_period = parse_tax_period(clarification_suffix)
    if clarification_period is None and clarification_suffix:
        for line in reversed(clarification_suffix.splitlines()):
            if clarification_period := parse_tax_period(line):
                break
    if clarification_period is None and clarification_suffix:
        clarification_period = extract_unique_period_from_question(clarification_suffix)
    if clarification_period is None and clarification_suffix:
        # The user is answering the period question, so one lone year is the period ("kỳ thuế 2025", "2025 ạ").
        years = set(re.findall(r"\b(\d{4})\b", clarification_suffix))
        if len(years) == 1:
            clarification_period = parse_tax_period(years.pop())
    return clarification_period


def _try_fast_in_scope(
    question: str,
    user_tax_period: str | None = None,
    default_tax_period: str | None = None,
) -> ScopeAnalysis | None:
    """Bypass the ScopeRouter LLM call for unambiguous accented CIT questions with a resolved period."""
    if not settings.SCOPE_ROUTER_FAST_PATH_ENABLED:
        return None
    if not question or not question.strip():
        return None
    # A reference to another tax requires a semantic scope decision unless
    # already resolved as an explicit CIT treatment by the caller.
    if taxes_in(question) - {"TNDN"}:
        return None
    if "?" not in question:
        return None

    clarification_suffix = extract_clarification_suffix(question)
    question_only = (
        question[: question.lower().rfind("clarification:")].strip()
        if clarification_suffix
        else question
    )
    if not _VI_ACCENT_RE.search(question_only):
        return None

    lowered_q = " ".join(question.lower().split())
    if not any(
        re.search(rf"\b{re.escape(kw)}\b", lowered_q)
        for kw in _EXPLICIT_CIT_TAX_KEYWORDS
    ):
        return None

    normalized = " ".join(strip_vietnamese_accents(question).lower().split())
    excluded_keywords = (
        *_NON_CIT_KEYWORDS,
        *_INVESTMENT_PROJECT_CONTEXT_KEYWORDS,
        *_INCENTIVE_INTENT_KEYWORDS,
        *_ATTACHMENT_REF_KEYWORDS,
    )
    if any(strip_vietnamese_accents(kw) in normalized for kw in excluded_keywords):
        return None
    if _REDUCTION_PCT_RE.search(normalized):
        return None

    explicit_period = parse_tax_period(user_tax_period)
    clarification_period = _resolve_clarification_period(clarification_suffix)
    question_period = extract_unique_period_from_question(question_only)

    ascii_q_only = strip_vietnamese_accents(question_only)
    cleaned_years_text = _HISTORICAL_YEAR_CONTEXT_RE.sub(
        " ", _DOC_NUMBER_SPAN_RE.sub(" ", ascii_q_only)
    )
    distinct_years = {int(y) for y in _FOUR_DIGIT_YEAR_RE.findall(cleaned_years_text)}
    if len(distinct_years) >= 2 and (
        question_period is None
        or any(
            year < question_period[0].year or year > question_period[1].year
            for year in distinct_years
        )
    ):
        return None

    if (
        clarification_period is None
        and explicit_period is not None
        and question_period is not None
        and explicit_period != question_period
        and not is_subperiod_of(question_period, explicit_period)
    ):
        return None

    used_default_period = False
    if clarification_period is not None:
        resolved_period = clarification_period
    elif explicit_period is not None:
        resolved_period = explicit_period
    elif question_period is not None:
        resolved_period = question_period
    else:
        default_period = parse_tax_period(default_tax_period)
        if default_period is None:
            return None
        resolved_period = default_period
        used_default_period = True

    start, end = resolved_period
    return ScopeAnalysis(
        is_cit=True,
        period_start=start,
        period_end=end,
        needs_clarification=False,
        clarification_msg=None,
        canonical_query=None,
        used_default_period=used_default_period,
    )


def _enrich_fast_scope(fast: ScopeAnalysis, question: str, deadline: float | None) -> ScopeAnalysis:
    """Keep the validated period even if optional task classification fails."""
    try:
        intent = invoke_ollama_structured(
            [{"role": "system", "content": "Chỉ phân loại yêu cầu TNDN, không trả lời. " + INTENT_INSTRUCTIONS},
             {"role": "user", "content": normalize_terms(question)}],
            ClassifiedIntent, deadline=deadline, num_predict=settings.RAG_INTENT_TOKENS,
        )
    except (httpx.HTTPError, TimeoutError, ValueError):
        return fast
    return fast.model_copy(update={"intent": intent})


def _resolve_facets(analysis: ScopeAnalysis, question: str) -> ScopeAnalysis:
    """Reconcile model tags for a named tax without silently changing the user's tax."""
    facets = analysis.facets
    names = taxes_in(question)
    other = names - {"TNDN"}
    if not facets or len(other) != 1 or not (facets.expense or facets.revenue):
        return analysis
    if analysis.domain == "investment_incentive" or ("TNDN" not in names and not analysis.is_cit):
        return analysis
    tax = next(iter(other))
    role = "both" if facets.expense and facets.revenue else "expense" if facets.expense else "revenue"
    intent = analysis.intent or QueryIntent(
        goal="rule", missing="none", employee=facets.employee, tax_item=tax, treatment=role,
    )
    tasks = list(intent.tasks)
    # Explicit facets are more precise than one generic lookup for two requested treatments.
    if set(tasks) <= {"case", "deductibility"} or (role == "both" and tasks == ["lookup"]):
        tasks = (["case"] if facets.revenue else []) + (["deductibility"] if facets.expense else [])
    changes = dict(tax_item=tax, treatment=role, employee=facets.employee, tasks=tuple(tasks))
    if tuple(tasks) != intent.tasks:
        changes.update(subjects=(), fragments=())
    return analysis.model_copy(update={
        "is_cit": True, "domain": "corporate_tax", "intent": intent.model_copy(update=changes),
        "canonical_query": normalize_terms(question),
    })


class ScopeRouter:
    """Determines whether a question is in CIT scope and resolves its applicable tax period."""

    @staticmethod
    def analyze(
        question: str,
        user_tax_period: str | None = None,
        default_tax_period: str | None = None,
        *,
        deadline: float | None = None,
        verified_calculation: bool = False,
        require_intent: bool = False,
    ) -> ScopeAnalysis:
        effective_deadline = deadline if deadline is not None else get_request_deadline()
        if effective_deadline is not None and time.monotonic() >= effective_deadline:
            raise TimeoutError("Scope routing deadline exceeded.")

        if verified_calculation:
            intent = QueryIntent(goal="payable", missing="none", tasks=("calculation",),
                                 treatment="none", tax_item="none", employee=False)
            analysis = ScopeAnalysis(
                is_cit=True, period_start=None, period_end=None, needs_clarification=True,
                canonical_query=normalize_terms(question), intent=intent,
            )
        else:
            fast = _try_fast_in_scope(question, user_tax_period, default_tax_period)
            if fast:
                return _enrich_fast_scope(fast, question, effective_deadline) if require_intent else fast

            cross_tax = len(taxes_in(question) - {"TNDN"}) == 1
            prompt = build_scope_prompt(normalize_terms(question), user_tax_period, cross_tax=cross_tax)
            llm_mocked = (
                llm_model is not _ORIG_LLM_MODEL or llm_model.invoke != _ORIG_LLM_INVOKE
            )
            classifier = _cross_model if cross_tax else scope_llm_model
            active_llm = llm_model if llm_mocked else classifier
            original, invoke = _ORIG_SCOPE_LLM_MODEL, _ORIG_SCOPE_LLM_INVOKE
            if llm_mocked:
                original, invoke = _ORIG_LLM_MODEL, _ORIG_LLM_INVOKE
            elif cross_tax:
                original, invoke = _cross_model, _cross_model.invoke
            res = invoke_chat_ollama(
                active_llm,
                prompt,
                deadline=effective_deadline,
                orig_client=original,
                orig_invoke=invoke,
            )
            analysis = _resolve_facets(parse_ai_response(res.content, ScopeAnalysis), question)
            if analysis.domain == "investment_incentive":
                return _investment_refusal()
            if not analysis.is_cit:
                return analysis
            clear_goal = (
                analysis.intent.goal != "other" and analysis.intent.missing != "debt_goal"
                if analysis.intent else False
            )
            if analysis.intent_question and clear_goal:
                analysis = analysis.model_copy(update={"intent_question": None, "clarification_msg": None})
            if analysis.canonical_query and not taxes_in(question) <= taxes_in(analysis.canonical_query):
                analysis = analysis.model_copy(update={"canonical_query": None})

        sanitized_msg = _sanitize_clarification_msg(analysis.clarification_msg)
        explicit_period = parse_tax_period(user_tax_period)
        clarification_suffix = extract_clarification_suffix(question)
        clarification_period = _resolve_clarification_period(clarification_suffix)

        question_only = (
            question[: question.lower().rfind("clarification:")].strip()
            if clarification_suffix
            else question
        )
        question_period = extract_unique_period_from_question(question_only)

        used_default_period = False
        if clarification_period is not None:
            resolved_period = clarification_period
        elif (
            explicit_period is not None
            and question_period is not None
            and explicit_period != question_period
        ):
            if is_subperiod_of(question_period, explicit_period):
                resolved_period = explicit_period
            else:
                return ScopeAnalysis(
                    is_cit=True,
                    period_start=None,
                    period_end=None,
                    needs_clarification=True,
                    clarification_msg=(
                        f"Câu hỏi của bạn nhắc tới kỳ {format_period_label(question_period)}, "
                        f"nhưng kỳ thuế đang chọn là {format_period_label(explicit_period)}. "
                        "Bạn muốn tra cứu theo kỳ nào?"
                    ),
                    canonical_query=None,
                )
        else:
            resolved_period = explicit_period
            if (
                resolved_period is None
                and question_period is not None
                and is_multi_year_period(*question_period)
            ):
                # Keep explicit multi-year spans even if the scope LLM collapsed them to a single end year.
                resolved_period = question_period
            elif resolved_period is None and (
                analysis.needs_clarification
                or analysis.period_start is None
                or analysis.period_end is None
            ):
                resolved_period = question_period
                if resolved_period is None:
                    default_period = parse_tax_period(default_tax_period)
                    if default_period is not None:
                        resolved_period = default_period
                        used_default_period = True

        if resolved_period is not None:
            start, end = resolved_period
            return analysis.model_copy(
                update={
                    "period_start": start,
                    "period_end": end,
                    "needs_clarification": False,
                    "clarification_msg": None,
                    "used_default_period": used_default_period,
                }
            )

        if sanitized_msg != analysis.clarification_msg:
            return analysis.model_copy(update={"clarification_msg": sanitized_msg})

        return analysis


__all__ = ["ScopeRouter", "parse_tax_period", "strip_vietnamese_accents"]
