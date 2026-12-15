"""Opt-in per-request debug trace for the AI evaluation.

A grader sends ``X-Debug-Trace: 1`` with a valid ``X-Internal-Key``; the answer endpoints then add a
``debug`` object (retrieved chunks, drafts, check verdicts, refusal reason, models, stage timings) to the
response, so the server log is not needed. Every helper here is a no-op when no trace is active, so the
normal request path is unchanged. The trace and the run id live in context variables; the request
executor copies the context into its worker thread.
"""

from contextlib import contextmanager
from contextvars import ContextVar
import logging
import re
import time
import uuid

from app.config import settings

_TEXT_PREVIEW_CHARS = 300
_RAW_OUTPUT_MAX_CHARS = 4000
_MAX_LOG_LINES = 200
# Run ids end up in log lines, so only a short safe alphabet is accepted from the client.
_RUN_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,64}$")

_current_trace: ContextVar["DebugTrace | None"] = ContextVar("ai_debug_trace", default=None)
_current_run_id: ContextVar[str | None] = ContextVar("ai_run_id", default=None)


def clean_run_id(value: str | None) -> str | None:
    """Return the client run id when it is short and log-safe, else None."""
    candidate = (value or "").strip()
    return candidate if _RUN_ID_RE.fullmatch(candidate) else None


class DebugTrace:
    def __init__(self, run_id: str, endpoint: str) -> None:
        self.run_id = run_id
        self.endpoint = endpoint
        self.retrieved_chunks: list[dict] = []
        self.attempts: list[dict] = []
        self.guardrails: list[dict] = []
        self.refusal_reason: str | None = None
        self.rewritten_question: str | None = None
        self.available_tools: list[str] = []
        self.called_tools: list[str] = []
        self.tool_latency_ms: float | None = None
        self.timings_ms: dict[str, float] = {}
        self.log: list[str] = []

    def to_dict(self) -> dict:
        return {
            "run_id": self.run_id,
            "endpoint": self.endpoint,
            "models": {
                "llm": settings.LLM_MODEL,
                "embedding": settings.EMBEDDING_MODEL,
                "reranker": settings.RAG_RERANKER_MODEL if settings.RAG_RERANKER_ENABLED else None,
            },
            "retrieved_chunks": self.retrieved_chunks,
            "attempts": self.attempts,
            "guardrails": self.guardrails,
            "refusal_reason": self.refusal_reason,
            "rewritten_question": self.rewritten_question,
            "timings_ms": self.timings_ms,
            "log": self.log,
        }


def current_trace() -> DebugTrace | None:
    return _current_trace.get()


def current_run_id() -> str | None:
    return _current_run_id.get()


@contextmanager
def request_trace(endpoint: str, *, enabled: bool, run_id: str | None):
    """Bind the run id (for log tags) and, when enabled, a fresh trace to the current request context."""
    clean = clean_run_id(run_id)
    if enabled and not clean:
        clean = uuid.uuid4().hex[:12]
    trace = DebugTrace(clean, endpoint) if enabled else None
    trace_token = _current_trace.set(trace)
    run_token = _current_run_id.set(clean)
    try:
        yield trace
    finally:
        _current_trace.reset(trace_token)
        _current_run_id.reset(run_token)


@contextmanager
def stage(name: str):
    """Time one pipeline stage into the active trace."""
    trace = _current_trace.get()
    if trace is None:
        yield
        return
    started = time.perf_counter()
    try:
        yield
    finally:
        elapsed = round((time.perf_counter() - started) * 1000, 1)
        trace.timings_ms[name] = round(trace.timings_ms.get(name, 0.0) + elapsed, 1)


def record_chunks(hits: list) -> None:
    """Record the chunks handed to the model: reference, dense score, cross-encoder score, validity, preview."""
    trace = _current_trace.get()
    if trace is None:
        return
    # Imported here: the reranker module pulls in retrieval dependencies the trace does not otherwise need.
    from app.modules.rag.retrieval.reranker import rerank_score

    trace.retrieved_chunks = []
    for rank, hit in enumerate(hits, start=1):
        payload = getattr(hit, "payload", None) or {}
        raw_score = getattr(hit, "score", None)
        trace.retrieved_chunks.append(
            {
                "rank": rank,
                "legal_source_id": payload.get("legal_source_id"),
                "document_number": payload.get("document_number"),
                "article": payload.get("article"),
                "clause": payload.get("clause"),
                "point": payload.get("point"),
                "score_before_rerank": round(float(raw_score), 4) if isinstance(raw_score, (int, float)) else None,
                "score_after_rerank": rerank_score(hit),
                "effective_from": payload.get("effective_from"),
                "effective_to": payload.get("effective_to"),
                "text_preview": str(payload.get("text_content") or "")[:_TEXT_PREVIEW_CHARS],
            }
        )


def record_attempt(attempt: int, raw_output: str, llm_ms: float, **details) -> dict | None:
    """Record one model draft; returns the entry so later checks can attach their verdicts."""
    trace = _current_trace.get()
    if trace is None:
        return None
    entry = {
        "attempt": attempt,
        "llm_ms": round(llm_ms, 1),
        "raw_output": str(raw_output or "")[:_RAW_OUTPUT_MAX_CHARS],
        **details,
        "verdicts": [],
    }
    trace.attempts.append(entry)
    return entry


def record_verdict(attempt: int, code: str, reason: str | None, *, passed: bool = False) -> None:
    """Record a guardrail/validator verdict for an attempt (failed checks unless passed=True)."""
    trace = _current_trace.get()
    if trace is None:
        return
    verdict = {"attempt": attempt, "code": code, "passed": passed, "reason": reason}
    trace.guardrails.append(verdict)
    for entry in trace.attempts:
        if entry["attempt"] == attempt:
            entry["verdicts"].append({"code": code, "passed": passed, "reason": reason})


def record_refusal(reason: str) -> None:
    trace = _current_trace.get()
    if trace is not None:
        trace.refusal_reason = reason


def record_rewritten_question(rewritten_question: str | None) -> None:
    trace = _current_trace.get()
    if trace is not None:
        trace.rewritten_question = rewritten_question


def record_tool_calling(
    available_tools: list[str],
    called_tools: list[str],
    tool_latency_ms: float,
) -> None:
    """Record tool-calling availability, selections, and latency into the active trace."""
    trace = _current_trace.get()
    if trace is None:
        return
    rounded_ms = round(float(tool_latency_ms), 1)
    trace.available_tools = list(available_tools)
    trace.called_tools = list(called_tools)
    trace.tool_latency_ms = rounded_ms
    trace.timings_ms["tool_calling"] = rounded_ms
    if len(trace.log) < _MAX_LOG_LINES:
        avail = ",".join(trace.available_tools) or "-"
        called = ",".join(trace.called_tools) or "-"
        trace.log.append(
            f"INFO app.tools: available=[{avail}] called=[{called}] latency_ms={rounded_ms}"
        )


class RunIdLogFilter(logging.Filter):
    """Add ``run_tag`` (" [run=<id>]" or "") to every record so log lines can be split per run."""

    def filter(self, record: logging.LogRecord) -> bool:
        run_id = _current_run_id.get()
        record.run_tag = f" [run={run_id}]" if run_id else ""
        return True


class TraceLogCaptureHandler(logging.Handler):
    """Copy app log lines emitted during a traced request into the trace."""

    def emit(self, record: logging.LogRecord) -> None:
        trace = _current_trace.get()
        if trace is None or len(trace.log) >= _MAX_LOG_LINES:
            return
        try:
            trace.log.append(f"{record.levelname} {record.name}: {record.getMessage()}")
        except Exception:  # noqa: BLE001 - a bad log record must never break the request
            pass
