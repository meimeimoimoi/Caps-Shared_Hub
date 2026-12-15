import logging
import re
from typing import Callable

from qdrant_client.models import FieldCondition, Filter, MatchValue

from app.config import settings

logger = logging.getLogger(__name__)

_MAX_SIBLING_CLAUSES = 2
_SIBLING_SCROLL_LIMIT = 8
# Support amended clause suffixes such as "khoản 1a", "khoản 2b Điều này"
_SAME_ARTICLE_CLAUSE_REF_RE = re.compile(
    r"\bkhoản\s+(\d{1,3}[a-zđ]?)"
    r"(?:\s*(?:,|và|hoặc)\s*(?:khoản\s+)?(\d{1,3}[a-zđ]?))?"
    r"(?:\s*(?:,|và|hoặc)\s*(?:khoản\s+)?(\d{1,3}[a-zđ]?))?"
    r"\s+điều\s+này\b",
    re.IGNORECASE,
)

_MAX_POINT_SIBLINGS = 2
_POINT_ANCHORS = 2
_POINT_LETTERS = "abcdđeghiklmnopqrstuvxy"
_POINT_LABEL_RE = re.compile(r"([a-zđ])(\d*)\s*$", re.IGNORECASE)

_ARTICLE_TITLE_RE = re.compile(
    r"Điều\s+\d+[a-zđ]?\.\s+([^\n>]+?)(?:\s*->|\n|$)", re.IGNORECASE
)
_PERSONAL_TAX_RE = re.compile(r"\bthu\s+nhập\s+cá\s+nhân\b", re.IGNORECASE)
_CORPORATE_TAX_RE = re.compile(r"\bdoanh\s+nghiệp\b", re.IGNORECASE)
_CORPORATE_OR_ORG_RE = re.compile(
    r"\b(?:doanh\s+nghiệp|tổ\s+chức|tndn)\b", re.IGNORECASE
)
_ASKS_ABOUT_INDIVIDUALS_RE = re.compile(
    r"\b(?:cá\s+nhân|ca\s+nhan|tncn|pit)\b", re.IGNORECASE
)


def _normalize_clause_label(raw_num: str) -> str:
    cleaned = raw_num.strip().lower()
    m = re.match(r"^0*(\d+)([a-zđ]?)$", cleaned)
    return f"Khoản {m.group(1)}{m.group(2)}" if m else f"Khoản {cleaned}"


def fetch_missing_article_siblings(
    hits: list,
    period_start: str,
    period_end: str,
    *,
    qdrant: object,
    temporal_filter_fn: Callable[..., Filter],
) -> list:
    """Fetch Khoản 1 or explicitly cross-referenced clauses ('khoản X Điều này') of top-ranked articles."""
    if not hits or not hasattr(qdrant, "scroll"):
        return []

    anchor_doc = ""
    anchor_doc_id = ""
    anchor_article = ""
    for candidate in hits[:3]:
        p = getattr(candidate, "payload", None) or {}
        doc_no = str(p.get("document_number") or "").strip()
        article = str(p.get("article") or "").strip()
        clause = str(p.get("clause") or "").strip()
        text = str(p.get("text_content") or "")
        if (
            doc_no
            and article
            and article.lower().startswith("điều")
            and (clause or _SAME_ARTICLE_CLAUSE_REF_RE.search(text))
        ):
            anchor_doc = doc_no
            anchor_doc_id = str(p.get("knowledge_document_id") or "").strip()
            anchor_article = article
            break

    if not anchor_doc or not anchor_article:
        return []

    present_clauses = {
        str((getattr(h, "payload", None) or {}).get("clause") or "").strip()
        for h in hits
        if str((getattr(h, "payload", None) or {}).get("document_number") or "").strip()
        == anchor_doc
        and str((getattr(h, "payload", None) or {}).get("article") or "").strip()
        == anchor_article
    }

    target_clauses: list[str] = []
    if "Khoản 1" not in present_clauses and any(
        c and c != "Khoản 1" for c in present_clauses
    ):
        target_clauses.append("Khoản 1")

    for hit in hits[:3]:
        p = getattr(hit, "payload", None) or {}
        if (
            str(p.get("document_number") or "").strip() != anchor_doc
            or str(p.get("article") or "").strip() != anchor_article
        ):
            continue
        text = str(p.get("text_content") or "")
        for groups in _SAME_ARTICLE_CLAUSE_REF_RE.findall(text):
            for num in groups:
                if num:
                    label = _normalize_clause_label(num)
                    if label not in present_clauses and label not in target_clauses:
                        target_clauses.append(label)

    if not target_clauses:
        return []

    # Use valid_at_end=False so siblings of documents active only in the first half of the period are kept
    base_filter = temporal_filter_fn(period_start, period_end, valid_at_end=False)
    seen_ids = {
        getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None
    }
    siblings: list = []

    for clause_label in target_clauses[:_MAX_SIBLING_CLAUSES]:
        must_conds = [
            *(base_filter.must or []),
            FieldCondition(key="document_number", match=MatchValue(value=anchor_doc)),
            FieldCondition(key="article", match=MatchValue(value=anchor_article)),
            FieldCondition(key="clause", match=MatchValue(value=clause_label)),
        ]
        if anchor_doc_id:
            must_conds.append(
                FieldCondition(
                    key="knowledge_document_id", match=MatchValue(value=anchor_doc_id)
                )
            )
        try:
            points, _ = qdrant.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=Filter(must=must_conds),
                limit=_SIBLING_SCROLL_LIMIT,
                with_payload=True,
                with_vectors=False,
            )
        except Exception:
            logger.debug(
                "Sibling clause lookup skipped for %s", clause_label, exc_info=True
            )
            continue

        candidates = [
            pt
            for pt in (points or [])
            if getattr(pt, "id", None) not in seen_ids
            and str((getattr(pt, "payload", None) or {}).get("clause") or "").strip()
            == clause_label
        ]
        if not candidates:
            continue
        candidates.sort(
            key=lambda pt: (
                0
                if not str(
                    (getattr(pt, "payload", None) or {}).get("point") or ""
                ).strip()
                else 1,
                _point_order(
                    str((getattr(pt, "payload", None) or {}).get("point") or "")
                ),
                int((getattr(pt, "payload", None) or {}).get("part_index") or 1),
            )
        )
        # When Clause 1 is split into points (e.g. a, b, c for general conditions), keep up to 3 points.
        has_whole_clause = not str(
            (getattr(candidates[0], "payload", None) or {}).get("point") or ""
        ).strip()
        take_n = 1 if (has_whole_clause or clause_label != "Khoản 1") else 3
        for pick in candidates[:take_n]:
            siblings.append(pick)
            seen_ids.add(getattr(pick, "id", None))
    return siblings


def _point_order(label: str) -> tuple[int, int]:
    """Order "Điểm a" < "Điểm b" < "Điểm c1" < "Điểm c2" < "Điểm đ" in Vietnamese alphabet order."""
    match = _POINT_LABEL_RE.search(label or "")
    if not match:
        return (len(_POINT_LETTERS), 0)
    letter, number = match.group(1).lower(), match.group(2)
    return (
        _POINT_LETTERS.find(letter)
        if letter in _POINT_LETTERS
        else len(_POINT_LETTERS),
        int(number or 0),
    )


def fetch_neighbour_points(
    hits: list,
    period_start: str,
    period_end: str,
    *,
    qdrant: object,
    temporal_filter_fn: Callable[..., Filter],
) -> list:
    """Fetch the points next to a top-ranked point of the same clause (preserving mid-period anchors)."""
    if not hits or not hasattr(qdrant, "scroll"):
        return []
    base_filter = temporal_filter_fn(period_start, period_end, valid_at_end=False)
    present = {
        (
            str(
                (getattr(h, "payload", None) or {}).get("document_number") or ""
            ).strip(),
            str((getattr(h, "payload", None) or {}).get("article") or "").strip(),
            str((getattr(h, "payload", None) or {}).get("clause") or "").strip(),
            str((getattr(h, "payload", None) or {}).get("point") or "").strip(),
            int((getattr(h, "payload", None) or {}).get("part_index") or 1),
        )
        for h in hits
    }
    seen_ids = {
        getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None
    }
    added: list = []

    for anchor in hits[:_POINT_ANCHORS]:
        p = getattr(anchor, "payload", None) or {}
        doc_no, article, clause, point = (
            str(p.get(k) or "").strip()
            for k in ("document_number", "article", "clause", "point")
        )
        if not (doc_no and article and clause and point):
            continue
        must_conds = [
            *(base_filter.must or []),
            FieldCondition(key="document_number", match=MatchValue(value=doc_no)),
            FieldCondition(key="article", match=MatchValue(value=article)),
            FieldCondition(key="clause", match=MatchValue(value=clause)),
        ]
        doc_id = str(p.get("knowledge_document_id") or "").strip()
        if doc_id:
            must_conds.append(
                FieldCondition(
                    key="knowledge_document_id", match=MatchValue(value=doc_id)
                )
            )
        try:
            points, _ = qdrant.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=Filter(must=must_conds),
                limit=_SIBLING_SCROLL_LIMIT * 2,
                with_payload=True,
                with_vectors=False,
            )
        except Exception:
            logger.debug(
                "Neighbour point lookup skipped for %s %s",
                article,
                clause,
                exc_info=True,
            )
            continue

        by_point: dict[str, object] = {}
        for pt in points or []:
            pl = getattr(pt, "payload", None) or {}
            label = str(pl.get("point") or "").strip()
            if label and (label not in by_point or int(pl.get("part_index") or 1) == 1):
                by_point[label] = pt
        if point not in by_point:
            by_point[point] = anchor
        ordered = sorted(by_point, key=_point_order)
        at = ordered.index(point)
        # Include the leading point (e.g. "Điểm a", usually the general rule) when the hit is
        # a later point (e.g. "Điểm c"), alongside immediate neighbours.
        candidate_labels: list[str] = []
        for label in (
            ordered[0] if at > 1 else None,
            ordered[at - 1] if at > 0 else None,
            ordered[at + 1] if at + 1 < len(ordered) else None,
        ):
            if label is not None and label not in candidate_labels:
                candidate_labels.append(label)
        for label in candidate_labels:
            pick = by_point[label]
            pick_part = int(
                (getattr(pick, "payload", None) or {}).get("part_index") or 1
            )
            key = (doc_no, article, clause, label, pick_part)
            if key in present or getattr(pick, "id", None) in seen_ids:
                continue
            added.append(pick)
            present.add(key)
            seen_ids.add(getattr(pick, "id", None))
            if len(added) >= _MAX_POINT_SIBLINGS:
                return added
    return added


def _is_personal_tax_article(hit: object) -> bool:
    payload = getattr(hit, "payload", None) or {}
    text = str(payload.get("text_content") or "")
    title_source = " ".join(
        str(payload.get(k) or "") for k in ("article", "text_content")
    )
    match = _ARTICLE_TITLE_RE.search(title_source)
    if match:
        title = match.group(1)
        if _PERSONAL_TAX_RE.search(title) and not _CORPORATE_TAX_RE.search(title):
            return True

    # Also filter individual-only clauses/points inside a shared article (e.g. PIT filing deadline).
    body = text.split("Nội dung:", 1)[-1] if "Nội dung:" in text else text
    return bool(_PERSONAL_TAX_RE.search(body)) and not _CORPORATE_OR_ORG_RE.search(body)


def drop_personal_tax_articles(question: str, hits: list) -> list:
    """Remove personal-income-tax articles from a CIT question's context unless it asks about individuals."""
    if _ASKS_ABOUT_INDIVIDUALS_RE.search(question or ""):
        return hits
    kept = [hit for hit in hits if not _is_personal_tax_article(hit)]
    return kept or hits
