from collections.abc import Callable
import contextvars
from datetime import date
import json
import logging
import queue
import threading
import time

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile, status
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool
import httpx

from app.api.dependencies import is_debug_trace_requested, verify_internal_key
from app.api.upload_route import BoundedUploadRoute
from app.config import parse_supported_tax_years, settings
from app.core.concurrency import run_with_total_timeout
from app.core.upload_limits import AttachmentBudgetError, read_cv_upload
from app.core.debug_trace import record_chunks, record_refusal, record_rewritten_question, request_trace, stage
from app.modules.cv_screening.extractor import CvExtractor
from app.core.isolated_document_extractor import FileScanError
from app.modules.drafting.drafter import (
    DocumentDrafter,
    build_draft_retrieval_query,
    draft_rate_revenue,
    prioritize_draft_hits,
)
from app.modules.ingestion.chunker import ChunkValidationError, LegalChunker
from app.modules.ingestion.indexer import LegalIndexer
from app.modules.rag.action_suggester import suggest_actions
from app.modules.rag.attachment_processor import ProcessedAttachments, process_chat_attachments
from app.modules.rag.generator import (
    GroundedGenerator,
    build_citations,
    format_context_chunks,
)
from app.modules.rag.query_rewriter import QueryRewriter
from app.modules.rag.retriever import DRAFT_RETRIEVAL_LIMIT, TemporalRetriever
from app.modules.rag.router import ScopeRouter
from app.schemas.answers import OUT_OF_SCOPE_ANSWER, TAX_PERIOD_CLARIFICATION_ANSWER, INSUFFICIENT_KNOWLEDGE_ANSWER
from app.schemas.chat_dto import ChatQueryRequest, ChatQueryResponse
from app.schemas.cv_dto import CvExtractResponse
from app.schemas.drafting_dto import (
    DraftIssueSeverity,
    GenerateDraftRequest,
    GenerateDraftResponse,
    TemplateContext,
)
from app.schemas.ingestion_dto import (
    DeleteDocumentVectorsResponse,
    DocumentChunksResponse,
    IngestDocRequest,
    IngestDocResponse,
    ListCollectionDocumentsResponse,
    UpdateDocumentMetadataRequest,
    UpdateDocumentMetadataResponse,
)
from app.schemas.statuses import AnswerStatus, OperationStatus, ScopeResult

router = APIRouter(prefix="/api/v1", dependencies=[Depends(verify_internal_key)], route_class=BoundedUploadRoute)
logger = logging.getLogger(__name__)


def _with_debug(response, trace):
    """Return the model unchanged, or as JSON with the trace appended when the caller asked for one."""
    if trace is None:
        return response
    return JSONResponse(content={**response.model_dump(mode="json"), "debug": trace.to_dict()})


def _validate_draft_period(period_start: str, period_end: str) -> tuple[str, str]:
    """Validate ISO YYYY-MM-DD bounds and chronological order for drafting requests."""
    try:
        start_date = date.fromisoformat((period_start or "").strip())
        end_date = date.fromisoformat((period_end or "").strip())
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid tax period format (expected YYYY-MM-DD).",
        ) from e

    if not (1900 <= start_date.year <= 2100 and 1900 <= end_date.year <= 2100):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tax period year must be between 1900 and 2100.",
        )
    if start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="period_start must be on or before period_end.",
        )
    supported = parse_supported_tax_years(settings.DRAFT_SUPPORTED_TAX_YEARS)
    if supported and not {str(start_date.year), str(end_date.year)} <= supported:
        # Workflow already limits drafts to the template's tax year; a direct call must not bypass it.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"No drafting template for tax period {start_date.year}; supported years: {', '.join(sorted(supported))}.",
        )
    return start_date.isoformat(), end_date.isoformat()


def _check_template_year(template_context: TemplateContext | None, period_start: str, period_end: str) -> None:
    """Refuse a template made for another tax year: its fields and legal basis belong to that year's law."""
    template_year = template_context.tax_year if template_context else None
    if not template_year:
        return
    period_years = {date.fromisoformat(period_start).year, date.fromisoformat(period_end).year}
    if period_years != {template_year}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"The template is for tax year {template_year}; the tax period "
                f"{period_start}..{period_end} is not. Use the template of that year."
            ),
        )


# API FLOW 2: Called by ingestion (.NET).
@router.post("/kb/chunk-and-embed", response_model=IngestDocResponse)
def chunk_and_embed(req: IngestDocRequest):
    try:
        chunks_to_index = LegalChunker.prepare_ingest_chunks(req)
        kb_chunks = LegalIndexer.index_to_qdrant(chunks_to_index)
        return IngestDocResponse(
            status=OperationStatus.SUCCESS,
            total_chunks=len(kb_chunks),
            kb_chunks=kb_chunks,
        )
    except ChunkValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unhandled error in chunk_and_embed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI ingestion service is temporarily unavailable.",
        ) from e


@router.get("/kb/documents", response_model=ListCollectionDocumentsResponse)
def list_collection_documents():
    """List every knowledge document that has vectors in the collection, with its chunk count."""
    try:
        return ListCollectionDocumentsResponse(documents=LegalIndexer.list_documents())
    except Exception as e:
        logger.exception("Unhandled error in list_collection_documents")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI vector service is temporarily unavailable.",
        ) from e


@router.get("/kb/documents/{knowledge_document_id}/chunks", response_model=DocumentChunksResponse)
def list_document_chunks(knowledge_document_id: str):
    """Return every stored chunk of one knowledge document, in chunk order."""
    doc_id = knowledge_document_id.strip()
    try:
        chunks = LegalIndexer.list_document_chunks(doc_id)
    except Exception as e:
        logger.exception("Unhandled error in list_document_chunks")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI vector service is temporarily unavailable.",
        ) from e
    if not chunks:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document vectors not found.")
    return DocumentChunksResponse(knowledge_document_id=doc_id, chunks=chunks)


@router.delete("/kb/documents/{knowledge_document_id}", response_model=DeleteDocumentVectorsResponse)
def delete_document_vectors(knowledge_document_id: str):
    """Delete all Qdrant vector points for the specified knowledge document."""
    doc_id = knowledge_document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="knowledge_document_id is required.")

    try:
        deleted_count = LegalIndexer.delete_by_document_id(doc_id)
        return DeleteDocumentVectorsResponse(
            status=OperationStatus.SUCCESS,
            knowledge_document_id=doc_id,
            deleted_count=deleted_count,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unhandled error in delete_document_vectors")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI vector service is temporarily unavailable.",
        ) from e


@router.patch("/kb/documents/{knowledge_document_id}/metadata", response_model=UpdateDocumentMetadataResponse)
def update_document_metadata(knowledge_document_id: str, req: UpdateDocumentMetadataRequest):
    """Update validity dates or status payload across all chunks of a knowledge document."""
    doc_id = knowledge_document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="knowledge_document_id is required.")

    updates = {field: getattr(req, field) for field in req.model_fields_set}
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one metadata field must be provided.",
        )

    try:
        matched_count = LegalIndexer.update_document_metadata(doc_id, updates)
        if matched_count == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document vectors not found.")
        return UpdateDocumentMetadataResponse(
            status=OperationStatus.SUCCESS,
            knowledge_document_id=doc_id,
            matched_count=matched_count,
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid metadata field or date format (expected YYYY-MM-DD).",
        ) from e
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unhandled error in update_document_metadata")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI vector service is temporarily unavailable.",
        ) from e


def _prepare_chat_attachments(
    req: ChatQueryRequest,
    deadline: float,
) -> ProcessedAttachments:
    """Validate and extract chat attachments synchronously under the shared request deadline."""
    try:
        return process_chat_attachments(req.attachments, deadline=deadline)
    except FileScanError as error:
        raise HTTPException(
            status_code=400 if str(error) == "FILE_SCAN_REJECTED" else 503,
            detail=str(error),
        ) from None
    except HTTPException:
        raise
    except (httpx.TimeoutException, TimeoutError) as e:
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


# API FLOW 3: Called by rag-query (.NET)
@router.post("/chat/query", response_model=ChatQueryResponse)
def chat_query(
    req: ChatQueryRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    deadline = time.monotonic() + float(settings.REQUEST_TIMEOUT_SECONDS)
    with request_trace("chat/query", enabled=debug_requested, run_id=x_run_id) as trace:
        with stage("total"):
            processed_attachments = _prepare_chat_attachments(req, deadline)
            response = _chat_query(
                req,
                deadline=deadline,
                processed_attachments=processed_attachments,
            )
        return _with_debug(response, trace)


def _format_sse_event(event_name: str, payload: dict) -> str:
    """Serialize one Server-Sent Events frame."""
    return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.post("/chat/query/stream")
def chat_query_stream(
    req: ChatQueryRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    """Stream real-time pipeline stages and the guardrail-validated final answer over SSE."""
    deadline = time.monotonic() + float(settings.REQUEST_TIMEOUT_SECONDS)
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
    if deadline is None:
        deadline = time.monotonic() + float(settings.REQUEST_TIMEOUT_SECONDS)
    if processed_attachments is None:
        processed_attachments = _prepare_chat_attachments(req, deadline)

    def _emit_stage(stage_name: str) -> None:
        if on_stage is not None:
            on_stage(stage_name)

    def _execute() -> ChatQueryResponse:
        _emit_stage("query_rewrite")
        with stage("query_rewrite"):
            rewrite_res = QueryRewriter.rewrite(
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
            analysis = ScopeRouter.analyze(
                effective_question,
                effective_tax_period,
                default_tax_period=default_tax_period,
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
                suggested_actions=suggest_actions(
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
                suggested_actions=suggest_actions(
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
            retrieved = TemporalRetriever.retrieve_for_chat(
                effective_question,
                p_start,
                p_end,
                canonical_query=getattr(analysis, "canonical_query", None),
                revenue_tier=business_context.revenue_tier if business_context else None,
            )
        record_chunks(retrieved)
        if time.monotonic() >= deadline:
            raise TimeoutError("Chat request deadline exceeded after retrieval.")
        if TemporalRetriever.has_unavailable_explicit_document(effective_question, retrieved, p_start, p_end):
            record_refusal("explicit_document_unavailable")
            return ChatQueryResponse(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.REJECTED,
                period_start=p_start,
                period_end=p_end,
                answer=INSUFFICIENT_KNOWLEDGE_ANSWER,
                citations=[],
                suggested_actions=suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=AnswerStatus.REJECTED,
                    period_start=p_start,
                    period_end=p_end,
                    business_context=business_context,
                ),
            )

        _emit_stage("generation")
        with stage("generation"):
            res = GroundedGenerator.generate_answer(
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
            suggested_actions=suggest_actions(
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
    except (httpx.TimeoutException, TimeoutError) as e:
        logger.warning("Timed out processing chat_query")
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI chat service timed out.") from e
    except Exception as e:
        logger.exception("Unhandled error in chat_query")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI chat service is temporarily unavailable.",
        ) from e


# API FLOW 4: Called by workflow (.NET)
@router.post("/drafting/generate", response_model=GenerateDraftResponse)
def draft_document(
    req: GenerateDraftRequest,
    debug_requested: bool = Depends(is_debug_trace_requested),
    x_run_id: str | None = Header(default=None, alias="X-Run-Id"),
):
    with request_trace("drafting/generate", enabled=debug_requested, run_id=x_run_id) as trace:
        with stage("total"):
            response = _draft_document(req)
        return _with_debug(response, trace)


def _draft_document(req: GenerateDraftRequest) -> GenerateDraftResponse:
    def _execute() -> GenerateDraftResponse:
        valid_start, valid_end = _validate_draft_period(req.period_start, req.period_end)
        _check_template_year(req.template_context, valid_start, valid_end)
        retrieval_query = build_draft_retrieval_query(req.snapshot_data, req.template_schema, req.template_context)
        with stage("retrieval"):
            retrieved = TemporalRetriever.retrieve(
                query=retrieval_query, period_start=valid_start, period_end=valid_end, limit=DRAFT_RETRIEVAL_LIMIT
            )
            # A tax return needs the rate clause for its revenue, or the tax amount cannot be computed.
            retrieved = TemporalRetriever.add_applicable_rate_clause(
                retrieved, draft_rate_revenue(req.snapshot_data, req.template_schema), valid_start, valid_end
            )
            retrieved = prioritize_draft_hits(
                retrieved,
                req.snapshot_data,
                req.template_schema,
                req.template_context.anchor_documents if req.template_context else None,
            )
        record_chunks(retrieved)
        context = format_context_chunks(retrieved)
        citations = build_citations(retrieved, include_text=False)

        with stage("generation"):
            result = DocumentDrafter.generate_draft(
                req.snapshot_data,
                req.template_schema,
                context,
                citations=citations,
                retrieved_hits=retrieved,
                template_context=req.template_context,
            )
        issues = result.get("issues", [])
        blocked = result["has_unauthorized_numbers"] or any(
            issue.severity == DraftIssueSeverity.BLOCKING for issue in issues
        )
        return GenerateDraftResponse(
            status=OperationStatus.NEEDS_REVIEW if blocked else OperationStatus.SUCCESS,
            content=result["content"],
            content_hash=result["content_hash"],
            has_unauthorized_numbers=result["has_unauthorized_numbers"],
            unauthorized_numbers=result["unauthorized_numbers"],
            citations=citations,
            has_grounding_issues=result.get("has_grounding_issues", False),
            issues=issues,
        )

    try:
        return run_with_total_timeout(_execute, float(settings.DRAFT_REQUEST_TIMEOUT_SECONDS))
    except HTTPException:
        raise
    except (httpx.TimeoutException, TimeoutError) as e:
        logger.warning("Timed out processing draft_document for document %s", req.document_id)
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI drafting service timed out.") from e
    except Exception as e:
        logger.exception("Unhandled error in draft_document for document %s", req.document_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI drafting service is temporarily unavailable.",
        ) from e


# API FLOW 1 (Step 3): Called by expert (.NET) to extract CV metadata only.
@router.post("/cv/extract", response_model=CvExtractResponse)
async def extract_cv_metadata(file: UploadFile = File(...), evidence_type: str = Form(...)):
    if evidence_type.strip().upper() != "CV":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only CV documents may be processed by AI.",
        )

    try:
        content = await read_cv_upload(file)
        return await run_in_threadpool(CvExtractor.extract, content=content, evidence_type=evidence_type)
    except FileScanError as error:
        raise HTTPException(
            status_code=400 if str(error) == "FILE_SCAN_REJECTED" else 503,
            detail=str(error),
        ) from None
    except AttachmentBudgetError:
        raise HTTPException(status_code=413, detail="CV_UPLOAD_SIZE_LIMIT") from None
    except HTTPException:
        raise
    except (httpx.TimeoutException, TimeoutError) as e:
        logger.warning("Timed out extracting document for group %s", evidence_type)
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="AI extraction timed out.") from e
    except Exception as e:
        logger.warning("Extraction error for group %s: %s", evidence_type, type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI CV screening service is temporarily unavailable.",
        ) from e
