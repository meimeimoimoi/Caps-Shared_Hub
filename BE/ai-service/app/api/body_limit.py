"""Bound relevant ASGI request bodies before JSON or multipart buffering."""

from fastapi import HTTPException
from starlette.responses import JSONResponse
from starlette.formparsers import MultiPartException

from app.core.upload_limits import CHAT_DOCUMENT_REQUEST_MAX_BYTES, CHAT_REQUEST_MAX_BYTES, CV_REQUEST_MAX_BYTES


class RequestBodyLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") != "POST":
            return await self.app(scope, receive, send)
        path = scope.get("path", "").rstrip("/")
        if path in ("/api/v1/chat/query", "/api/v1/chat/query/stream", "/api/v1/chat/scope"):
            limit = CHAT_REQUEST_MAX_BYTES
        elif path == "/api/v1/chat/documents/excerpt":
            limit = CHAT_DOCUMENT_REQUEST_MAX_BYTES
        elif path == "/api/v1/cv/extract":
            limit = CV_REQUEST_MAX_BYTES
        else:
            return await self.app(scope, receive, send)
        for name, value in scope.get("headers", []):
            if name.lower() == b"content-length" and value.isdigit():
                if len(value) > 20 or int(value) > limit:
                    return await JSONResponse(status_code=413, content={"detail": "REQUEST_SIZE_LIMIT"})(scope, receive, send)

        received = 0
        exceeded = False

        async def bounded_receive():
            nonlocal received, exceeded
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    exceeded = True
                    if path == "/api/v1/cv/extract":
                        # Starlette closes partially spooled files on this exception.
                        raise MultiPartException("REQUEST_SIZE_LIMIT")
                    raise HTTPException(status_code=413, detail="REQUEST_SIZE_LIMIT")
            return message

        async def bounded_send(message):
            if exceeded and message["type"] == "http.response.start":
                message = {**message, "status": 413}
            await send(message)

        await self.app(scope, bounded_receive, bounded_send)
