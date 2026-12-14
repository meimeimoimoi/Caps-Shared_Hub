import logging
import re
import time

from qdrant_client.models import (
    DatetimeRange,
    FieldCondition,
    Filter,
    IsEmptyCondition,
    IsNullCondition,
    MatchText,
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
from app.modules.rag.reranker import (
    _FORM_CODE_RE,
    _LINE_ITEM_CODE_RE,
    _cap_hits_per_document,
    _CrossEncoderReranker,
    _hit_matches_form_codes,
    _hit_matches_line_items,
    _normalize_form_code,
    _prepare_rerank_query,
    _prepare_search_query,
    _reranker,
    _reranker_cpu_threads,
    reranker_status,
    warmup_reranker,
)
from app.modules.rag.reranker import _rerank_hits as _rerank_hits_impl
from app.schemas.statuses import DocumentStatus

logger = logging.getLogger(__name__)

_BASE_SCORE_FLOOR = 0.30
_DEFAULT_LIMIT = 6
DRAFT_RETRIEVAL_LIMIT = 10
_MIN_STRICT_HITS = 8
_MAX_EMBED_QUERY_CHARS = 2000
_MID_PERIOD_QUOTA = 12
_EXPLICIT_REF_LIMIT = 16
_MAX_SPLIT_GROUP_FETCH = 16

_VI_ACCENT_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.IGNORECASE,
)
_EXPLICIT_ARTICLE_RE = re.compile(r"\bđiều\s+(\d{1,3}[a-zđ]?)\b", re.IGNORECASE)
_EXPLICIT_CLAUSE_RE = re.compile(r"\bkhoản\s+(\d{1,3}[a-zđ]?)\b", re.IGNORECASE)

# Cache theo từng mã văn bản thay vì quét toàn bộ collection Qdrant
_DOC_REF_CACHE: dict[str, tuple[float, list[tuple[str, str, str]]]] = {}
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


def _dedup_hits(hits: list) -> list:
    """Khử trùng lặp theo Qdrant point id nhưng giữ nguyên thứ tự ưu tiên."""
    seen: set = set()
    unique: list = []
    for h in hits or []:
        hid = getattr(h, "id", None)
        if hid is None:
            p = getattr(h, "payload", None) or {}
            hid = (
                p.get("knowledge_document_id"),
                p.get("article"),
                p.get("clause"),
                p.get("point"),
                p.get("part_index", 1),
            )
        if hid not in seen:
            seen.add(hid)
            unique.append(h)
    return unique


def _build_temporal_filter(
    period_start: str,
    period_end: str,
    *,
    valid_at_end: bool = False,
    mid_period_expired_only: bool = False,
) -> Filter:
    """
    Build Qdrant temporal filter for approved chunks active during [period_start, period_end]:
    - valid_at_end=True: còn hiệu lực tại thời điểm cuối kỳ (effective_to >= period_end hoặc null)
    - valid_at_end=False: có hiệu lực ít nhất 1 phần trong kỳ (effective_to >= period_start hoặc null)
    - mid_period_expired_only=True: chỉ lấy văn bản hết hiệu lực giữa kỳ (period_start <= effective_to < period_end)
    """
    rfc_start = to_rfc3339(period_start, is_end=False)
    rfc_end = to_rfc3339(period_end, is_end=True)

    must: list = [
        FieldCondition(key="status", match=MatchValue(value=DocumentStatus.APPROVED)),
        FieldCondition(key="effective_from", range=DatetimeRange(lte=rfc_end)),
    ]

    if mid_period_expired_only:
        must.append(
            FieldCondition(
                key="effective_to",
                range=DatetimeRange(gte=rfc_start, lt=rfc_end),
            )
        )
    else:
        lower = rfc_end if valid_at_end else rfc_start
        must.append(
            Filter(
                should=[
                    FieldCondition(key="effective_to", range=DatetimeRange(gte=lower)),
                    IsEmptyCondition(is_empty=PayloadField(key="effective_to")),
                    IsNullCondition(is_null=PayloadField(key="effective_to")),
                ]
            )
        )

    return Filter(must=must)


def _lookup_doc_metadata_for_ref(ref: str) -> list[tuple[str, str, str]] | None:
    """
    Tra cứu metadata hiệu lực cho đúng mã văn bản `ref` (O(1) theo filter thay vì scroll toàn DB).
    Trả về None nếu Qdrant client không hỗ trợ scroll hoặc gặp lỗi.
    """
    now = time.monotonic()
    cached = _DOC_REF_CACHE.get(ref)
    if cached is not None and now - cached[0] < _DOC_META_TTL_SECONDS:
        return cached[1]
    if not hasattr(qdrant_client, "scroll"):
        return None

    rows: list[tuple[str, str, str]] = []
    seen_rows: set[tuple[str, str, str]] = set()
    try:
        pts, _ = qdrant_client.scroll(
            collection_name=settings.QDRANT_COLLECTION,
            scroll_filter=Filter(
                must=[
                    FieldCondition(
                        key="document_number",
                        match=MatchText(text=ref),
                    )
                ]
            ),
            limit=200,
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
            if ref not in extract_document_numbers(doc_no):
                continue
            row = (
                str(p.get("status") or ""),
                str(p.get("effective_from") or "")[:10],
                str(p.get("effective_to") or "")[:10],
            )
            if row not in seen_rows:
                seen_rows.add(row)
                rows.append(row)
    except Exception:
        logger.debug("Targeted metadata lookup failed for ref=%s", ref, exc_info=True)
        return None

    _DOC_REF_CACHE[ref] = (now, rows)
    return rows


def _fetch_split_part_siblings(hits: list, period_start: str, period_end: str) -> list:
    """
    Tương thích với LegalChunker mới: khi một chunk dài bị cắt thành [Phần 1/N .. N/N]
    (total_parts > 1), tự động kéo các phần còn lại của cùng clause_group_id để không đứt đoạn.
    """
    if not hits or not hasattr(qdrant_client, "scroll"):
        return []

    existing_ids = {getattr(h, "id", None) for h in hits}
    target_groups: list[str] = []
    seen_groups: set[str] = set()

    for h in hits:
        p = getattr(h, "payload", None) or {}
        total_parts = int(p.get("total_parts") or 1)
        group_id = p.get("clause_group_id")
        if total_parts > 1 and group_id and group_id not in seen_groups:
            seen_groups.add(group_id)
            target_groups.append(str(group_id))

    if not target_groups:
        return []

    base_filter = _build_temporal_filter(period_start, period_end, valid_at_end=False)
    extra: list = []
    for gid in target_groups[:6]:  # Giới hạn tối đa 6 nhóm để kiểm soát độ trễ
        try:
            pts, _ = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=Filter(
                    must=[
                        *(base_filter.must or []),
                        FieldCondition(
                            key="clause_group_id",
                            match=MatchValue(value=gid),
                        ),
                    ]
                ),
                limit=_MAX_SPLIT_GROUP_FETCH,
                with_payload=True,
                with_vectors=False,
            )
            ordered = sorted(
                pts or [],
                key=lambda pt: (
                    (getattr(pt, "payload", None) or {}).get("chunk_index", 0),
                    (getattr(pt, "payload", None) or {}).get("part_index", 0),
                ),
            )
            for pt in ordered:
                if getattr(pt, "id", None) not in existing_ids:
                    existing_ids.add(getattr(pt, "id", None))
                    extra.append(pt)
        except Exception:
            logger.debug(
                "Failed fetching split siblings for group=%s", gid, exc_info=True
            )
    return extra


def _fetch_explicit_reference_hits(
    query: str,
    query_vector: list[float],
    period_start: str,
    period_end: str,
) -> list:
    """
    Làn truy vấn đích danh: khi người dùng nêu rõ số hiệu văn bản (VD: 320/2025/NĐ-CP)
    và/hoặc Điều, Khoản, mã mẫu biểu, mã chỉ tiêu cụ thể -> tìm trực tiếp bằng filter metadata để không bị dense search làm trượt.
    """
    asked_refs = extract_document_numbers(query or "")
    art_match = _EXPLICIT_ARTICLE_RE.search(query or "")
    clause_match = _EXPLICIT_CLAUSE_RE.search(query or "")
    form_codes = _FORM_CODE_RE.findall(query or "")
    line_item_codes = {m.upper() for m in _LINE_ITEM_CODE_RE.findall(query or "")}

    if not asked_refs and not art_match and not form_codes and not line_item_codes:
        return []

    base_filter = _build_temporal_filter(period_start, period_end, valid_at_end=False)
    must_conditions = list(base_filter.must or [])

    if asked_refs:
        if len(asked_refs) == 1:
            ref = next(iter(asked_refs))
            must_conditions.append(
                FieldCondition(key="document_number", match=MatchText(text=ref))
            )
        else:
            must_conditions.append(
                Filter(
                    should=[
                        FieldCondition(key="document_number", match=MatchText(text=ref))
                        for ref in asked_refs
                    ]
                )
            )

    fetch_limit = _EXPLICIT_REF_LIMIT
    asked_form_codes: set[str] = set()
    if art_match:
        art_num = art_match.group(1)
        must_conditions.append(
            FieldCondition(key="article", match=MatchText(text=f"Điều {art_num}"))
        )
    elif form_codes:
        # Match both slash ("03-5/TNDN") and dot ("03-5.TNDN") appendix naming styles.
        asked_form_codes = {_normalize_form_code(fc) for fc in form_codes}
        variants = []
        for fc in form_codes:
            slash_form = fc.replace(".", "/")
            dot_form = fc.replace("/", ".")
            for v in (slash_form, dot_form):
                if v not in variants:
                    variants.append(v)
        must_conditions.append(
            Filter(
                should=[
                    FieldCondition(key="article", match=MatchText(text=v))
                    for v in variants
                ]
            )
        )
        # Qdrant MatchText splits "03-5.TNDN" into tokens ["03", "5", "tndn"], which can match
        # unrelated numbered items (e.g. "5. 03-3C.TNDN"). Fetch wider then post-filter exactly.
        fetch_limit = _EXPLICIT_REF_LIMIT * 3
    elif line_item_codes and not asked_refs:
        # Line-item queries (e.g. "chỉ tiêu A1") live inside appendix form chunks.
        must_conditions.append(
            FieldCondition(key="article", match=MatchText(text="Phụ lục"))
        )
        fetch_limit = _EXPLICIT_REF_LIMIT * 3

    if clause_match:
        clause_num = clause_match.group(1)
        must_conditions.append(
            FieldCondition(key="clause", match=MatchValue(value=f"Khoản {clause_num}"))
        )

    explicit_filter = Filter(must=must_conditions)
    try:
        # Hạ ngưỡng score xuống 0.0 vì đã khớp cứng số hiệu văn bản / điều khoản
        hits = TemporalRetriever._query(
            query_vector,
            explicit_filter,
            fetch_limit,
            score_threshold=0.0,
        )
    except Exception:
        logger.debug("Explicit reference search failed", exc_info=True)
        return []

    if asked_form_codes:
        exact_hits = [h for h in hits if _hit_matches_form_codes(h, asked_form_codes)]
        if exact_hits:
            exact_hits.sort(
                key=lambda h: (
                    int((getattr(h, "payload", None) or {}).get("part_index") or 1) != 1,
                    -(float(getattr(h, "score", 0.0) or 0.0)),
                )
            )
            return exact_hits[:_EXPLICIT_REF_LIMIT]
        return []

    if line_item_codes and not asked_refs and not art_match:
        matched_items = [h for h in hits if _hit_matches_line_items(h, line_item_codes)]
        return matched_items[:_EXPLICIT_REF_LIMIT]

    return hits[:_EXPLICIT_REF_LIMIT]


class TemporalRetriever:
    @staticmethod
    def has_unavailable_explicit_document(
        question: str,
        hits: list,
        period_start: str,
        period_end: str,
    ) -> bool:
        """
        True khi người dùng hỏi đích danh số hiệu văn bản mà văn bản đó:
        - không có trong KB (và cũng không được văn bản hướng dẫn trong hits trích dẫn), HOẶC
        - không có bất kỳ khoảng hiệu lực nào giao thoa với kỳ [period_start, period_end].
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
                # Qdrant scroll không khả dụng -> không từ chối nhầm
                return False
            if not entries:
                if ref in referenced_in_hits:
                    continue
                logger.info(
                    "Chat answer rejected: explicit document %s not found in knowledge base",
                    ref,
                )
                return True

            # Kiểm tra giao thoa [eff_from, eff_to] với [p_start, p_end] (hỗ trợ văn bản chỉ có hiệu lực nửa đầu kỳ)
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
        search_query = canonical_query.strip() if use_canonical else question

        ranked = drop_personal_tax_articles(
            search_query,
            TemporalRetriever.retrieve(search_query, period_start, period_end, limit),
        )

        # Mở rộng tuần tự: mảnh bị cắt (total_parts > 1) -> anh em trong Điều -> điểm kề nhau
        split_parts = _fetch_split_part_siblings(ranked, period_start, period_end)
        base_expanded = _dedup_hits(ranked + split_parts)
        article_siblings = _fetch_missing_article_siblings(
            base_expanded, period_start, period_end
        )
        hits = _dedup_hits(base_expanded + article_siblings)
        neighbour_pts = _fetch_neighbour_points(hits, period_start, period_end)
        hits = _dedup_hits(hits + neighbour_pts)

        # Dùng search_query (đã có dấu chuẩn) nhất quán cho mọi kiểm tra domain thuế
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

        ranked_ids = {getattr(h, "id", id(h)) for h in ranked}
        extra_hits = [h for h in hits if getattr(h, "id", id(h)) not in ranked_ids]

        selected = select_prompt_chunks(
            search_query, ranked, extra_hits, scorer=_reranker
        )
        selected = ensure_applicable_rate_clause(
            search_query, selected, hits, revenue_tier=revenue_tier
        )
        return ensure_applicable_reduction_clause(search_query, selected, hits)

    @staticmethod
    def add_applicable_rate_clause(hits: list, revenue_vnd: float | None, period_start: str, period_end: str) -> list:
        """Append the rate clause that applies to this revenue when the hits do not hold it (drafting)."""
        if revenue_vnd is None or applicable_rate_clauses(revenue_vnd, hits):
            return hits
        rate_candidates = TemporalRetriever._search(_RATE_CLAUSE_QUERY, period_start, period_end, 35)
        ranked_rates = _rerank_hits(
            _RATE_CLAUSE_QUERY, rate_candidates, 18, use_cross_encoder=False, period_end=period_end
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
        query_vector = embedding_model.embed_query(embed_query)

        # 1. Làn đích danh: ưu tiên kéo văn bản/Điều/Khoản người dùng gọi thẳng tên
        explicit_hits = _fetch_explicit_reference_hits(
            raw_query or effective_query,
            query_vector,
            period_start,
            period_end,
        )

        # 2. Làn chính: văn bản còn hiệu lực tại thời điểm cuối kỳ
        strict_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=True),
            candidate_limit,
        )

        # 3. Làn đổi luật giữa kỳ: khi kỳ hỏi kéo dài nhiều ngày (VD: cả năm/quý),
        #    kéo thêm các điều luật có hiệu lực nửa đầu kỳ và hết hiệu lực trước period_end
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
        if len(merged) >= _MIN_STRICT_HITS or (strict_hits and strict_top >= 0.55):
            return merged[: candidate_limit + len(explicit_hits)]

        # 4. Fallback mở rộng khi vẫn quá ít kết quả
        broad_hits = TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=False),
            candidate_limit,
        )
        return _dedup_hits(merged + broad_hits)[: candidate_limit + len(explicit_hits)]


__all__ = [
    "DRAFT_RETRIEVAL_LIMIT",
    "TemporalRetriever",
    "_CrossEncoderReranker",
    "_cap_hits_per_document",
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
