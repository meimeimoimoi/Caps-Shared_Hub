import logging
import re

from app.modules.rag.retrieval.reranker import (
    _format_hit_for_rerank,
    _prepare_rerank_query,
    rerank_score,
    set_rerank_score,
)

logger = logging.getLogger(__name__)

# Tuned for Qwen3-8B: up to 5 chunks and <= 9,500 chars (~2,800-3,200 tokens)
MAX_PROMPT_CHUNKS = 5
MAX_PROMPT_CHARS = 9500
EXPANSION_MIN_RERANK_SCORE = 0.5
SPLIT_PART_MIN_RERANK_SCORE = 0.20


def _hit_key(hit: object) -> object:
    hit_id = getattr(hit, "id", None)
    return hit_id if hit_id is not None else id(hit)


def _apply_prompt_budget(hits: list) -> list:
    """Keep up to MAX_PROMPT_CHUNKS and total length <= MAX_PROMPT_CHARS (always keeping at least 3 chunks)."""
    picked: list = []
    total_chars = 0
    for hit in hits:
        if len(picked) >= MAX_PROMPT_CHUNKS:
            break
        text_len = len(
            str((getattr(hit, "payload", None) or {}).get("text_content") or "")
        )
        if picked and len(picked) >= 3 and total_chars + text_len > MAX_PROMPT_CHARS:
            continue
        picked.append(hit)
        total_chars += text_len
    return picked


def format_context_for_qwen3(selected_hits: list) -> str:
    """
    1. Group chunks from the same document/Article/Clause sequentially by chunk_index.
    2. Explicitly attach validity range [Hiệu lực: ... -> ...] and amendment status so Qwen3-8B
       cleanly separates applicable periods within the tax period.
    """
    doc_priority: dict[str, int] = {}
    for h in selected_hits:
        doc_id = str(
            (getattr(h, "payload", None) or {}).get("knowledge_document_id") or ""
        )
        if doc_id not in doc_priority:
            doc_priority[doc_id] = len(doc_priority)

    ordered = sorted(
        selected_hits,
        key=lambda h: (
            doc_priority.get(
                str(
                    (getattr(h, "payload", None) or {}).get("knowledge_document_id")
                    or ""
                ),
                999,
            ),
            int((getattr(h, "payload", None) or {}).get("chunk_index") or 0),
            int((getattr(h, "payload", None) or {}).get("part_index") or 1),
        ),
    )

    blocks: list[str] = []
    for idx, hit in enumerate(ordered, start=1):
        p = getattr(hit, "payload", None) or {}
        eff_from = str(p.get("effective_from") or "")[:10]
        eff_to = str(p.get("effective_to") or "")[:10] or "đang có hiệu lực"
        doc_type = str(p.get("document_type") or "").strip()
        amends = str(p.get("amends") or "").strip()

        meta_line = f"[Nguồn {idx} | Hiệu lực: {eff_from} -> {eff_to}"
        if doc_type:
            meta_line += f" | Loại: {doc_type}"
        if amends:
            meta_line += f" | Sửa đổi/bổ sung: {amends}"
        meta_line += "]"

        text = str(p.get("text_content") or "").strip()
        blocks.append(f"{meta_line}\n{text}")

    return "\n\n---\n\n".join(blocks)


def select_prompt_chunks(
    question: str, ranked_hits: list, expansions: list, *, scorer: object
) -> list:
    """Keep top ranked hits and relevant expansions within Qwen3-8B chunk & char budget."""
    seen = {_hit_key(hit) for hit in ranked_hits}
    ranked_groups = {
        str((getattr(h, "payload", None) or {}).get("clause_group_id") or "")
        for h in ranked_hits
        if int((getattr(h, "payload", None) or {}).get("total_parts") or 1) > 1
    }
    ranked_groups.discard("")

    fresh: list = []
    for hit in expansions:
        if _hit_key(hit) not in seen:
            seen.add(_hit_key(hit))
            fresh.append(hit)

    probabilities = (
        scorer.score(
            _prepare_rerank_query(question),
            [_format_hit_for_rerank(hit) for hit in fresh],
        )
        if fresh
        else []
    )
    if probabilities is None:
        return _apply_prompt_budget(ranked_hits + fresh)

    is_general_principle_q = bool(
        re.search(
            r"\b(?:điều\s+kiện|nguyên\s+tắc|quy\s+định\s+chung)\b",
            question or "",
            re.IGNORECASE,
        )
    )
    kept: list = []
    for hit, probability in zip(fresh, probabilities):
        set_rerank_score(hit, probability)
        p = getattr(hit, "payload", None) or {}
        is_split_continuation = (
            int(p.get("total_parts") or 1) > 1
            and str(p.get("clause_group_id") or "") in ranked_groups
        )
        is_clause1_principle = (
            is_general_principle_q and str(p.get("clause") or "").strip() == "Khoản 1"
        )
        min_gate = (
            SPLIT_PART_MIN_RERANK_SCORE
            if (is_split_continuation or is_clause1_principle)
            else EXPANSION_MIN_RERANK_SCORE
        )
        if probability >= min_gate:
            kept.append(hit)
        else:
            logger.debug(
                "Expansion chunk dropped (rerank=%.3f, gate=%.2f)",
                probability,
                min_gate,
            )

    pool = ranked_hits + kept
    if any(rerank_score(hit) is None for hit in ranked_hits):
        return _apply_prompt_budget(pool)

    best_indices = sorted(
        range(len(pool)), key=lambda i: (rerank_score(pool[i]) or 0.0, -i), reverse=True
    )
    chosen_keys = {
        _hit_key(h) for h in _apply_prompt_budget([pool[i] for i in best_indices])
    }
    return [hit for hit in pool if _hit_key(hit) in chosen_keys]
