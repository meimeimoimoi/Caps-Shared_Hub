from collections.abc import Callable
import contextvars
import json
import logging
import queue
import threading
import time

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import StreamingResponse
import httpx
import requests

from app.api.dependencies import is_debug_trace_requested
from app.core.concurrency import run_with_total_timeout
from app.core.debug_trace import record_chunks, record_refusal, record_rewritten_question, request_trace, stage
from app.core.isolated_document_extractor import FileScanError
from app.modules.rag.query.attachment_processor import ProcessedAttachments
from app.schemas.answers import INSUFFICIENT_KNOWLEDGE_ANSWER, OUT_OF_SCOPE_ANSWER, TAX_PERIOD_CLARIFICATION_ANSWER
from app.schemas.chat_dto import ChatQueryRequest, ChatQueryResponse
from app.schemas.statuses import AnswerStatus, ScopeResult

router = APIRouter()
logger = logging.getLogger(__name__)


def _routes():
    from app.api import routes

    return routes


def _prepare_chat_attachments(
    req: ChatQueryRequest,
    deadline: float,
) -> ProcessedAttachments:
    """Validate and extract chat attachments synchronously under the shared request deadline."""
    r = _routes()
    try:
        return r.process_chat_attachments(req.attachments, deadline=deadline)
    except FileScanError as error:
        raise HTTPException(
            status_code=400 if str(error) == "FILE_SCAN_REJECTED" else 503,
            detail=str(error),
        ) from None
    except HTTPException:
        raise
    except (httpx.TimeoutException, requests.exceptions.Timeout, TimeoutError) as e:
        logger.warning("Timed out processing chat attachments")
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="AI chat service timed out.",
        ) from e
    except Exception as e:
        logger.exception("Unhandled error in _prepare_chat_attachments")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI chat service is temporarily unavailable.",
        ) from e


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
            processed_attachments = _prepare_chat_attachments(req, deadline)
            response = _chat_query(
                req,
                deadline=deadline,
                processed_attachments=processed_attachments,
            )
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
    processed_attachments = _prepare_chat_attachments(req, deadline)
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
                        processed_attachments=processed_attachments,
                    )
                payload = response.model_dump(mode="json")
                if trace is not None:
                    payload["debug"] = trace.to_dict()
                event_queue.put(("result", payload))
        except HTTPException as exc:
            event_queue.put(("error", {"status": exc.status_code, "detail": str(exc.detail)}))
        except Exception:
            logger.exception("Unhandled error in chat_query_stream")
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
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


def _chat_query(
    req: ChatQueryRequest,
    on_stage: Callable[[str], None] | None = None,
    *,
    deadline: float | None = None,
    processed_attachments: ProcessedAttachments | None = None,
) -> ChatQueryResponse:
    r = _routes()
    if deadline is None:
        deadline = time.monotonic() + float(r.settings.REQUEST_TIMEOUT_SECONDS)
    if processed_attachments is None:
        processed_attachments = _prepare_chat_attachments(req, deadline)

    def _emit_stage(stage_name: str) -> None:
        if on_stage is not None:
            on_stage(stage_name)

    def _execute() -> ChatQueryResponse:
        _emit_stage("query_rewrite")
        with stage("query_rewrite"):
            rewrite_res = r.QueryRewriter.rewrite(
                req.question, req.history, req.user_tax_period, deadline=deadline
            )
        effective_question = rewrite_res.effective_question
        effective_tax_period = rewrite_res.effective_tax_period
        record_rewritten_question(effective_question if rewrite_res.was_rewritten else None)
        if time.monotonic() >= deadline:
            raise TimeoutError("Chat request deadline exceeded after query rewrite.")

        business_context = req.business_context
        default_tax_period = (
            f"{business_context.default_period_start}..{business_context.default_period_end}"
            if business_context
            and business_context.default_period_start
            and business_context.default_period_end
            else None
        )

        _emit_stage("scope_routing")
        with stage("scope_routing"):
            analysis = r.ScopeRouter.analyze(
                effective_question,
                effective_tax_period,
                default_tax_period=default_tax_period,
                deadline=deadline,
            )
        if not analysis.is_cit:
            record_refusal("out_of_scope")
            return ChatQueryResponse(
                scope_result=ScopeResult.OUT_OF_SCOPE,
                answer_status=AnswerStatus.REJECTED,
                period_start=None,
                period_end=None,
                answer=analysis.out_of_scope_msg or OUT_OF_SCOPE_ANSWER,
                citations=[],
                suggested_actions=r.suggest_actions(
                    scope_result=ScopeResult.OUT_OF_SCOPE,
                    answer_status=AnswerStatus.REJECTED,
                    business_context=business_context,
                ),
            )
        if analysis.needs_clarification or not analysis.period_start or not analysis.period_end:
            record_refusal("need_clarification_tax_period")
            return ChatQueryResponse(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.NEED_CLARIFICATION,
                period_start=None,
                period_end=None,
                answer=analysis.clarification_msg or TAX_PERIOD_CLARIFICATION_ANSWER,
                citations=[],
                suggested_actions=r.suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=AnswerStatus.NEED_CLARIFICATION,
                    period_start=None,
                    period_end=None,
                    business_context=business_context,
                ),
            )
        if time.monotonic() >= deadline:
            raise TimeoutError("Chat request deadline exceeded after scope routing.")

        p_start, p_end = analysis.period_start.isoformat(), analysis.period_end.isoformat()
        _emit_stage("retrieval")
        with stage("retrieval"):
            retrieved = r.TemporalRetriever.retrieve_for_chat(
                effective_question,
                p_start,
                p_end,
                canonical_query=getattr(analysis, "canonical_query", None),
                revenue_tier=business_context.revenue_tier if business_context else None,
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
            res = r.GroundedGenerator.generate_answer(
                effective_question,
                retrieved,
                f"{p_start} đến {p_end}",
                deadline=deadline,
                business_context=business_context,
                used_default_period=getattr(analysis, "used_default_period", False),
                attachment_context_block=processed_attachments.prompt_block,
                attachment_text=processed_attachments.extracted_text,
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

    try:
        remaining_timeout = deadline - time.monotonic()
        if remaining_timeout <= 0:
            raise TimeoutError("Chat request deadline exceeded.")
        return run_with_total_timeout(_execute, remaining_timeout)
    except HTTPException:
        raise
    except (httpx.TimeoutException, requests.exceptions.Timeout, TimeoutError) as e:
        logger.warning("Timed out processing chat_query")
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI chat service timed out.") from e
    except Exception as e:
        logger.exception("Unhandled error in chat_query")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI chat service is temporarily unavailable.",
        ) from e
