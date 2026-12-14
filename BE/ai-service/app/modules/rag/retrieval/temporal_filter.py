"""Qdrant temporal filter builders, metadata lookup cache, and split-chunk sibling loaders."""

import logging
import time
from typing import Callable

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
from app.core.qdrant import to_rfc3339
from app.schemas.statuses import DocumentStatus

logger = logging.getLogger(__name__)

_MAX_SPLIT_GROUP_FETCH = 16
# Cache metadata lookups by document reference rather than scanning the entire collection
_DOC_REF_CACHE: dict[str, tuple[float, list[tuple[str, str, str]]]] = {}
_DOC_META_TTL_SECONDS = 60.0


def _dedup_hits(hits: list) -> list:
    """Deduplicate hits by Qdrant point id while preserving priority order."""
    seen: set = set()
    unique: list = []
    for h in hits or []:
        hid = getattr(h, "id", None)
        if hid is None:
            p = getattr(h, "payload", None) or {}
            structural = (
                p.get("knowledge_document_id"),
                p.get("article"),
                p.get("clause"),
                p.get("point"),
                p.get("part_index", 1),
            )
            hid = structural if any(structural[:4]) else id(h)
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
    - valid_at_end=True: active at period_end (effective_to >= period_end or null)
    - valid_at_end=False: active at least partially during period (effective_to >= period_start or null)
    - mid_period_expired_only=True: expired mid-period (period_start <= effective_to < period_end)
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


def lookup_doc_metadata_for_ref(
    ref: str,
    *,
    qdrant: object,
    cache: dict[str, tuple[float, list[tuple[str, str, str]]]] | None = None,
) -> list[tuple[str, str, str]] | None:
    """Lookup validity metadata for `ref` via targeted filter instead of scanning all points."""
    active_cache = _DOC_REF_CACHE if cache is None else cache
    now = time.monotonic()
    cached = active_cache.get(ref)
    if cached is not None and now - cached[0] < _DOC_META_TTL_SECONDS:
        return cached[1]
    if not hasattr(qdrant, "scroll"):
        return None

    rows: list[tuple[str, str, str]] = []
    seen_rows: set[tuple[str, str, str]] = set()
    try:
        pts, _ = qdrant.scroll(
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

    active_cache[ref] = (now, rows)
    return rows


def fetch_split_part_siblings(
    hits: list,
    period_start: str,
    period_end: str,
    *,
    qdrant: object,
    temporal_filter_fn: Callable[..., Filter] = _build_temporal_filter,
) -> list:
    """Fetch remaining [Part k/N] chunks belonging to any split clause_group_id in hits."""
    if not hits or not hasattr(qdrant, "scroll"):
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

    base_filter = temporal_filter_fn(period_start, period_end, valid_at_end=False)
    extra: list = []
    for gid in target_groups[:6]:  # Cap to 6 groups to bound latency
        try:
            pts, _ = qdrant.scroll(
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
