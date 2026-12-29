from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.retrieval.reranker_features import (  # noqa: F401
    _APPENDIX_QUERY_RE,
    _ASKS_SUB_SCHEDULE_RE,
    _BARE_TNDN_INLINE_RE,
    _BM25_TOKEN_RE,
    _CONCEPT_SYNONYM_EXPANSIONS,
    _FORM_CODE_RE,
    _GENERAL_FRAMEWORK_TITLE_RE,
    _LEADING_DOC_NUMBER_LINE_RE,
    _LINE_ITEM_CODE_RE,
    _PRIMARY_FORM_CODE_RE,
    _PRIMARY_RETURN_QUERY_RE,
    _QUESTION_NOISE_SUFFIX_RE,
    _RRF_K,
    _SECTOR_SCOPED_TITLES,
    _SECTOR_SCOPED_TITLE_RES,
    _SUB_SCHEDULE_CODE_RE,
    _THUE_TNDN_INLINE_RE,
    _UNACCENTED_TERM_EXPANSIONS,
    _compute_hybrid_rrf,
    _extract_body_only,
    _format_hit_for_rerank,
    _hit_matches_explicit_doc,
    _hit_matches_form_codes,
    _hit_matches_line_items,
    _is_appendix_chunk,
    _is_primary_return_appendix,
    _is_sector_mismatch,
    _is_sub_schedule_appendix,
    _is_valid_at_period_end,
    _normalize_form_code,
    _prepare_rerank_query,
    _prepare_search_query,
    _sector_scoped_questions,
    _strip_question_noise,
    _tokenize_bm25,
)
from app.modules.rag.retrieval.reranker_model import (  # noqa: F401
    _RERANKER_BATCH_SIZE,
    _RERANKER_MAX_LENGTH,
    _CrossEncoderReranker,
    _reranker,
    _reranker_cpu_threads,
    _resolve_reranker_device,
    reranker_status,
    warmup_reranker,
)

_RERANK_MIN_PROB = settings.RAG_RERANK_MIN_PROB
_MAX_CHUNKS_PER_DOCUMENT = settings.RAG_MAX_CHUNKS_PER_DOCUMENT
_RERANK_SHORTLIST_SIZE = settings.RAG_RERANK_SHORTLIST_SIZE
_MID_PERIOD_EXPIRED_PENALTY = settings.RAG_MID_PERIOD_EXPIRED_PENALTY
_APPENDIX_NON_FORM_PENALTY = settings.RAG_APPENDIX_NON_FORM_PENALTY
_SECTOR_MISMATCH_PENALTY = settings.RAG_SECTOR_MISMATCH_PENALTY
# Payload key holding the cross-encoder probability of a hit for the question it was ranked for.
RERANK_SCORE_KEY = "rerank_score"


def set_rerank_score(hit: object, probability: float) -> None:
    """Keep the cross-encoder probability on the hit so later stages can gate on it."""
    payload = getattr(hit, "payload", None)
    if isinstance(payload, dict):
        payload[RERANK_SCORE_KEY] = round(float(probability), 4)


def rerank_score(hit: object) -> float | None:
    """The cross-encoder probability stored on the hit, or None when the cross-encoder did not score it."""
    payload = getattr(hit, "payload", None) or {}
    value = payload.get(RERANK_SCORE_KEY) if isinstance(payload, dict) else None
    return float(value) if isinstance(value, (int, float)) else None


def _cap_hits_per_document(ranked_hits: list, limit: int) -> list:
    """Preserve rank order while capping chunks per document, refilling from overflow if slots remain."""
    if limit <= 0:
        return []
    doc_cap = min(_MAX_CHUNKS_PER_DOCUMENT, max(limit - 1, 1))
    picked: list = []
    overflow: list = []
    per_doc: dict[str, int] = {}
    for hit in ranked_hits:
        doc_no = str(
            (getattr(hit, "payload", None) or {}).get("document_number") or ""
        ).lower()
        if doc_no and per_doc.get(doc_no, 0) >= doc_cap:
            overflow.append(hit)
            continue
        per_doc[doc_no] = per_doc.get(doc_no, 0) + 1
        picked.append(hit)
        if len(picked) >= limit:
            return picked
    return picked + overflow[: limit - len(picked)]


def _rerank_hits(
    query: str,
    hits: list,
    limit: int,
    *,
    use_cross_encoder: bool = True,
    period_end: str | None = None,
    reranker: _CrossEncoderReranker | None = None,
) -> list:
    """Stage-1 Hybrid RRF shortlist followed by Stage-2 Neural Cross-Encoder reranking."""
    if not hits:
        return []

    asked_doc_refs = extract_document_numbers(query or "")
    asks_appendix = bool(_APPENDIX_QUERY_RE.search(query or ""))
    asked_form_codes = {
        _normalize_form_code(m) for m in _FORM_CODE_RE.findall(query or "")
    }
    asked_line_items = {
        m.upper() for m in _LINE_ITEM_CODE_RE.findall(query or "")
    }
    asks_primary_return = bool(
        _PRIMARY_RETURN_QUERY_RE.search(query or "")
        and not asked_form_codes
        and not _ASKS_SUB_SCHEDULE_RE.search(query or "")
    )

    # Never drop documents explicitly named by document number
    if not asks_appendix:
        non_appendix = [
            h
            for h in hits
            if not _is_appendix_chunk(h) or _hit_matches_explicit_doc(h, asked_doc_refs)
        ]
        if len(non_appendix) >= limit:
            hits = non_appendix

    ascii_query = strip_vietnamese_accents((query or "").lower())
    general_hits = [
        h
        for h in hits
        if not _is_sector_mismatch(h, ascii_query)
        or _hit_matches_explicit_doc(h, asked_doc_refs)
    ]
    if len(general_hits) >= limit:
        hits = general_hits

    rerank_query = _prepare_rerank_query(query)
    bm25_query = _prepare_search_query(query)
    bm25_passages = [
        f"{(getattr(h, 'payload', None) or {}).get('document_number', '')} {_format_hit_for_rerank(h)}"
        for h in hits
    ]
    ce_passages = [_format_hit_for_rerank(h) for h in hits]
    rrf_scores = _compute_hybrid_rrf(bm25_query, hits, bm25_passages)

    shortlist_size = min(len(hits), max(limit + 2, _RERANK_SHORTLIST_SIZE))
    shortlist_indices = sorted(
        range(len(hits)),
        key=lambda i: (rrf_scores[i], -i),
        reverse=True,
    )[:shortlist_size]
    seen = set(shortlist_indices)

    if asked_form_codes or asked_doc_refs or asked_line_items:
        explicit_added = 0
        for idx, hit in enumerate(hits):
            if idx in seen:
                continue
            is_form_hit = _hit_matches_form_codes(hit, asked_form_codes)
            is_line_item_hit = _hit_matches_line_items(hit, asked_line_items)
            is_doc_hit = (
                _hit_matches_explicit_doc(hit, asked_doc_refs) and explicit_added < settings.RAG_EXPLICIT_HIT_LIMIT
            )
            if is_form_hit or is_line_item_hit or is_doc_hit:
                shortlist_indices.append(idx)
                seen.add(idx)
                if is_doc_hit:
                    explicit_added += 1

    active_reranker = reranker if reranker is not None else _reranker
    rerank_probs = (
        active_reranker.score(rerank_query, [ce_passages[i] for i in shortlist_indices])
        if use_cross_encoder
        else None
    )

    has_full_period_candidate = bool(
        period_end
        and any(_is_valid_at_period_end(hits[i], period_end) for i in shortlist_indices)
    )

    def _hit_multiplier(hit: object) -> float:
        mult = 1.0
        is_explicit_doc = _hit_matches_explicit_doc(hit, asked_doc_refs)
        if (
            has_full_period_candidate
            and not _is_valid_at_period_end(hit, period_end)
            and not is_explicit_doc
        ):
            mult *= _MID_PERIOD_EXPIRED_PENALTY
        if _is_sector_mismatch(hit, ascii_query) and not is_explicit_doc:
            mult *= _SECTOR_MISMATCH_PENALTY
        if is_explicit_doc:
            mult *= settings.RAG_EXPLICIT_DOC_BOOST
        if not asks_appendix and _is_appendix_chunk(hit) and not is_explicit_doc:
            mult *= _APPENDIX_NON_FORM_PENALTY
        elif asked_form_codes:
            if _hit_matches_form_codes(hit, asked_form_codes):
                mult *= settings.RAG_FORM_MATCH_BOOST
                # Prefer part 1 of a multi-part form appendix (contains title & applicability scope)
                if int((getattr(hit, "payload", None) or {}).get("part_index") or 1) == 1:
                    mult *= settings.RAG_FORM_START_BOOST
        elif asks_primary_return:
            if _is_primary_return_appendix(hit):
                mult *= settings.RAG_PRIMARY_FORM_BOOST
                if int((getattr(hit, "payload", None) or {}).get("part_index") or 1) == 1:
                    mult *= settings.RAG_PRIMARY_START_BOOST
            elif _is_sub_schedule_appendix(hit):
                mult *= settings.RAG_SUB_SCHEDULE_PENALTY
        if asked_line_items and _hit_matches_line_items(hit, asked_line_items):
            mult *= settings.RAG_LINE_ITEM_BOOST
            if _is_primary_return_appendix(hit):
                mult *= settings.RAG_PRIMARY_LINE_BOOST
        return mult

    scored_hits: list[tuple[float, int, object]] = []
    if rerank_probs is not None:
        for pos, orig_idx in enumerate(shortlist_indices):
            hit = hits[orig_idx]
            prob = rerank_probs[pos]
            set_rerank_score(hit, prob)
            raw_score = getattr(hit, "score", None)
            dense_score = float(raw_score) if raw_score is not None else 0.5
            is_protected_explicit = (
                _hit_matches_explicit_doc(hit, asked_doc_refs)
                or _hit_matches_form_codes(hit, asked_form_codes)
                or _hit_matches_line_items(hit, asked_line_items)
            )
            if (
                prob < _RERANK_MIN_PROB
                and dense_score < settings.RAG_DENSE_KEEP_SCORE
                and not is_protected_explicit
            ):
                continue
            final_score = (settings.RAG_RERANK_WEIGHT * prob + (1 - settings.RAG_RERANK_WEIGHT) * rrf_scores[orig_idx]) * _hit_multiplier(
                hit
            )
            scored_hits.append((final_score, -orig_idx, hit))

        if not scored_hits:
            scored_hits = [
                (
                    (settings.RAG_RERANK_WEIGHT * rerank_probs[pos] + (1 - settings.RAG_RERANK_WEIGHT) * rrf_scores[orig_idx])
                    * _hit_multiplier(hits[orig_idx]),
                    -orig_idx,
                    hits[orig_idx],
                )
                for pos, orig_idx in enumerate(shortlist_indices)
            ]
    else:
        for orig_idx in shortlist_indices:
            hit = hits[orig_idx]
            raw_score = getattr(hit, "score", None)
            dense_score = float(raw_score) if raw_score is not None else 0.5
            final_score = (
                settings.RAG_FALLBACK_RRF_WEIGHT * rrf_scores[orig_idx] + (1 - settings.RAG_FALLBACK_RRF_WEIGHT) * dense_score
            ) * _hit_multiplier(hit)
            scored_hits.append((final_score, -orig_idx, hit))

    scored_hits.sort(reverse=True)
    if len(asked_doc_refs) == 1:
        return [hit for _, _, hit in scored_hits[:limit]]
    return _cap_hits_per_document([hit for _, _, hit in scored_hits], limit)
