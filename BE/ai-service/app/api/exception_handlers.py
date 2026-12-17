import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse

from app.schemas.errors import ErrorMessage

logger = logging.getLogger(__name__)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def handle_request_validation(request: Request, exc: RequestValidationError):
        for error in exc.errors():
            if error["type"] in ("attachment_count", "attachment_budget"):
                # Never echo Pydantic's raw input (which may contain complete files).
                return JSONResponse(
                    status_code=400 if error["type"] == "attachment_count" else 413,
                    content={"detail": error["msg"]},
                )
        if request.url.path.rstrip("/") in (
            "/api/v1/chat/query",
            "/api/v1/chat/query/stream",
            "/api/v1/chat/scope",
            "/api/v1/chat/documents/excerpt",
        ):
            # Unknown or malformed fields can contain a document or private text.
            return JSONResponse(status_code=422, content={"detail": "INVALID_CHAT_REQUEST"})
        return await request_validation_exception_handler(request, exc)

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception):
        logger.error(
            "Unhandled error for %s %s", request.method, request.url.path,
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": ErrorMessage.INTERNAL_ERROR},
        )
