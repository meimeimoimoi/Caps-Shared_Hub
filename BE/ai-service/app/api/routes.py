from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.api.dependencies import verify_internal_key
from app.config import settings
from app.modules.cv_screening.extractor import CvExtractor
from app.modules.drafting.drafter import (
    DocumentDrafter,
    build_draft_retrieval_query,
    draft_rate_revenue,
    prioritize_draft_hits,
)
from app.modules.ingestion.chunker import ChunkValidationError, LegalChunker
from app.modules.ingestion.indexer import LegalIndexer
from app.modules.rag.generation.action_suggester import suggest_actions
from app.modules.rag.query.attachment_processor import ProcessedAttachments, process_chat_attachments
from app.modules.rag.generation.generator import (
    GroundedGenerator,
    build_citations,
    format_context_chunks,
)
from app.modules.rag.query.query_rewriter import QueryRewriter
from app.modules.rag.retrieval.retriever import DRAFT_RETRIEVAL_LIMIT, TemporalRetriever
from app.modules.rag.query.router import ScopeRouter

router = APIRouter(prefix="/api/v1", dependencies=[Depends(verify_internal_key)])


def _with_debug(response, trace):
    """Return the model unchanged, or as JSON with the trace appended when the caller asked for one."""
    if trace is None:
        return response
    return JSONResponse(content={**response.model_dump(mode="json"), "debug": trace.to_dict()})


from app.api.chat_routes import (  # noqa: E402
    _chat_query,
    _format_sse_event,
    _prepare_chat_attachments,
    chat_query,
    chat_query_stream,
    router as chat_router,
)
from app.api.cv_routes import (  # noqa: E402
    extract_cv_metadata,
    router as cv_router,
)
from app.api.draft_routes import (  # noqa: E402
    _check_template_year,
    _draft_document,
    _validate_draft_period,
    draft_document,
    router as draft_router,
)
from app.api.kb_routes import (  # noqa: E402
    chunk_and_embed,
    delete_document_vectors,
    list_collection_documents,
    list_document_chunks,
    router as kb_router,
    update_document_metadata,
)

router.include_router(kb_router)
router.include_router(chat_router)
router.include_router(draft_router)
router.include_router(cv_router)

__all__ = [
    "ChunkValidationError",
    "CvExtractor",
    "DRAFT_RETRIEVAL_LIMIT",
    "DocumentDrafter",
    "GroundedGenerator",
    "LegalChunker",
    "LegalIndexer",
    "ProcessedAttachments",
    "QueryRewriter",
    "ScopeRouter",
    "TemporalRetriever",
    "_check_template_year",
    "_chat_query",
    "_draft_document",
    "_format_sse_event",
    "_prepare_chat_attachments",
    "_validate_draft_period",
    "_with_debug",
    "build_citations",
    "build_draft_retrieval_query",
    "chat_query",
    "chat_query_stream",
    "chunk_and_embed",
    "delete_document_vectors",
    "draft_document",
    "draft_rate_revenue",
    "extract_cv_metadata",
    "format_context_chunks",
    "list_collection_documents",
    "list_document_chunks",
    "prioritize_draft_hits",
    "process_chat_attachments",
    "router",
    "settings",
    "suggest_actions",
    "update_document_metadata",
]
