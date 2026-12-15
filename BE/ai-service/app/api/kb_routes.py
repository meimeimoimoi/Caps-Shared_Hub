import logging

from fastapi import APIRouter, HTTPException, status

from app.schemas.ingestion_dto import (
    DeleteDocumentVectorsResponse,
    DocumentChunksResponse,
    IngestDocRequest,
    IngestDocResponse,
    ListCollectionDocumentsResponse,
    UpdateDocumentMetadataRequest,
    UpdateDocumentMetadataResponse,
)
from app.schemas.statuses import OperationStatus

router = APIRouter()
logger = logging.getLogger(__name__)


def _routes():
    from app.api import routes

    return routes


# API FLOW 2: Called by ingestion (.NET).
@router.post("/kb/chunk-and-embed", response_model=IngestDocResponse)
def chunk_and_embed(req: IngestDocRequest):
    r = _routes()
    try:
        chunks_to_index = r.LegalChunker.prepare_ingest_chunks(req)
        kb_chunks = r.LegalIndexer.index_to_qdrant(chunks_to_index)
        return IngestDocResponse(
            status=OperationStatus.SUCCESS,
            total_chunks=len(kb_chunks),
            kb_chunks=kb_chunks,
        )
    except r.ChunkValidationError as e:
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
    r = _routes()
    try:
        return ListCollectionDocumentsResponse(documents=r.LegalIndexer.list_documents())
    except Exception as e:
        logger.exception("Unhandled error in list_collection_documents")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI vector service is temporarily unavailable.",
        ) from e


@router.get("/kb/documents/{knowledge_document_id}/chunks", response_model=DocumentChunksResponse)
def list_document_chunks(knowledge_document_id: str):
    """Return every stored chunk of one knowledge document, in chunk order."""
    r = _routes()
    doc_id = knowledge_document_id.strip()
    try:
        chunks = r.LegalIndexer.list_document_chunks(doc_id)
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
    r = _routes()
    doc_id = knowledge_document_id.strip()
    if not doc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="knowledge_document_id is required.")

    try:
        deleted_count = r.LegalIndexer.delete_by_document_id(doc_id)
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
    r = _routes()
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
        matched_count = r.LegalIndexer.update_document_metadata(doc_id, updates)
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
