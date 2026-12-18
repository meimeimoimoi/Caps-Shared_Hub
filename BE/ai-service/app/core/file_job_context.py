"""Per-request cancellation shared with bounded file-worker calls."""
from contextvars import ContextVar
from threading import Event

current_file_cancel: ContextVar[Event | None] = ContextVar("current_file_cancel", default=None)
