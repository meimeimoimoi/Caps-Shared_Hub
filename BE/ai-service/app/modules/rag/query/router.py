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
from app.modules.rag.query.tax_intent import has_clear_request, normalize_terms, tax_treatment, taxes_in
from app.schemas.ai_results import ClassifiedIntent, QueryIntent, ScopeAnalysis
from app.schemas.answers import INVESTMENT_INCENTIVE_OUT_OF_SCOPE_ANSWER

# Constrain the existing scope call, excluding server-owned fields.
_scope_format = ScopeAnalysis.model_json_schema()
for key in ("out_of_scope_msg", "used_default_period"):
    del _scope_format["properties"][key]
_scope_format["properties"]["intent"] = ClassifiedIntent.model_json_schema()
_scope_format["required"] = list(_scope_format["properties"])
scope_llm_model = scope_llm_model.bound.model_copy(update={"num_predict": 384}).bind(**scope_llm_model.kwargs, format=_scope_format)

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
_DIRECT_INVESTMENT_INCENTIVE_PHRASES = (
    "ưu đãi đầu tư",
    "ưu đãi dự án đầu tư",
    "ưu đãi thuế theo dự án",
    "ưu đãi theo dự án",
    "địa bàn ưu đãi",
    "ngành nghề ưu đãi",
    "địa bàn có điều kiện kinh tế",
    "địa bàn kinh tế - xã hội",
    "địa bàn kinh tế xã hội",
)
_INVESTMENT_PROJECT_CONTEXT_KEYWORDS = (
    "dự án đầu tư",
    "dự án mới",
    "đầu tư mở rộng",
    "khu kinh tế",
    "khu công nghệ cao",
    "khu công nghiệp",
)
_INCENTIVE_INTENT_KEYWORDS = (
    "ưu đãi",
    "miễn thuế",
    "giảm thuế",
    "miễn giảm",
    "thuế suất ưu đãi",
    "thuế suất 10%",
    "10% trong 15 năm",
    "miễn 4 năm",
    "miễn 2 năm",
    "giảm 50%",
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


def _is_obvious_non_cit_question(question: str) -> bool:
    """Catch unambiguous PIT, VAT, and household-business queries when no explicit CIT tax keyword is present."""
    if tax_treatment(question):
        return False
    normalized = " ".join(strip_vietnamese_accents(normalize_terms(question)).lower().split())
    if any(
        strip_vietnamese_accents(cit_kw) in normalized
        for cit_kw in _EXPLICIT_CIT_TAX_KEYWORDS
    ):
        return False
    return bool(taxes_in(question) & {"TNCN", "GTGT"}) or any(
        strip_vietnamese_accents(non_cit_kw) in normalized
        for non_cit_kw in _NON_CIT_KEYWORDS
    )


def _is_investment_incentive_question(question: str) -> bool:
    """Block only investment-project tax incentives (spec 3a), keeping regular CIT rules for projects/zones."""
    normalized = " ".join(strip_vietnamese_accents(question).lower().split())
    if any(
        strip_vietnamese_accents(p) in normalized
        for p in _DIRECT_INVESTMENT_INCENTIVE_PHRASES
    ):
        return True
    if any(k in normalized for k in ("co tuc", "doanh thu", "chuyen lo")):
        return False
    has_project_or_zone = any(
        strip_vietnamese_accents(k) in normalized
        for k in _INVESTMENT_PROJECT_CONTEXT_KEYWORDS
    )
    has_incentive_intent = any(
        strip_vietnamese_accents(k) in normalized for k in _INCENTIVE_INTENT_KEYWORDS
    )
    return has_project_or_zone and has_incentive_intent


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
            ClassifiedIntent, deadline=deadline, num_predict=256,
        )
    except (httpx.HTTPError, TimeoutError, ValueError):
        return fast
    return fast.model_copy(update={"intent": intent})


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

        if _is_investment_incentive_question(question):
            return ScopeAnalysis(
                is_cit=False,
                period_start=None,
                period_end=None,
                needs_clarification=False,
                clarification_msg=None,
                out_of_scope_msg=INVESTMENT_INCENTIVE_OUT_OF_SCOPE_ANSWER,
                canonical_query=None,
            )

        if _is_obvious_non_cit_question(question):
            return ScopeAnalysis(
                is_cit=False,
                period_start=None,
                period_end=None,
                needs_clarification=False,
                clarification_msg=None,
                canonical_query=None,
            )

        treatment = tax_treatment(question)
        if verified_calculation or (treatment and has_clear_request(question)):
            # Reuse confirmed roles without asking the scope model to rename a tax.
            if verified_calculation:
                intent = QueryIntent(goal="payable", missing="none", tasks=("calculation",),
                                     treatment="none", tax_item="none", employee=False)
            else:
                tasks = []
                if treatment.expense:
                    tasks.append("deductibility")
                if treatment.revenue:
                    tasks.append("case")
                intent = QueryIntent(
                    goal="rule", missing="none", tasks=tasks, tax_item=treatment.tax,
                    treatment="both" if treatment.expense and treatment.revenue else (
                        "expense" if treatment.expense else "revenue"
                    ), employee=treatment.employee,
                )
            analysis = ScopeAnalysis(
                is_cit=True, period_start=None, period_end=None, needs_clarification=True,
                canonical_query=normalize_terms(question), intent=intent,
            )
        else:
            fast = _try_fast_in_scope(question, user_tax_period, default_tax_period)
            if fast:
                return _enrich_fast_scope(fast, question, effective_deadline) if require_intent else fast

            prompt = build_scope_prompt(normalize_terms(question), user_tax_period)
            llm_mocked = (
                llm_model is not _ORIG_LLM_MODEL or llm_model.invoke != _ORIG_LLM_INVOKE
            )
            active_llm = llm_model if llm_mocked else scope_llm_model
            res = invoke_chat_ollama(
                active_llm,
                prompt,
                deadline=effective_deadline,
                orig_client=_ORIG_LLM_MODEL if llm_mocked else _ORIG_SCOPE_LLM_MODEL,
                orig_invoke=_ORIG_LLM_INVOKE if llm_mocked else _ORIG_SCOPE_LLM_INVOKE,
            )
            analysis = parse_ai_response(res.content, ScopeAnalysis)
            if not analysis.is_cit:
                return analysis
            if analysis.intent_question and has_clear_request(question):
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
