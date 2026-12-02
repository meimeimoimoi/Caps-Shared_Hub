"""Verbatim source quote fallback when grounded generation cannot pass checks."""

import logging

from app.core.legal_refs import extract_document_numbers
from app.modules.rag.formatting import (
    _ModelAnswer,
    _format_three_part_answer,
    _outcome,
    build_citations,
)
from app.modules.rag.guardrails import (
    allowed_document_numbers_from_chunks,
    asks_for_evasion,
    shares_question_topic,
)
from app.modules.rag.reranker import rerank_score
from app.schemas.statuses import AnswerStatus

logger = logging.getLogger(__name__)

# The top chunk is quoted instead of refusing when the cross-encoder scored it at least this high.
QUOTE_FALLBACK_MIN_RERANK_SCORE = 0.6
_QUOTE_FALLBACK_MAX_CHARS = 1500
_QUOTE_FALLBACK_LEAD = (
    "Đoạn căn cứ liên quan trực tiếp nhất đến câu hỏi quy định nguyên văn như sau [1]:"
)


def _chunk_body(hit) -> str:
    """Chunk text without the "Document — Điều — Khoản" breadcrumb line."""
    text = str((hit.payload or {}).get("text_content") or "").strip()
    lines = text.split("\n", 1)
    body = lines[1].strip() if len(lines) == 2 and " — " in lines[0] else text
    if len(body) > _QUOTE_FALLBACK_MAX_CHARS:
        body = body[:_QUOTE_FALLBACK_MAX_CHARS].rsplit(" ", 1)[0] + " ..."
    return body


def _quote_top_source(
    question: str,
    retrieved_chunks: list,
    period_str: str,
    reason: str,
    preferred_chunks: list | None = None,
) -> dict | None:
    """Quote the top chunk verbatim instead of refusing, when it is strongly relevant to the question.

    The model sometimes declares a question not answerable, or keeps failing checks, while the best chunk
    states the rule directly. Evasion requests and questions naming a document that was not retrieved
    are still refused.
    """
    preferred_candidates = [
        (chunk, rerank_score(chunk))
        for chunk in (preferred_chunks or [])
        if (rerank_score(chunk) or -1.0) >= QUOTE_FALLBACK_MIN_RERANK_SCORE
    ]
    if preferred_candidates:
        top, score = max(preferred_candidates, key=lambda pair: pair[1])
    else:
        top = retrieved_chunks[0]
        score = rerank_score(top)
    if score is None or score < QUOTE_FALLBACK_MIN_RERANK_SCORE:
        return None
    if asks_for_evasion(question) or not shares_question_topic(question, top):
        return None
    if extract_document_numbers(question) - allowed_document_numbers_from_chunks(
        retrieved_chunks
    ):
        return None
    body = _chunk_body(top)
    if not body:
        return None
    logger.info(
        "Chat answer quoted the top source instead of refusing (reason=%s, rerank=%.3f)",
        reason,
        score,
    )
    answer = _ModelAnswer(conclusion=f'{_QUOTE_FALLBACK_LEAD}\n"{body}"')
    return _outcome(
        AnswerStatus.ANSWERED,
        _format_three_part_answer(answer, question, [top], period_str),
        build_citations([top], include_text=True),
    )
