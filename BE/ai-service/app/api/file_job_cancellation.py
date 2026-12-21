"""Stop native file jobs when their HTTP request is cancelled or disconnected."""
import asyncio
from contextlib import suppress
from threading import Event

from app.core.file_job_context import current_file_cancel


class FileJobCancellationMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        paths = {"/api/v1/chat/query", "/api/v1/chat/query/stream", "/api/v1/cv/extract"}
        if scope["type"] != "http" or scope.get("path", "").rstrip("/") not in paths:
            return await self.app(scope, receive, send)
        cancelled = Event()
        token = current_file_cancel.set(cancelled)
        watcher = None

        async def watch_disconnect():
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    cancelled.set()
                    return message

        async def receive_body():
            nonlocal watcher
            if watcher is not None:
                # A single reader owns the underlying receive channel after the final body chunk.
                return await asyncio.shield(watcher)
            message = await receive()
            if message["type"] == "http.disconnect":
                cancelled.set()
            elif message["type"] == "http.request" and not message.get("more_body", False):
                watcher = asyncio.create_task(watch_disconnect())
            return message

        try:
            await self.app(scope, receive_body, send)
        finally:
            cancelled.set()
            if watcher is not None:
                watcher.cancel()
                with suppress(asyncio.CancelledError):
                    await watcher
            current_file_cancel.reset(token)
