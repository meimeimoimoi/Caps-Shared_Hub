"""Internal document reader service. This entrypoint does not start the AI or retrieval stack."""

import logging
import os
import secrets
import time

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.api.body_limit import RequestBodyLimitMiddleware
from app.api.exception_handlers import register_exception_handlers
from app.api.file_job_cancellation import FileJobCancellationMiddleware
from app.core import chat_worker
from app.core.isolated_document_extractor import FileScanError, chat_worker_path
from app.modules.rag.query.attachment_processor import ChatAttachmentInput, process_chat_attachments
from app.modules.rag.query.chat_privacy import document_excerpts


class ReadChatDocumentsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=6000)
    attachments: list[ChatAttachmentInput] = Field(min_length=1)


class ReadChatDocumentsResponse(BaseModel):
    excerpt: str | None


def verify_reader_key(x_internal_key: str | None = Header(default=None)) -> None:
    expected = os.environ.get("CHAT_DOCUMENT_READER_KEY", "").strip()
    if not expected:
        raise HTTPException(status_code=503, detail="DOCUMENT_READER_UNAVAILABLE")
    if not x_internal_key or not secrets.compare_digest(expected.encode(), x_internal_key.encode()):
        raise HTTPException(status_code=401, detail="INVALID_INTERNAL_KEY")


app = FastAPI(title="Shared Hub Chat Document Reader", docs_url=None, redoc_url=None, openapi_url=None)
register_exception_handlers(app)
app.add_middleware(FileJobCancellationMiddleware)
app.add_middleware(RequestBodyLimitMiddleware)


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.get("/api/v1/chat/documents/capabilities", dependencies=[Depends(verify_reader_key)])
def capabilities(response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        if path := chat_worker_path():
            chat_worker.request(path)
    except (chat_worker.WorkerUnavailable, TimeoutError):
        raise HTTPException(status_code=503, detail="DOCUMENT_READER_UNAVAILABLE") from None
    return {"protocol": "chat-document-reader-v1"}


@app.post("/api/v1/chat/documents/excerpt", dependencies=[Depends(verify_reader_key)])
def read_chat_documents(request: ReadChatDocumentsRequest, response: Response) -> ReadChatDocumentsResponse:
    response.headers["Cache-Control"] = "no-store"
    try:
        documents: list[str] = []
        process_chat_attachments(request.attachments, deadline=time.monotonic() + 60, documents=documents)
        return ReadChatDocumentsResponse(excerpt=document_excerpts(request.question, documents))
    except FileScanError as error:
        if str(error) == "FILE_SCAN_REJECTED":
            raise HTTPException(status_code=400, detail="FILE_SCAN_REJECTED") from None
        raise HTTPException(status_code=503, detail="DOCUMENT_READER_UNAVAILABLE") from None
    except TimeoutError:
        raise HTTPException(status_code=504, detail="DOCUMENT_READER_TIMEOUT") from None
    except HTTPException:
        raise
    except Exception:
        logging.getLogger(__name__).warning("Chat document worker unavailable")
        raise HTTPException(status_code=503, detail="DOCUMENT_READER_UNAVAILABLE") from None
