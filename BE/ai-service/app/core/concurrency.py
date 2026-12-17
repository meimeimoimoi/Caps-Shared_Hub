from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
import contextvars
import threading
import time

from app.config import settings

_REQUEST_EXECUTOR = ThreadPoolExecutor(max_workers=8, thread_name_prefix="ai-req")
_OLLAMA_SEMAPHORE = threading.BoundedSemaphore(max(1, settings.OLLAMA_MAX_CONCURRENCY))
_REQUEST_DEADLINE: contextvars.ContextVar[float | None] = contextvars.ContextVar(
    "_REQUEST_DEADLINE", default=None
)


def get_request_deadline() -> float | None:
    """Return the active monotonic request deadline for the current context, if any."""
    return _REQUEST_DEADLINE.get()


def remaining_timeout(
    default_timeout: float,
    deadline: float | None = None,
    *,
    min_timeout: float = 1.0,
) -> float:
    """Clamp default_timeout against the active monotonic deadline without dropping below min_timeout."""
    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is None:
        return float(default_timeout)
    return min(float(default_timeout), max(float(min_timeout), effective_deadline - time.monotonic()))


def run_with_total_timeout(fn, timeout_seconds: float):
    """Limit concurrent Ollama load and enforce a hard wall-clock budget per request."""
    if timeout_seconds <= 0:
        raise TimeoutError("Total request timeout exceeded.")

    deadline = time.monotonic() + float(timeout_seconds)

    def _guarded():
        token = _REQUEST_DEADLINE.set(deadline)
        try:
            acquire_timeout = deadline - time.monotonic()
            if acquire_timeout <= 0 or not _OLLAMA_SEMAPHORE.acquire(timeout=acquire_timeout):
                raise TimeoutError("Timed out waiting for available AI worker slot.")
            try:
                if time.monotonic() >= deadline:
                    raise TimeoutError("Total request timeout exceeded.")
                return fn()
            finally:
                _OLLAMA_SEMAPHORE.release()
        finally:
            _REQUEST_DEADLINE.reset(token)

    # Copy the request context so the debug trace, deadline, and run id log tag reach the worker thread.
    future = _REQUEST_EXECUTOR.submit(contextvars.copy_context().run, _guarded)
    try:
        remaining_wait = max(0.0, deadline - time.monotonic())
        return future.result(timeout=remaining_wait)
    except FuturesTimeoutError as e:
        future.cancel()
        raise TimeoutError("Total request timeout exceeded.") from e
