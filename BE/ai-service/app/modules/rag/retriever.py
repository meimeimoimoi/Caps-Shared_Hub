import logging
import re
import time

from qdrant_client.models import (
    DatetimeRange,
    FieldCondition,
    Filter,
    IsEmptyCondition,
    IsNullCondition,
    MatchValue,
    PayloadField,
)

from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.core.models import embedding_model
from app.core.qdrant import qdrant_client, to_rfc3339
from app.modules.rag.context_expander import (
    _MAX_RATE_CLAUSES,
    _RATE_CLAUSE_QUERY,
    _is_rate_definition_chunk,
    _point_order,
    _rate_source_priority,
    _select_diverse_rate_clauses,
    drop_personal_tax_articles,
    ensure_applicable_rate_clause,
    fetch_missing_article_siblings,
    fetch_neighbour_points,
    fetch_reduction_clauses,
    needs_rate_clauses,
    select_prompt_chunks,
)
from app.modules.rag.reranker import (
    _CrossEncoderReranker,
    _cap_hits_per_document,
    _prepare_rerank_query,
    _prepare_search_query,
    _rerank_hits as _rerank_hits_impl,
    _reranker,
    _reranker_cpu_threads,
    reranker_status,
    warmup_reranker,
)
from app.schemas.statuses import DocumentStatus

logger = logging.getLogger(__name__)

_BASE_SCORE_FLOOR = 0.30
_DEFAULT_LIMIT = 6
DRAFT_RETRIEVAL_LIMIT = 10
_MIN_STRICT_HITS = 8
_VI_ACCENT_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.IGNORECASE,
)

_DOC_META_CACHE: tuple[float, dict[str, list[tuple[str, str, str]]]] | None = None
_DOC_META_TTL_SECONDS = 60.0


def _rerank_hits(
    query: str,
    hits: list,
    limit: int,
    *,
    use_cross_encoder: bool = True,
    period_end: str | None = None,
) -> list:
    """Delegate reranking while forwarding retriever._reranker so unit tests can patch it."""
    return _rerank_hits_impl(
        query,
        hits,
        limit,
        use_cross_encoder=use_cross_encoder,
        period_end=period_end,
        reranker=_reranker,
    )


def _fetch_missing_article_siblings(
    hits: list, period_start: str, period_end: str
) -> list:
    return fetch_missing_article_siblings(
        hits,
        period_start,
        period_end,
        qdrant=qdrant_client,
        temporal_filter_fn=_build_temporal_filter,
    )


def _fetch_neighbour_points(hits: list, period_start: str, period_end: str) -> list:
    return fetch_neighbour_points(
        hits,
        period_start,
        period_end,
        qdrant=qdrant_client,
        temporal_filter_fn=_build_temporal_filter,
    )


def _build_temporal_filter(
    period_start: str, period_end: str, *, valid_at_end: bool = False
) -> Filter:
    """Build Qdrant temporal filter for approved chunks active during the requested tax period."""
    rfc_start = to_rfc3339(period_start, is_end=False)
    rfc_end = to_rfc3339(period_end, is_end=True)
    lower = rfc_end if valid_at_end else rfc_start
    return Filter(
        must=[
            FieldCondition(
                key="status", match=MatchValue(value=DocumentStatus.APPROVED)
            ),
            FieldCondition(key="effective_from", range=DatetimeRange(lte=rfc_end)),
            Filter(
                should=[
                    FieldCondition(key="effective_to", range=DatetimeRange(gte=lower)),
                    IsEmptyCondition(is_empty=PayloadField(key="effective_to")),
                    IsNullCondition(is_null=PayloadField(key="effective_to")),
                ]
            ),
        ]
    )


def _load_doc_metadata_index() -> dict[str, list[tuple[str, str, str]]] | None:
    """Return {short_doc_no: [(status, effective_from, effective_to), ...]} cached briefly, or None if unavailable."""
    global _DOC_META_CACHE
    now = time.monotonic()
    if _DOC_META_CACHE is not None and now - _DOC_META_CACHE[0] < _DOC_META_TTL_SECONDS:
        return _DOC_META_CACHE[1]
    if not hasattr(qdrant_client, "scroll"):
        return None
    index: dict[str, list[tuple[str, str, str]]] = {}
    seen_keys: set[tuple[str, str, str, str]] = set()
    offset = None
    try:
        while True:
            pts, offset = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                limit=1000,
                offset=offset,
                with_payload=[
                    "document_number",
                    "status",
                    "effective_from",
                    "effective_to",
                ],
                with_vectors=False,
            )
            for pt in pts or []:
                p = getattr(pt, "payload", None) or {}
                doc_no = str(p.get("document_number") or "").strip()
                if not doc_no:
                    continue
                row = (
                    str(p.get("status") or ""),
                    str(p.get("effective_from") or "")[:10],
                    str(p.get("effective_to") or "")[:10],
                )
                for short in extract_document_numbers(doc_no):
                    key = (short, *row)
                    if key not in seen_keys:
                        seen_keys.add(key)
                        index.setdefault(short, []).append(row)
            if offset is None:
                break
    except Exception:
        return None
    _DOC_META_CACHE = (now, index)
    return index


class TemporalRetriever:
    @staticmethod
    def has_unavailable_explicit_document(
        question: str,
        hits: list,
        period_start: str,
        period_end: str,
    ) -> bool:
        """True when the question names a specific document number that is missing or expired for the period."""
        asked_refs = extract_document_numbers(question or "")
        if not asked_refs:
            return False
        doc_no_refs = {
            ref
            for h in (hits or [])
            for ref in extract_document_numbers(
                str((getattr(h, "payload", None) or {}).get("document_number") or "")
            )
        }
        missing_refs = asked_refs - doc_no_refs
        if not missing_refs:
            return False
        index = _load_doc_metadata_index()
        if index is None:
            return False
        referenced_in_hits = {
            ref
            for h in (hits or [])
            for field in ("document_title", "doc_title", "text_content")
            for ref in extract_document_numbers(
                str((getattr(h, "payload", None) or {}).get(field) or "")
            )
        }
        p_end = period_end[:10]
        for ref in missing_refs:
            entries = index.get(ref)
            if not entries:
                # Laws/resolutions may not be stored separately when an implementing decree in hits cites them.
                if ref in referenced_in_hits:
                    continue
                logger.info(
                    "Chat answer rejected: explicit document %s not found in knowledge base",
                    ref,
                )
                return True
            has_valid = any(
                status == DocumentStatus.APPROVED
                and (not eff_from or eff_from <= p_end)
                and (not eff_to or eff_to >= p_end)
                for status, eff_from, eff_to in entries
            )
            if not has_valid:
                logger.info(
                    "Chat answer rejected: explicit document %s expired/inactive for %s",
                    ref,
                    p_end,
                )
                return True
        return False

    @staticmethod
    def retrieve(
        query: str, period_start: str, period_end: str, limit: int = _DEFAULT_LIMIT
    ):
        effective_query = _prepare_search_query(query)
        candidate_limit = max(limit * 6, 40)
        hits = TemporalRetriever._search(
            effective_query, period_start, period_end, candidate_limit
        )
        return _rerank_hits(
            query, hits, limit, use_cross_encoder=True, period_end=period_end
        )

    @staticmethod
    def retrieve_for_chat(
        question: str,
        period_start: str,
        period_end: str,
        limit: int = _DEFAULT_LIMIT,
        canonical_query: str | None = None,
    ):
        """Retrieve ranked clauses for chat, expanding referenced same-article siblings and rate brackets."""
        use_canonical = bool((canonical_query or "").strip()) and not _VI_ACCENT_RE.search(question or "")
        search_query = canonical_query.strip() if use_canonical else question
        ranked = drop_personal_tax_articles(
            search_query,
            TemporalRetriever.retrieve(search_query, period_start, period_end, limit),
        )
        hits = ranked + _fetch_missing_article_siblings(
            ranked, period_start, period_end
        )
        hits = hits + _fetch_neighbour_points(hits, period_start, period_end)

        if needs_rate_clauses(question, hits):
            rate_candidates = TemporalRetriever._search(
                _RATE_CLAUSE_QUERY, period_start, period_end, 35
            )
            ranked_rates = _rerank_hits(
                _RATE_CLAUSE_QUERY,
                rate_candidates,
                18,
                use_cross_encoder=False,
                period_end=period_end,
            )
            ranked_rates = sorted(ranked_rates, key=_rate_source_priority, reverse=True)
            hits = hits + _select_diverse_rate_clauses(
                ranked_rates, hits, _MAX_RATE_CLAUSES
            )
        hits = hits + fetch_reduction_clauses(
            question,
            hits,
            period_start,
            period_end,
            search_fn=TemporalRetriever._search,
        )
        selected = select_prompt_chunks(
            search_query, ranked, hits[len(ranked) :], scorer=_reranker
        )
        return ensure_applicable_rate_clause(question, selected, hits)

    @staticmethod
    def _query(
        query_vector: list[float],
        temporal_filter: Filter,
        candidate_limit: int,
    ) -> list:
        if hasattr(qdrant_client, "search"):
            hits = qdrant_client.search(
                collection_name=settings.QDRANT_COLLECTION,
                query_vector=query_vector,
                query_filter=temporal_filter,
                limit=candidate_limit,
                score_threshold=_BASE_SCORE_FLOOR,
            )
            return list(hits)

        response = qdrant_client.query_points(
            collection_name=settings.QDRANT_COLLECTION,
            query=query_vector,
            query_filter=temporal_filter,
            limit=candidate_limit,
            score_threshold=_BASE_SCORE_FLOOR,
        )
        return list(response.points)

    @staticmethod
    def _search(
        effective_query: str,
        period_start: str,
        period_end: str,
        candidate_limit: int,
    ) -> list:
        query_vector = embedding_model.embed_query(effective_query)
        strict_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=True),
            candidate_limit,
        )
        strict_top = max(
            (float(getattr(h, "score", 0) or 0) for h in strict_hits), default=0.0
        )
        if len(strict_hits) >= _MIN_STRICT_HITS or (strict_hits and strict_top >= 0.55):
            return strict_hits

        broad_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=False),
            candidate_limit,
        )
        seen_ids = {getattr(h, "id", id(h)) for h in strict_hits}
        merged = list(strict_hits)
        for hit in broad_hits:
            hid = getattr(hit, "id", id(hit))
            if hid not in seen_ids:
                seen_ids.add(hid)
                merged.append(hit)
        return merged[:candidate_limit]
