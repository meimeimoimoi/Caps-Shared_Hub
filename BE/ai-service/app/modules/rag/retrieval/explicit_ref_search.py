"""Explicit document, article/clause, form code, and line-item reference lookup."""

import logging
import re
from typing import Callable

from qdrant_client.models import FieldCondition, Filter, MatchText, MatchValue

from app.core.legal_refs import extract_document_numbers
from app.modules.rag.retrieval.reranker import (
    _FORM_CODE_RE,
    _LINE_ITEM_CODE_RE,
    _hit_matches_form_codes,
    _hit_matches_line_items,
    _normalize_form_code,
)

logger = logging.getLogger(__name__)

_EXPLICIT_REF_LIMIT = 16
_EXPLICIT_ARTICLE_RE = re.compile(r"\bđiều\s+(\d{1,3}[a-zđ]?)\b", re.IGNORECASE)
_EXPLICIT_CLAUSE_RE = re.compile(r"\bkhoản\s+(\d{1,3}[a-zđ]?)\b", re.IGNORECASE)


def fetch_explicit_reference_hits(
    query: str,
    query_vector: list[float],
    period_start: str,
    period_end: str,
    *,
    query_fn: Callable[..., list],
    temporal_filter_fn: Callable[..., Filter],
) -> list:
    """Query Qdrant by explicit document number, Article/Clause, form code, or line item."""
    asked_refs = extract_document_numbers(query or "")
    art_match = _EXPLICIT_ARTICLE_RE.search(query or "")
    clause_match = _EXPLICIT_CLAUSE_RE.search(query or "")
    form_codes = _FORM_CODE_RE.findall(query or "")
    line_item_codes = {m.upper() for m in _LINE_ITEM_CODE_RE.findall(query or "")}

    if not asked_refs and not art_match and not form_codes and not line_item_codes:
        return []

    base_filter = temporal_filter_fn(period_start, period_end, valid_at_end=False)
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
        # Lower score_threshold to 0.0 because metadata filters already guarantee exact doc/clause match
        hits = query_fn(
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
