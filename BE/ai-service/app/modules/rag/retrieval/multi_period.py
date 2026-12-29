"""Multi-period retrieval balancing (old period, new period, and transitional clauses)."""

import logging
from typing import Callable

from qdrant_client.models import FieldCondition, Filter, MatchText

from app.config import settings
from app.modules.rag.retrieval.context_expander import MAX_PROMPT_CHUNKS, _is_rate_definition_chunk
from app.modules.rag.query.period_parser import is_multi_year_period
from app.modules.rag.retrieval.reranker import rerank_score

logger = logging.getLogger(__name__)

_TRANSITIONAL_CLAUSE_QUERY = (
    "điều khoản chuyển tiếp quy định chuyển tiếp hiệu lực thi hành "
    "xử lý nợ thuế quyết toán thuế luật cũ luật mới"
)
_MAX_TRANSITIONAL_CLAUSES = 2


def _safe_hit_key(hit: object) -> object:
    """Return a collision-safe identity key for hits, including mock hits with id=None."""
    hid = getattr(hit, "id", None)
    if hid is not None:
        return hid
    p = getattr(hit, "payload", None) or {}
    return (
        p.get("knowledge_document_id"),
        p.get("article"),
        p.get("clause"),
        p.get("point"),
        p.get("part_index", 1),
        id(hit),
    )


def _is_old_period_hit(hit: object, period_start: str, period_end: str) -> bool:
    """Return True when the hit expired before period_end while overlapping period_start."""
    p = getattr(hit, "payload", None) or {}
    eff_to = str(p.get("effective_to") or "").strip()
    return bool(eff_to and period_start[:10] <= eff_to[:10] < period_end[:10])


def _is_new_period_hit(hit: object, period_end: str) -> bool:
    """Return True when the hit remains active at period_end (or has open-ended effective_to)."""
    p = getattr(hit, "payload", None) or {}
    eff_to = str(p.get("effective_to") or "").strip()
    return not eff_to or eff_to[:10] >= period_end[:10]


def _is_transitional_clause(hit: object) -> bool:
    """Return True when the chunk describes transitional provisions ('chuyển tiếp')."""
    p = getattr(hit, "payload", None) or {}
    combined = " ".join(
        str(p.get(k) or "") for k in ("article", "clause", "text_content")
    ).lower()
    return "chuyển tiếp" in combined


def fetch_transitional_clauses(
    query: str,
    hits: list,
    period_start: str,
    period_end: str,
    *,
    search_fn: Callable[[str, str, str, int], list],
    qdrant: object,
    temporal_filter_fn: Callable[..., Filter],
) -> list:
    """Fetch active transitional clauses for multi-year queries when none are already retrieved."""
    if not is_multi_year_period(period_start, period_end):
        return []
    if any(
        _is_new_period_hit(h, period_end) and _is_transitional_clause(h)
        for h in (hits or [])
    ):
        return []

    seen_keys = {_safe_hit_key(h) for h in (hits or [])}
    found: list = []

    try:
        candidates = search_fn(_TRANSITIONAL_CLAUSE_QUERY, period_start, period_end, settings.RAG_TRANSITION_CANDIDATES)
    except Exception:
        logger.debug("Transitional clause search failed", exc_info=True)
        candidates = []

    for h in candidates or []:
        key = _safe_hit_key(h)
        if (
            key not in seen_keys
            and _is_new_period_hit(h, period_end)
            and _is_transitional_clause(h)
        ):
            seen_keys.add(key)
            found.append(h)
            if len(found) >= _MAX_TRANSITIONAL_CLAUSES:
                return found

    if not found and hasattr(qdrant, "scroll"):
        try:
            base_filter = temporal_filter_fn(
                period_start, period_end, valid_at_end=True
            )
            pts, _ = qdrant.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=Filter(
                    must=[
                        *(base_filter.must or []),
                        FieldCondition(
                            key="text_content",
                            match=MatchText(text="chuyển tiếp"),
                        ),
                    ]
                ),
                limit=settings.RAG_TRANSITION_CANDIDATES,
                with_payload=True,
                with_vectors=False,
            )
            for pt in pts or []:
                key = _safe_hit_key(pt)
                if (
                    key not in seen_keys
                    and _is_transitional_clause(pt)
                    and _is_new_period_hit(pt, period_end)
                ):
                    seen_keys.add(key)
                    found.append(pt)
                    if len(found) >= _MAX_TRANSITIONAL_CLAUSES:
                        break
        except Exception:
            logger.debug("Transitional clause scroll fallback failed", exc_info=True)

    return found[:_MAX_TRANSITIONAL_CLAUSES]


def protect_multi_year_selection(
    selected: list, pool: list, period_start: str, period_end: str
) -> list:
    """Protect old-period, new-period, and active transitional chunks inside MAX_PROMPT_CHUNKS."""
    if not is_multi_year_period(period_start, period_end):
        return selected

    def _is_old(hit: object) -> bool:
        return _is_old_period_hit(hit, period_start, period_end)

    def _is_trans(hit: object) -> bool:
        return _is_new_period_hit(hit, period_end) and _is_transitional_clause(hit)

    def _is_new_non_trans(hit: object) -> bool:
        return _is_new_period_hit(hit, period_end) and not _is_transitional_clause(hit)

    result = list(selected)
    combined_pool: list = []
    seen_pool: set = set()
    for hit in [*result, *(pool or [])]:
        key = _safe_hit_key(hit)
        if key not in seen_pool:
            seen_pool.add(key)
            combined_pool.append(hit)

    old_target = min(2, sum(1 for h in combined_pool if _is_old(h)))
    new_non_trans_target = min(
        2, sum(1 for h in combined_pool if _is_new_non_trans(h))
    )
    trans_target = 1 if any(_is_trans(h) for h in combined_pool) else 0

    def _protected_indices(items: list) -> set[int]:
        protected: set[int] = set()
        for pred, target in (
            (_is_old, old_target),
            (_is_new_non_trans, new_non_trans_target),
            (_is_trans, trans_target),
        ):
            if target <= 0:
                continue
            matching = [i for i, h in enumerate(items) if pred(h)]
            matching.sort(
                key=lambda i: (
                    1 if any(_is_rate_definition_chunk(items[i])) else 0,
                    rerank_score(items[i]) or 0.0,
                    -i,
                ),
                reverse=True,
            )
            protected.update(matching[:target])
        return protected

    def _evict_one(items: list) -> None:
        protected = _protected_indices(items)
        unprotected = [i for i in range(len(items)) if i not in protected]
        if not unprotected:
            return
        non_rate = [
            i for i in unprotected if not any(_is_rate_definition_chunk(items[i]))
        ]
        candidates = non_rate if non_rate else unprotected
        weakest = min(
            candidates,
            key=lambda i: (rerank_score(items[i]) or 0.0, -i),
        )
        items.pop(weakest)

    def _candidate_rank(
        idx_and_hit: tuple[int, object],
    ) -> tuple[int, float, float, int]:
        idx, hit = idx_and_hit
        rs = rerank_score(hit)
        dense = float(getattr(hit, "score", 0.0) or 0.0)
        return (1 if rs is not None else 0, rs or 0.0, dense, -idx)

    for pred, target in (
        (_is_old, old_target),
        (_is_new_non_trans, new_non_trans_target),
        (_is_trans, trans_target),
    ):
        current_count = sum(1 for h in result if pred(h))
        if current_count >= target:
            continue
        selected_keys = {_safe_hit_key(h) for h in result}
        candidates = [
            (idx, h)
            for idx, h in enumerate(combined_pool)
            if pred(h) and _safe_hit_key(h) not in selected_keys
        ]
        candidates.sort(key=_candidate_rank, reverse=True)
        for _, cand in candidates[: target - current_count]:
            if len(result) >= MAX_PROMPT_CHUNKS:
                _evict_one(result)
            if len(result) < MAX_PROMPT_CHUNKS:
                result.append(cand)

    return result
