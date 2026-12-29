"""Temporal retrieval orchestrator for legal chat and document drafting."""

import logging
import re
import threading
import weakref
from collections import OrderedDict

from qdrant_client.models import FieldCondition, Filter, MatchText

from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.core.models import embedding_model
from app.core.qdrant import qdrant_client
from app.modules.rag.retrieval.context_expander import (
    _MAX_RATE_CLAUSES,
    _RATE_CLAUSE_QUERY,
    _is_rate_definition_chunk,
    _point_order,
    _rate_source_priority,
    _select_diverse_rate_clauses,
    applicable_rate_clauses,
    drop_personal_tax_articles,
    ensure_applicable_rate_clause,
    ensure_applicable_reduction_clause,
    fetch_missing_article_siblings,
    fetch_neighbour_points,
    fetch_reduction_clauses,
    needs_rate_clauses,
    select_prompt_chunks,
)
from app.modules.rag.retrieval.explicit_ref_search import (
    _EXPLICIT_ARTICLE_RE,
    _EXPLICIT_CLAUSE_RE,
    _EXPLICIT_REF_LIMIT,
    fetch_explicit_reference_hits,
)
from app.modules.rag.retrieval.multi_period import (
    _MAX_TRANSITIONAL_CLAUSES,
    _TRANSITIONAL_CLAUSE_QUERY,
    _is_new_period_hit,
    _is_old_period_hit,
    _is_transitional_clause,
    _safe_hit_key,
    fetch_transitional_clauses,
    protect_multi_year_selection,
)
from app.modules.rag.query.period_parser import is_multi_year_period
from app.modules.rag.calculation.cit_calculator import EXPLICIT_CIT_RATE_RE
from app.modules.rag.query.tax_intent import TaxTreatment, asks_payable, normalize_terms, tax_treatment
from app.modules.rag.retrieval.context_budget import _apply_prompt_budget
from app.modules.rag.retrieval.reranker import (
    _CrossEncoderReranker,
    _is_appendix_chunk,
    _cap_hits_per_document,
    _prepare_rerank_query,
    _prepare_search_query,
    _reranker,
    _reranker_cpu_threads,
    rerank_score,
    reranker_status,
    warmup_reranker,
)
from app.modules.rag.retrieval.reranker import _rerank_hits as _rerank_hits_impl
from app.modules.rag.retrieval.temporal_filter import (
    _DOC_META_TTL_SECONDS,
    _DOC_REF_CACHE,
    _MAX_SPLIT_GROUP_FETCH,
    _build_temporal_filter,
    _dedup_hits,
    fetch_split_part_siblings,
    lookup_doc_metadata_for_ref,
)
from app.schemas.statuses import DocumentStatus

logger = logging.getLogger(__name__)

_BASE_SCORE_FLOOR = settings.RAG_BASE_SCORE_FLOOR
_DEFAULT_LIMIT = 6
DRAFT_RETRIEVAL_LIMIT = 10
_MIN_STRICT_HITS = settings.RAG_STRICT_MIN_HITS
_MAX_EMBED_QUERY_CHARS = 2000
_MID_PERIOD_QUOTA = 12
_EMBED_CACHE_MAXSIZE = 128

_EMBED_CACHE_LOCK = threading.Lock()
_EMBED_CACHE: OrderedDict[
    tuple[int, str], tuple[weakref.ref | None, list[float]]
] = OrderedDict()


def _clear_embed_cache() -> None:
    """Clear the thread-safe query embedding LRU cache (intended for unit test isolation)."""
    with _EMBED_CACHE_LOCK:
        _EMBED_CACHE.clear()


def _embed_query_cached(query_text: str) -> list[float]:
    """Embed query_text with a thread-safe LRU cache keyed by (id(embedding_model), query_text)."""
    model = embedding_model
    key = (id(model), query_text)
    with _EMBED_CACHE_LOCK:
        entry = _EMBED_CACHE.get(key)
        if entry is not None:
            model_ref, cached_vector = entry
            if model_ref is None or model_ref() is model:
                _EMBED_CACHE.move_to_end(key)
                return list(cached_vector)
            _EMBED_CACHE.pop(key, None)

    vector = list(model.embed_query(query_text))
    try:
        model_ref: weakref.ref | None = weakref.ref(model)
    except TypeError:
        model_ref = None

    with _EMBED_CACHE_LOCK:
        _EMBED_CACHE[key] = (model_ref, list(vector))
        _EMBED_CACHE.move_to_end(key)
        while len(_EMBED_CACHE) > _EMBED_CACHE_MAXSIZE:
            _EMBED_CACHE.popitem(last=False)

    return vector

_VI_ACCENT_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.IGNORECASE,
)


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


def _lookup_doc_metadata_for_ref(ref: str) -> list[tuple[str, str, str]] | None:
    return lookup_doc_metadata_for_ref(ref, qdrant=qdrant_client, cache=_DOC_REF_CACHE)


def _fetch_split_part_siblings(hits: list, period_start: str, period_end: str) -> list:
    return fetch_split_part_siblings(
        hits,
        period_start,
        period_end,
        qdrant=qdrant_client,
        temporal_filter_fn=_build_temporal_filter,
    )


def _fetch_explicit_reference_hits(
    query: str,
    query_vector: list[float],
    period_start: str,
    period_end: str,
) -> list:
    return fetch_explicit_reference_hits(
        query,
        query_vector,
        period_start,
        period_end,
        query_fn=TemporalRetriever._query,
        temporal_filter_fn=_build_temporal_filter,
    )


def _fetch_transitional_clauses(
    query: str, hits: list, period_start: str, period_end: str
) -> list:
    return fetch_transitional_clauses(
        query,
        hits,
        period_start,
        period_end,
        search_fn=TemporalRetriever._search,
        qdrant=qdrant_client,
        temporal_filter_fn=_build_temporal_filter,
    )


def _protect_multi_year_selection(
    selected: list, pool: list, period_start: str, period_end: str
) -> list:
    return protect_multi_year_selection(selected, pool, period_start, period_end)


class TemporalRetriever:
    @staticmethod
    def has_unavailable_explicit_document(
        question: str,
        hits: list,
        period_start: str,
        period_end: str,
    ) -> bool:
        """
        True when the user asks explicitly by document number and the document:
        - is not in the KB (and not referenced by retrieved guidance chunks), OR
        - has no validity window overlapping [period_start, period_end].
        """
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

        referenced_in_hits = {
            ref
            for h in (hits or [])
            for field in ("document_title", "doc_title", "text_content")
            for ref in extract_document_numbers(
                str((getattr(h, "payload", None) or {}).get(field) or "")
            )
        }

        p_start = period_start[:10]
        p_end = period_end[:10]

        for ref in missing_refs:
            entries = _lookup_doc_metadata_for_ref(ref)
            if entries is None:
                return False
            if not entries:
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
                and (not eff_to or eff_to >= p_start)
                for status, eff_from, eff_to in entries
            )
            if not has_valid:
                logger.info(
                    "Chat answer rejected: explicit document %s expired/inactive for %s..%s",
                    ref,
                    p_start,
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
            effective_query,
            period_start,
            period_end,
            candidate_limit,
            raw_query=query,
        )
        if is_multi_year_period(period_start, period_end) and limit > 1:
            old_hits = [
                h for h in hits if _is_old_period_hit(h, period_start, period_end)
            ]
            new_hits = [h for h in hits if _is_new_period_hit(h, period_end)]
            if old_hits and new_hits:
                old_ranked = _rerank_hits(
                    query, old_hits, limit, use_cross_encoder=True, period_end=None
                )
                new_ranked = _rerank_hits(
                    query,
                    new_hits,
                    limit,
                    use_cross_encoder=True,
                    period_end=period_end,
                )
                old_target = min(len(old_ranked), max(1, limit // 2))
                new_target = min(len(new_ranked), max(1, limit - old_target))
                merged: list = []
                seen_keys: set = set()

                def _append_unique(hit: object) -> None:
                    key = _safe_hit_key(hit)
                    if key not in seen_keys and len(merged) < limit:
                        seen_keys.add(key)
                        merged.append(hit)

                for i in range(max(old_target, new_target)):
                    if i < old_target:
                        _append_unique(old_ranked[i])
                    if i < new_target:
                        _append_unique(new_ranked[i])
                for hit in [*new_ranked[new_target:], *old_ranked[old_target:]]:
                    if len(merged) >= limit:
                        break
                    _append_unique(hit)
                return merged[:limit]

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
        revenue_tier: str | None = None,
    ):
        """Retrieve ranked clauses for chat, preserving mid-period changes, split chunks, siblings and rate brackets."""
        use_canonical = bool(
            (canonical_query or "").strip()
        ) and not _VI_ACCENT_RE.search(question or "")
        treatment = tax_treatment(question)
        search_query = normalize_terms(canonical_query.strip() if use_canonical and not treatment else question)

        if (treatment and not is_multi_year_period(period_start, period_end)
                and not extract_document_numbers(question) and not _EXPLICIT_ARTICLE_RE.search(question)):
            # Merge both candidate pools before scoring. Don't spend the prompt budget on
            # unrelated expenses just because they mention an employee.
            candidates = TemporalRetriever._search(
                _prepare_search_query(search_query), period_start, period_end, max(limit * 6, 40),
                raw_query=search_query,
            )
            ranked = TemporalRetriever._treatment_hits(treatment, candidates, period_start, period_end)
            parts = _fetch_split_part_siblings(ranked, period_start, period_end) if ranked else []
            return _apply_prompt_budget(_dedup_hits(ranked + parts))
        ranked = drop_personal_tax_articles(
            search_query,
            TemporalRetriever.retrieve(search_query, period_start, period_end, limit),
        )

        # Sequential expansion: split parts -> same-article siblings -> neighbour points
        split_parts = _fetch_split_part_siblings(ranked, period_start, period_end)
        base_expanded = _dedup_hits(ranked + split_parts)
        article_siblings = _fetch_missing_article_siblings(
            base_expanded, period_start, period_end
        )
        hits = _dedup_hits(base_expanded + article_siblings)
        neighbour_pts = _fetch_neighbour_points(hits, period_start, period_end)
        hits = _dedup_hits(hits + neighbour_pts)

        if needs_rate_clauses(search_query, hits):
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
            hits = _dedup_hits(
                hits
                + _select_diverse_rate_clauses(ranked_rates, hits, _MAX_RATE_CLAUSES)
            )

        hits = _dedup_hits(
            hits
            + fetch_reduction_clauses(
                search_query,
                hits,
                period_start,
                period_end,
                search_fn=TemporalRetriever._search,
            )
        )

        hits = _dedup_hits(
            hits
            + _fetch_transitional_clauses(
                search_query,
                hits,
                period_start,
                period_end,
            )
        )

        ranked_keys = {_safe_hit_key(h) for h in ranked}
        extra_hits = [h for h in hits if _safe_hit_key(h) not in ranked_keys]

        selected = select_prompt_chunks(
            search_query, ranked, extra_hits, scorer=_reranker
        )
        selected = ensure_applicable_rate_clause(
            search_query, selected, hits, revenue_tier=revenue_tier
        )
        selected = ensure_applicable_reduction_clause(search_query, selected, hits)
        # A rate clause alone does not substantiate the calculation method.
        if (EXPLICIT_CIT_RATE_RE.search(question)
                and asks_payable(question)
                and not is_multi_year_period(period_start, period_end)
                and not extract_document_numbers(question) and not _EXPLICIT_ARTICLE_RE.search(question)):
            method = next(filter(is_cit_method, hits), None) or next(filter(
                is_cit_method, TemporalRetriever._search(_METHOD_QUERY, period_start, period_end, 20)
            ), None)
            if method:
                rates = [hit for hit in selected if any(_is_rate_definition_chunk(hit))]
                selected = _apply_prompt_budget(_dedup_hits([method, *rates, *selected]))
        return _protect_multi_year_selection(selected, hits, period_start, period_end)

    @staticmethod
    def retrieve_for_part(question: str, period_start: str, period_end: str, *, revenue_tier: str | None):
        """Bound per-part work while retaining explicit-document and period protections."""
        if (tax_treatment(question) or asks_payable(question) or extract_document_numbers(question)
                or _EXPLICIT_ARTICLE_RE.search(question) or is_multi_year_period(period_start, period_end)):
            return TemporalRetriever.retrieve_for_chat(
                question, period_start, period_end, revenue_tier=revenue_tier,
            )
        query = normalize_terms(question)
        candidates = TemporalRetriever._search(
            _prepare_search_query(query), period_start, period_end, max(_DEFAULT_LIMIT * 6, 40), raw_query=query,
        )
        ranked = _rerank_hits(query, candidates, _DEFAULT_LIMIT, use_cross_encoder=False, period_end=period_end)
        ranked = drop_personal_tax_articles(query, ranked)
        parts = _fetch_split_part_siblings(ranked, period_start, period_end) if ranked else []
        return _apply_prompt_budget(_dedup_hits(ranked + parts))

    @staticmethod
    def retrieve_cit_evidence(period_start: str, period_end: str, *, needs_base: bool) -> list:
        """Retrieve each calculation dependency separately under the same temporal filter."""
        plan = [(_METHOD_QUERY, is_cit_method), (_RATE_CLAUSE_QUERY, _is_cit_rate)]
        if needs_base:
            plan.append((_BASE_QUERY, is_cit_base))
        pool = []
        for query, supports in plan:
            if supports is not _is_cit_rate and any(supports(h) for h in pool):
                continue
            for hit in TemporalRetriever._search(query, period_start, period_end, settings.CIT_RETRIEVAL_CANDIDATES):
                p = hit.payload or {}
                if not p.get("legal_source_id") or not p.get("document_number"):
                    continue
                if (str(p.get("effective_from") or "")[:10] > period_end
                        or str(p.get("effective_to") or "9999-12-31")[:10] < period_end):
                    continue
                if any(check(hit) for _, check in plan):
                    pool.append(hit)
        return _dedup_hits(pool)

    @staticmethod
    def _treatment_hits(treatment: TaxTreatment, primary: list, period_start: str, period_end: str) -> list:
        """Find direct provisions even when generic salary/expense chunks dominate the vector search."""
        query = treatment.search_terms()
        temporal = _build_temporal_filter(period_start, period_end)
        tax_filter = Filter(should=[
            FieldCondition(key="text_content", match=MatchText(text=term))
            for term in (treatment.full_name, treatment.tax)
        ])
        candidates = TemporalRetriever._query(
            _embed_query_cached(query), Filter(must=[temporal, tax_filter]), 24, score_threshold=None,
        )
        direct = [
            hit for hit in _dedup_hits(primary + candidates)
            if not _is_appendix_chunk(hit)
            and treatment.supported_topics((hit.payload or {}).get("text_content") or "")
        ]
        if not direct:
            return []
        ranked = _rerank_hits(query, direct, 3, period_end=period_end)
        # A rule and its exception can occur beyond the cross-encoder's token window.
        specific = [
            hit for hit in direct
            if treatment.payroll_exception(hit.payload.get("text_content", ""))
        ]
        return _dedup_hits(specific + ranked)[:3]

    @staticmethod
    def add_applicable_rate_clause(
        hits: list, revenue_vnd: float | None, period_start: str, period_end: str
    ) -> list:
        """Append the rate clause that applies to this revenue when the hits do not hold it (drafting)."""
        if revenue_vnd is None or applicable_rate_clauses(revenue_vnd, hits):
            return hits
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
        picked = applicable_rate_clauses(revenue_vnd, hits + ranked_rates)
        known = {getattr(h, "id", None) for h in hits}
        extra = next((h for h in picked if getattr(h, "id", None) not in known), None)
        return hits + [extra] if extra is not None else hits

    @staticmethod
    def _query(
        query_vector: list[float],
        temporal_filter: Filter,
        candidate_limit: int,
        *,
        score_threshold: float | None = _BASE_SCORE_FLOOR,
    ) -> list:
        if hasattr(qdrant_client, "search"):
            hits = qdrant_client.search(
                collection_name=settings.QDRANT_COLLECTION,
                query_vector=query_vector,
                query_filter=temporal_filter,
                limit=candidate_limit,
                score_threshold=score_threshold,
            )
            return list(hits)

        response = qdrant_client.query_points(
            collection_name=settings.QDRANT_COLLECTION,
            query=query_vector,
            query_filter=temporal_filter,
            limit=candidate_limit,
            score_threshold=score_threshold,
        )
        return list(response.points)

    @staticmethod
    def _search(
        effective_query: str,
        period_start: str,
        period_end: str,
        candidate_limit: int,
        *,
        raw_query: str | None = None,
    ) -> list:
        embed_query = effective_query
        if len(embed_query) > _MAX_EMBED_QUERY_CHARS:
            logger.warning(
                "Truncating embedding query from %d to %d chars to stay within embedding context",
                len(embed_query),
                _MAX_EMBED_QUERY_CHARS,
            )
            embed_query = embed_query[:_MAX_EMBED_QUERY_CHARS]
        query_vector = _embed_query_cached(embed_query)

        # 1. Explicit document / article / form reference lane
        explicit_hits = _fetch_explicit_reference_hits(
            raw_query or effective_query,
            query_vector,
            period_start,
            period_end,
        )

        # 2. Primary lane: active at period_end
        strict_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=True),
            candidate_limit,
        )

        # 3. Mid-period transition lane: chunks valid earlier in the period that expired before period_end
        mid_period_hits: list = []
        if period_start[:10] < period_end[:10]:
            mid_period_hits = TemporalRetriever._query(
                query_vector,
                _build_temporal_filter(
                    period_start,
                    period_end,
                    mid_period_expired_only=True,
                ),
                min(_MID_PERIOD_QUOTA, candidate_limit),
            )

        merged = _dedup_hits(explicit_hits + strict_hits + mid_period_hits)

        strict_top = max(
            (float(getattr(h, "score", 0) or 0) for h in strict_hits), default=0.0
        )
        max_merged = candidate_limit + len(explicit_hits) + len(mid_period_hits)
        if len(merged) >= _MIN_STRICT_HITS or (strict_hits and strict_top >= settings.RAG_STRICT_MIN_SCORE):
            return merged[:max_merged]

        # 4. Expanded fallback when results remain too sparse
        broad_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=False),
            candidate_limit,
        )
        return _dedup_hits(merged + broad_hits)[:max_merged]


_BASE_QUERY = "Xác định thu nhập chịu thuế TNDN doanh thu trừ chi phí được trừ cộng thu nhập khác"
_METHOD_QUERY = "Phương pháp tính số thuế thu nhập doanh nghiệp phải nộp trong kỳ theo thu nhập tính thuế và thuế suất"


def _cit_body(hit) -> str:
    text = " ".join(str(hit.payload.get("text_content") or "").lower().split())
    if "thu nhập doanh nghiệp" not in text and "tndn" not in text:
        return ""
    return text.split("nội dung:")[-1]


def _is_cit_rate(hit) -> bool:
    return any(_is_rate_definition_chunk(hit))


def is_cit_method(hit) -> bool:
    text = _cit_body(hit)
    return all(token in text for token in ("thu nhập tính thuế", "thuế suất", "phải nộp")) and any(
        op in text for op in ("nhân với", "nhân thuế suất", "nhân (", "×", " x ")
    )


def is_cit_base(hit) -> bool:
    text = _cit_body(hit)
    return all(token in text for token in ("thu nhập chịu thuế", "doanh thu", "chi phí được trừ", "thu nhập khác"))


__all__ = [
    "DRAFT_RETRIEVAL_LIMIT",
    "TemporalRetriever",
    "_CrossEncoderReranker",
    "_cap_hits_per_document",
    "_clear_embed_cache",
    "_is_rate_definition_chunk",
    "_point_order",
    "_prepare_rerank_query",
    "_prepare_search_query",
    "_rate_source_priority",
    "_reranker",
    "_reranker_cpu_threads",
    "needs_rate_clauses",
    "reranker_status",
    "warmup_reranker",
]
