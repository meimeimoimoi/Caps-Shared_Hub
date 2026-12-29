from collections.abc import Callable
import contextvars
import json
import logging
import queue
import threading
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from fastapi.responses import StreamingResponse
import httpx
import requests

from app.api.dependencies import is_debug_trace_requested
from app.core.concurrency import run_with_total_timeout
from app.core.debug_trace import record_chunks, record_refusal, record_rewritten_question, request_trace, stage
from app.modules.rag.query.chat_privacy import attachment_prompt, filter_text, relevant_history
from app.modules.rag.query.tax_intent import intent_for, query_intent, resolved_intent
from app.modules.rag.retrieval.part_evidence import retrieve_parts
from app.schemas.ai_results import QueryIntent
from app.modules.rag.query.cit_conversation import ExtractionUnavailable, extract_case
from app.modules.rag.query.query_rewriter import RewriteResult, source_period
from app.modules.rag.query.period_parser import parse_tax_period
from app.modules.rag.generation.cit_answer import answer_cit_case
from app.schemas.ai_results import ScopeAnalysis
from app.schemas.answers import INSUFFICIENT_KNOWLEDGE_ANSWER, OUT_OF_SCOPE_ANSWER, TAX_PERIOD_CLARIFICATION_ANSWER
from app.schemas.chat_dto import ChatQueryRequest, ChatQueryResponse, ChatQuestion, ChatScopeResponse
from app.schemas.statuses import AnswerStatus, ScopeResult

def _prevent_chat_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(dependencies=[Depends(_prevent_chat_cache)])
logger = logging.getLogger(__name__)


def _routes():
    from app.api import routes

    return routes


def _scope_outcome(analysis: ScopeAnalysis) -> ChatQueryResponse | None:
    if not analysis.is_cit:
        record_refusal("out_of_scope")
        return ChatQueryResponse(
            scope_result=ScopeResult.OUT_OF_SCOPE,
            answer_status=AnswerStatus.REJECTED,
            period_start=None,
            period_end=None,
            answer=analysis.out_of_scope_msg or OUT_OF_SCOPE_ANSWER,
            citations=[],
            suggested_actions=_routes().suggest_actions(
                scope_result=ScopeResult.OUT_OF_SCOPE, answer_status=AnswerStatus.REJECTED,
            ),
        )
    intent_question = filter_text(getattr(analysis, "intent_question", None) or "")
    if intent_question or analysis.needs_clarification or not analysis.period_start or not analysis.period_end:
        record_refusal("need_clarification")
        return ChatQueryResponse(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=AnswerStatus.NEED_CLARIFICATION,
            period_start=analysis.period_start.isoformat() if intent_question and analysis.period_start else None,
            period_end=analysis.period_end.isoformat() if intent_question and analysis.period_end else None,
            answer=intent_question or analysis.clarification_msg or TAX_PERIOD_CLARIFICATION_ANSWER,
            citations=[],
            suggested_actions=_routes().suggest_actions(
                scope_result=ScopeResult.IN_SCOPE, answer_status=AnswerStatus.NEED_CLARIFICATION,
            ),
        )
    return None


def _resolve_context(req: ChatQuestion, deadline: float):
    question = filter_text(req.question)
    # The API receives both user and assistant messages per conversation turn.
    history = relevant_history(question, req.history, limit=2 * _routes().settings.CIT_HISTORY_MAX_TURNS)
    case = None
    if not getattr(req, "has_attachments", False) and not getattr(req, "attachment_excerpt", None):
        try:
            case = extract_case(question, history or [], deadline)
        except ExtractionUnavailable as exc:
            raise HTTPException(status_code=503, detail="Chưa thể phân tích dữ kiện. Vui lòng thử lại.") from exc
    intent = case if isinstance(case, QueryIntent) else None
    if intent:
        case = None
    if case:
        period = req.user_tax_period or (str(case.year) if case.year else None)
        if not period and case.continued:
            period = source_period(history or [], case.started_at)
        span = parse_tax_period(period)
        if not period or (span and span == parse_tax_period(str(span[0].year))):
            return RewriteResult(question, period), case, None
    if not history:
        return RewriteResult(question, req.user_tax_period), None, intent
    result = _routes().QueryRewriter.rewrite(
        question, history, req.user_tax_period, deadline=deadline
    )
    if time.monotonic() >= deadline:
        raise TimeoutError("Chat request deadline exceeded after query rewriting.")
    rewritten = filter_text(result.effective_question)
    record_rewritten_question(rewritten if result.was_rewritten else None)
    return RewriteResult(
        rewritten, result.effective_tax_period or req.user_tax_period, result.was_rewritten,
        getattr(result, "clarification", None),
    ), None, intent


def _analyze(context: RewriteResult, case, default_period, deadline, *, require_intent=False):
    if context.clarification:
        return ScopeAnalysis(
            is_cit=True, period_start=None, period_end=None, needs_clarification=True,
            intent_question=context.clarification,
        )
    question, period = context.effective_question, context.effective_tax_period
    analysis = _routes().ScopeRouter.analyze(
        question, period, default_tax_period=default_period, deadline=deadline,
        **({"verified_calculation": True} if case else {"require_intent": True} if require_intent else {}),
    )
    if case and analysis.is_cit and not analysis.clarification_msg:
        if missing := case.missing():
            return analysis.model_copy(update={"intent_question": missing})
    return analysis


@router.post("/chat/scope", response_model=ChatScopeResponse)
def chat_scope(req: ChatQuestion):
    """Decide whether a question needs clarification before the document reader receives a file."""
    r = _routes()
    timeout = float(r.settings.REQUEST_TIMEOUT_SECONDS)
    deadline = time.monotonic() + timeout

    def evaluate():
        context, case, _ = _resolve_context(req, deadline)
        analysis = _analyze(context, case, None, deadline)
        outcome = _scope_outcome(analysis)
        return ChatScopeResponse(answer=outcome, reader_question=context.effective_question if outcome is None else None)

    return _run_chat(evaluate, deadline)


def _format_sse_event(event_name: str, payload: dict) -> str:
    """Serialize one Server-Sent Events frame."""
    return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


# API FLOW 3: Called by rag-query (.NET)
@router.post("/chat/query", response_model=ChatQueryResponse)
def chat_query(
    req: ChatQueryRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    r = _routes()
    deadline = time.monotonic() + float(r.settings.REQUEST_TIMEOUT_SECONDS)
    with request_trace("chat/query", enabled=debug_requested, run_id=x_run_id) as trace:
        with stage("total"):
            response = _chat_query(req, deadline=deadline)
        return r._with_debug(response, trace)


@router.post("/chat/query/stream")
def chat_query_stream(
    req: ChatQueryRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    """Stream real-time pipeline stages and the guardrail-validated final answer over SSE."""
    r = _routes()
    deadline = time.monotonic() + float(r.settings.REQUEST_TIMEOUT_SECONDS)
    event_queue: queue.Queue[tuple[str, dict] | None] = queue.Queue()

    def _on_stage(stage_name: str) -> None:
        event_queue.put(("stage", {"stage": stage_name}))

    def _worker() -> None:
        try:
            with request_trace("chat/query/stream", enabled=debug_requested, run_id=x_run_id) as trace:
                with stage("total"):
                    response = _chat_query(
                        req,
                        on_stage=_on_stage,
                        deadline=deadline,
                    )
                payload = response.model_dump(mode="json")
                if trace is not None:
                    payload["debug"] = trace.to_dict()
                event_queue.put(("result", payload))
        except HTTPException as exc:
            event_queue.put(("error", {"status": exc.status_code, "detail": str(exc.detail)}))
        except Exception as exc:
            logger.error("Chat stream failed (%s)", type(exc).__name__)
            event_queue.put(
                (
                    "error",
                    {
                        "status": status.HTTP_503_SERVICE_UNAVAILABLE,
                        "detail": "AI chat service is temporarily unavailable.",
                    },
                )
            )
        finally:
            event_queue.put(None)

    ctx = contextvars.copy_context()
    threading.Thread(target=ctx.run, args=(_worker,), daemon=True).start()

    def _event_generator():
        while True:
            item = event_queue.get()
            if item is None:
                break
            event_name, payload = item
            yield _format_sse_event(event_name, payload)

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-store",
            "X-Accel-Buffering": "no",
        },
    )


def _chat_query(
    req: ChatQueryRequest,
    on_stage: Callable[[str], None] | None = None,
    *,
    deadline: float | None = None,
) -> ChatQueryResponse:
    r = _routes()
    if deadline is None:
        deadline = time.monotonic() + float(r.settings.REQUEST_TIMEOUT_SECONDS)

    def _emit_stage(stage_name: str) -> None:
        if on_stage is not None:
            on_stage(stage_name)

    def _execute() -> ChatQueryResponse:
        _emit_stage("query_rewrite")
        with stage("query_rewrite"):
            context, case, intent = _resolve_context(req, deadline)
            effective_question = context.effective_question
        # Keep only typed period bounds and an enumerated tier, never a free-form profile.
        business_context = (
            req.business_context.model_copy(update={"business_sector": None})
            if req.business_context else None
        )
        default_period = (
            f"{business_context.default_period_start}..{business_context.default_period_end}"
            if business_context and business_context.default_period_start
            and business_context.default_period_end else None
        )

        _emit_stage("scope_routing")
        with stage("scope_routing"):
            if case and default_period and not context.effective_tax_period:
                span = parse_tax_period(default_period)
                if not span or span != parse_tax_period(str(span[0].year)):
                    case = None
            analysis = _analyze(context, case, default_period, deadline, require_intent=intent is None)
        with query_intent(effective_question, resolved_intent(getattr(analysis, "intent", None), intent)):
            return _answer(effective_question, case, analysis, business_context)

    def _answer(effective_question, case, analysis, business_context):
        outcome = _scope_outcome(analysis)
        if outcome is not None:
            return outcome
        if time.monotonic() >= deadline:
            raise TimeoutError("Chat request deadline exceeded after scope routing.")

        canonical_query = getattr(analysis, "canonical_query", None)

        excerpt = filter_text(req.attachment_excerpt or "")
        if req.has_attachments and not excerpt:
            return ChatQueryResponse(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.NEED_CLARIFICATION,
                period_start=analysis.period_start.isoformat(),
                period_end=analysis.period_end.isoformat(),
                answer="Bạn muốn hỏi về khoản, mục hoặc trang nào? Vui lòng chỉ rõ hoặc gửi đoạn cần xem.",
                citations=[],
                suggested_actions=[],
            )

        p_start, p_end = analysis.period_start.isoformat(), analysis.period_end.isoformat()
        _emit_stage("retrieval")
        with stage("retrieval"):
            parts = []
            tier = business_context.revenue_tier if business_context else None
            intent = intent_for(effective_question)
            if case:
                retrieved = r.TemporalRetriever.retrieve_cit_evidence(
                    p_start, p_end, needs_base=case.taxable is None,
                )
            elif intent and intent.multipart:
                retrieved, parts = retrieve_parts(
                    r.TemporalRetriever, effective_question, intent, p_start, p_end, tier, deadline,
                )
            else:
                retrieved = r.TemporalRetriever.retrieve_for_chat(
                    effective_question, p_start, p_end, canonical_query=canonical_query, revenue_tier=tier,
                )
        record_chunks(retrieved)
        if time.monotonic() >= deadline:
            raise TimeoutError("Chat request deadline exceeded after retrieval.")
        if r.TemporalRetriever.has_unavailable_explicit_document(effective_question, retrieved, p_start, p_end):
            record_refusal("explicit_document_unavailable")
            return ChatQueryResponse(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.REJECTED,
                period_start=p_start,
                period_end=p_end,
                answer=INSUFFICIENT_KNOWLEDGE_ANSWER,
                citations=[],
                suggested_actions=r.suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=AnswerStatus.REJECTED,
                    period_start=p_start,
                    period_end=p_end,
                    business_context=business_context,
                ),
            )

        _emit_stage("generation")
        with stage("generation"):
            res = answer_cit_case(case, retrieved, f"{p_start} đến {p_end}") if case else r.GroundedGenerator.generate_answer(
                effective_question,
                retrieved,
                f"{p_start} đến {p_end}",
                deadline=deadline,
                business_context=business_context,
                used_default_period=getattr(analysis, "used_default_period", False),
                attachment_context_block=attachment_prompt(excerpt) if excerpt else None,
                attachment_text=excerpt or None,
                **({"parts": parts} if parts else {}),
            )
        return ChatQueryResponse(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=res["answer_status"],
            period_start=p_start,
            period_end=p_end,
            answer=res["answer"],
            citations=res["citations"],
            suggested_actions=r.suggest_actions(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=res["answer_status"],
                period_start=p_start,
                period_end=p_end,
                citations=res["citations"],
                answer=res["answer"],
                business_context=business_context,
            ),
        )

    return _run_chat(_execute, deadline)


def _run_chat(operation, deadline: float):
    try:
        remaining_timeout = deadline - time.monotonic()
        if remaining_timeout <= 0:
            raise TimeoutError("Chat request deadline exceeded.")
        return run_with_total_timeout(operation, remaining_timeout)
    except HTTPException:
        raise
    except (httpx.TimeoutException, requests.exceptions.Timeout, TimeoutError) as e:
        logger.warning("Timed out processing chat_query")
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI chat service timed out.") from e
    except Exception as e:
        logger.error("Chat query failed (%s)", type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI chat service is temporarily unavailable.",
        ) from e
