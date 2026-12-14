import logging
import re
from typing import Callable

from qdrant_client.models import FieldCondition, Filter, MatchValue

from app.config import settings
from app.core.legal_params import (
    REDUCTION_PERCENT_RE,
    parse_rate_schedule,
    rate_for_revenue,
)
from app.modules.rag.cit_calculator import (
    CALC_INTENT_KEYWORDS,
    CALCULATION_QUESTION_RE,
    GENERAL_RATE_MARKERS,
    _extract_labeled_vnd,
    revenue_tier_probe_vnd,
)
from app.modules.rag.reranker import (
    _format_hit_for_rerank,
    _prepare_rerank_query,
    _rerank_hits,
    rerank_score,
    set_rerank_score,
)

logger = logging.getLogger(__name__)

_RATE_CLAUSE_QUERY = (
    "Điều quy định về thuế suất thuế thu nhập doanh nghiệp mức thuế suất chung "
    "và mức thuế suất áp dụng theo tổng doanh thu năm"
)
_RATE_QUESTION_RE = re.compile(r"\bthuế\s+suất\b|\bthue\s+suat\b", re.IGNORECASE)
_PREFERENTIAL_RATE_RE = re.compile(
    r"\bưu\s+đãi\b|\buu\s+dai\b|\bmiễn\s+giảm\b|\bmien\s+giam\b", re.IGNORECASE
)
_DEDUCTIBILITY_ONLY_RE = re.compile(r"\bđược\s+trừ\b|\bduoc\s+tru\b", re.IGNORECASE)
_EXPLICIT_PAYABLE_RE = re.compile(
    r"\bphải\s+nộp\b|\bnộp\s+bao\s+nhiêu\b|\bsố\s+thuế\s+tndn\b|\bsố\s+thuế\s+thu\s+nhập\b",
    re.IGNORECASE,
)
_MAX_RATE_CLAUSES = 3

_MAX_SIBLING_CLAUSES = 2
_SIBLING_SCROLL_LIMIT = 8
# Hỗ trợ khoản có hậu tố sửa đổi bổ sung: khoản 1a, khoản 2b Điều này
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

# Search wording only: the reduction rate and limit are read from the clause that comes back.
_REDUCTION_QUERY = "giảm số thuế thu nhập doanh nghiệp phải nộp doanh thu năm không quá"
_DEBT_CONTEXT_RE = re.compile(
    r"\b(?:nợ\s+thuế|tiền\s+nợ|khoản\s+nợ|nợ\s+ban\s+đầu|số\s+nợ|đang\s+nợ|nợ\s+đọng|"
    r"tiền\s+chậm\s+nộp|chậm\s+nộp|truy\s+thu|xử\s+phạt|cưỡng\s+chế)\b",
    re.IGNORECASE,
)
_REDUCTION_OR_REVENUE_ASK_RE = re.compile(
    r"\b(?:giảm\s+thuế|miễn\s+giảm|doanh\s+thu)\b|\bgiảm\s+\d+(?:[.,]\d+)?\s*%(?!\w)",
    re.IGNORECASE,
)
_REVENUE_AMOUNT_RE = re.compile(
    r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?(?:\s*(?:=|:)|\s+(?:là|đạt|khoảng|ước\s+tính))?\s*(\d+(?:[.,]\d+)?)\s*(tỷ|triệu)\b",
    re.IGNORECASE,
)


def _has_revenue_for_reduction_lookup(question: str) -> bool:
    """Return True only when the question states a revenue amount directly attached to 'doanh thu'."""
    q_norm = " ".join((question or "").lower().split())
    if not q_norm:
        return False
    if _DEBT_CONTEXT_RE.search(q_norm) and not _REDUCTION_OR_REVENUE_ASK_RE.search(
        q_norm
    ):
        return False
    return bool(_REVENUE_AMOUNT_RE.search(q_norm))

# Tinh chỉnh cho Qwen3-8B: tối đa 7 chunk và <= 9.500 ký tự (~2.800-3.200 token)
MAX_PROMPT_CHUNKS = 5
MAX_PROMPT_CHARS = 9500
EXPANSION_MIN_RERANK_SCORE = 0.5
SPLIT_PART_MIN_RERANK_SCORE = 0.20


def _normalize_clause_label(raw_num: str) -> str:
    cleaned = raw_num.strip().lower()
    m = re.match(r"^0*(\d+)([a-zđ]?)$", cleaned)
    return f"Khoản {m.group(1)}{m.group(2)}" if m else f"Khoản {cleaned}"


def _is_rate_definition_chunk(hit: object) -> tuple[bool, bool]:
    """Return (is_general_rate_clause, is_revenue_tiered_rate_clause) using structural concepts only."""
    payload = getattr(hit, "payload", None) or {}
    header = " ".join(
        str(payload.get(k) or "") for k in ("article", "clause", "point")
    ).lower()
    text = str(payload.get("text_content") or "").lower()
    if "%" not in text:
        return False, False
    if "thuế suất" not in header and "thuế suất" not in text:
        return False, False
    # Tách sạch phần thân sau "nội dung:" để tránh lẫn dòng breadcrumb Chương/Điều
    if "nội dung:" in text:
        body = text.split("nội dung:", 1)[-1].strip()
    else:
        body = text.split("\n", 1)[-1] if "\n" in text else text
    if "giảm" in body and "thuế suất" not in body:
        return False, False
    if (
        "ưu đãi" in header
        or "dầu khí" in body
        or "tối thiểu toàn cầu" in text
        or "thu nhập doanh nghiệp bổ sung" in text
    ):
        return False, False
    has_revenue_tier = "doanh thu" in body
    return (not has_revenue_tier), has_revenue_tier


def _has_complete_rate_clauses(hits: list) -> bool:
    has_general = False
    has_tiered = False
    for hit in hits:
        is_gen, is_tier = _is_rate_definition_chunk(hit)
        has_general = has_general or is_gen
        has_tiered = has_tiered or is_tier
    return has_general and has_tiered


def needs_rate_clauses(question: str, hits: list) -> bool:
    """Return True when a rate or payable-tax question lacks a complete set of rate clauses."""
    q_norm = " ".join((question or "").lower().split())
    if _PREFERENTIAL_RATE_RE.search(q_norm):
        return False
    asks_rate = bool(_RATE_QUESTION_RE.search(q_norm))
    if (
        not asks_rate
        and _DEDUCTIBILITY_ONLY_RE.search(q_norm)
        and not _EXPLICIT_PAYABLE_RE.search(q_norm)
    ):
        return False
    asks_amount = bool(CALCULATION_QUESTION_RE.search(q_norm)) and any(
        kw in q_norm for kw in CALC_INTENT_KEYWORDS
    )
    return (asks_rate or asks_amount) and not _has_complete_rate_clauses(hits)


def _rate_source_priority(hit: object) -> tuple[int, str]:
    """Prefer National Assembly laws (/QH) with the latest effective_from when selecting rate clauses."""
    p = getattr(hit, "payload", None) or {}
    doc_no = str(p.get("document_number") or "")
    is_law = 1 if "/QH" in doc_no.upper() else 0
    return (is_law, str(p.get("effective_from") or ""))


def _select_diverse_rate_clauses(
    candidates: list, existing_hits: list, max_extra: int
) -> list:
    """Ensure both a general rate clause and revenue-tiered rate clauses are represented."""
    has_general = any(_is_rate_definition_chunk(h)[0] for h in existing_hits)
    has_tiered = any(_is_rate_definition_chunk(h)[1] for h in existing_hits)

    seen_ids = {
        getattr(h, "id", None)
        for h in existing_hits
        if getattr(h, "id", None) is not None
    }
    seen_clause_keys = {
        (
            str((getattr(h, "payload", None) or {}).get("document_number") or ""),
            str((getattr(h, "payload", None) or {}).get("article") or ""),
            str((getattr(h, "payload", None) or {}).get("clause") or ""),
        )
        for h in existing_hits
    }

    selected: list = []

    def _try_pick(require_general: bool | None) -> None:
        for hit in candidates:
            if len(selected) >= max_extra:
                return
            hid = getattr(hit, "id", None)
            if hid is not None and hid in seen_ids:
                continue
            is_gen, is_tier = _is_rate_definition_chunk(hit)
            if not (is_gen or is_tier):
                continue
            if require_general is True and not is_gen:
                continue
            if require_general is False and not is_tier:
                continue
            payload = getattr(hit, "payload", None) or {}
            clause_key = (
                str(payload.get("document_number") or ""),
                str(payload.get("article") or ""),
                str(payload.get("clause") or ""),
            )
            if clause_key in seen_clause_keys:
                continue
            selected.append(hit)
            if hid is not None:
                seen_ids.add(hid)
            seen_clause_keys.add(clause_key)
            if require_general is not None:
                return

    if not has_general:
        _try_pick(require_general=True)
    if not has_tiered:
        _try_pick(require_general=False)
    _try_pick(require_general=None)

    tiered_articles = {
        (
            str((getattr(h, "payload", None) or {}).get("document_number") or ""),
            str((getattr(h, "payload", None) or {}).get("article") or ""),
        )
        for h in [*existing_hits, *selected]
        if _is_rate_definition_chunk(h)[1]
    }
    for hit in candidates:
        payload = getattr(hit, "payload", None) or {}
        article_key = (
            str(payload.get("document_number") or ""),
            str(payload.get("article") or ""),
        )
        clause_key = (*article_key, str(payload.get("clause") or ""))
        if (
            article_key in tiered_articles
            and _is_rate_definition_chunk(hit)[1]
            and clause_key not in seen_clause_keys
            and getattr(hit, "id", None) not in seen_ids
        ):
            selected.append(hit)
            seen_clause_keys.add(clause_key)
            if getattr(hit, "id", None) is not None:
                seen_ids.add(getattr(hit, "id", None))
    return selected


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

    # Dùng valid_at_end=False để vẫn kéo được sibling cho văn bản chỉ có hiệu lực nửa đầu kỳ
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


def fetch_reduction_clauses(
    question: str,
    hits: list,
    period_start: str,
    period_end: str,
    *,
    search_fn: Callable[[str, str, str, int], list],
) -> list:
    """Attach active CIT reduction clauses when a payable-tax calculation has revenue and lacks them."""
    if not (
        CALCULATION_QUESTION_RE.search(question or "")
        and any(k in (question or "").lower() for k in CALC_INTENT_KEYWORDS)
    ):
        return []
    if not _has_revenue_for_reduction_lookup(question):
        return []
    if any(_mentions_reduction(h) for h in hits):
        return []
    seen_ids = {
        getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None
    }
    candidates = search_fn(_REDUCTION_QUERY, period_start, period_end, 6)
    ranked = _rerank_hits(
        _REDUCTION_QUERY, candidates, 2, use_cross_encoder=False, period_end=period_end
    )
    return [
        h
        for h in ranked
        if getattr(h, "id", None) not in seen_ids and _mentions_reduction(h)
    ]


def _mentions_reduction(hit: object) -> bool:
    """A chunk that states a percentage reduction of the CIT payable ("giảm N% số thuế ...")."""
    text = str((getattr(hit, "payload", None) or {}).get("text_content") or "")
    return bool(REDUCTION_PERCENT_RE.search(text))


def _apply_prompt_budget(hits: list) -> list:
    """Giữ tối đa MAX_PROMPT_CHUNKS và tổng độ dài <= MAX_PROMPT_CHARS (luôn giữ ít nhất 3 chunk đầu)."""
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
    1. Gom các chunk cùng văn bản / Điều / Khoản đứng liền nhau theo đúng thứ tự chunk_index.
    2. Gắn tường minh khoảng hiệu lực [Hiệu lực: ... -> ...] và trạng thái sửa đổi để Qwen3-8B
       phân tách chính xác giai đoạn áp dụng trong kỳ tính thuế.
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


def _hit_key(hit: object) -> object:
    hit_id = getattr(hit, "id", None)
    return hit_id if hit_id is not None else id(hit)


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


_REVENUE_LABEL = r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?"
_STATED_RATE_RE = re.compile(
    r"\b(?:thuế\s+suất|tax\s+rate)\s*(?:là\s+|ở\s+mức\s+)?(\d+(?:[.,]\d+)?)\s*%",
    re.IGNORECASE,
)


def _chunk_text(hit: object) -> str:
    return str((getattr(hit, "payload", None) or {}).get("text_content") or "").lower()


def _defines_stated_rate(hit: object, rate: float) -> bool:
    """True when the chunk itself defines the explicitly stated rate (bracket or general)."""
    schedule = parse_rate_schedule(_chunk_text(hit))
    if any(b.rate == rate for b in schedule.brackets):
        return True
    return schedule.general_rate == rate


def _defines_rate_for(hit: object, rate: float, revenue: float) -> bool:
    """The chunk itself states this rate: as the bracket covering the revenue, or as the general rate."""
    schedule = parse_rate_schedule(_chunk_text(hit))
    if any(b.rate == rate and b.covers(revenue) for b in schedule.brackets):
        return True
    return schedule.general_rate == rate and not any(
        b.covers(revenue) for b in schedule.brackets
    )


def ensure_applicable_rate_clause(
    question: str,
    selected: list,
    pool: list,
    *,
    revenue_tier: str | None = None,
) -> list:
    """Keep the rate clause that applies to the stated revenue, stated rate, revenue tier, or general rate."""
    q_norm = " ".join((question or "").lower().split())
    is_calc = bool(
        CALCULATION_QUESTION_RE.search(q_norm)
        and any(kw in q_norm for kw in CALC_INTENT_KEYWORDS)
    )
    is_rate_q = bool(_RATE_QUESTION_RE.search(q_norm) or "cit rate" in q_norm)
    if not (is_calc or is_rate_q):
        return selected
    if _PREFERENTIAL_RATE_RE.search(q_norm):
        return selected

    rate_chunks = [hit for hit in pool if any(_is_rate_definition_chunk(hit))]
    if not rate_chunks:
        return selected

    revenue = _extract_labeled_vnd(q_norm, _REVENUE_LABEL)
    stated_match = _STATED_RATE_RE.search(q_norm)
    asks_general_rate = any(marker in q_norm for marker in GENERAL_RATE_MARKERS)
    tier_revenue = None if asks_general_rate else revenue_tier_probe_vnd(revenue_tier)
    selected_keys = {_hit_key(hit) for hit in selected}

    if revenue is not None:
        rate = rate_for_revenue(
            parse_rate_schedule(" ".join(_chunk_text(h) for h in rate_chunks)), revenue
        )
        if rate is None:
            return selected
        matches = lambda h: _defines_rate_for(h, rate, revenue)
    elif stated_match is not None:
        # Question already specifies a concrete rate (e.g. "thuế suất 15%") without revenue:
        # match the clause defining that rate dynamically rather than forcing the general rate.
        stated_rate = float(stated_match.group(1).replace(",", "."))
        matches = lambda h: _defines_stated_rate(h, stated_rate)
    elif tier_revenue is not None:
        rate = rate_for_revenue(
            parse_rate_schedule(" ".join(_chunk_text(h) for h in rate_chunks)),
            tier_revenue,
        )
        if rate is not None:
            matches = lambda h: _defines_rate_for(h, rate, tier_revenue)
        elif is_rate_q:
            matches = lambda h: _is_rate_definition_chunk(h)[0]
        else:
            return selected
    elif is_rate_q:
        # General tax-rate question without revenue or stated rate:
        # ensure the general rate definition clause is present in selected.
        matches = lambda h: _is_rate_definition_chunk(h)[0]
    else:
        return selected

    if any(_hit_key(h) in selected_keys and matches(h) for h in rate_chunks):
        return selected
    candidates = sorted(
        (h for h in rate_chunks if matches(h)),
        key=_rate_source_priority,
        reverse=True,
    )
    if not candidates:
        return selected
    result = list(selected)
    if len(result) >= MAX_PROMPT_CHUNKS:
        replaceable = [
            i for i, hit in enumerate(result) if not any(_is_rate_definition_chunk(hit))
        ]
        if not replaceable:
            # All selected slots hold non-matching rate clauses; replace the weakest non-matching one.
            replaceable = [i for i, hit in enumerate(result) if not matches(hit)]
        if not replaceable:
            return selected
        weakest = min(replaceable, key=lambda i: (rerank_score(result[i]) or 0.0, -i))
        result.pop(weakest)
    result.append(candidates[0])
    return result


def ensure_applicable_reduction_clause(
    question: str, selected: list, pool: list
) -> list:
    """Protect applicable CIT reduction clauses from being dropped by MAX_PROMPT_CHUNKS or reranking."""
    q_norm = " ".join((question or "").lower().split())
    if not (
        CALCULATION_QUESTION_RE.search(q_norm)
        and any(k in q_norm for k in CALC_INTENT_KEYWORDS)
    ):
        return selected
    if not _has_revenue_for_reduction_lookup(question):
        return selected
    if any(_mentions_reduction(h) for h in selected):
        return selected

    reduction_hits = [h for h in pool if _mentions_reduction(h)]
    if not reduction_hits:
        return selected

    reduction_hits.sort(
        key=lambda h: (rerank_score(h) or 0.0, _rate_source_priority(h)), reverse=True
    )
    result = list(selected)
    if len(result) >= MAX_PROMPT_CHUNKS:
        replaceable = [
            i for i, hit in enumerate(result) if not any(_is_rate_definition_chunk(hit))
        ]
        if not replaceable:
            return selected
        weakest = min(replaceable, key=lambda i: (rerank_score(result[i]) or 0.0, -i))
        result.pop(weakest)
    result.append(reduction_hits[0])
    return result


def applicable_rate_clauses(revenue: float, pool: list) -> list:
    """Rate clauses in the pool that state the rate for this revenue, laws first.

    The rate is resolved from every rate clause in the pool together, so a bracket clause is chosen only
    when no other bracket covers the revenue better, and the general rate only above every bracket.
    """
    rate_chunks = [hit for hit in pool if any(_is_rate_definition_chunk(hit))]
    if not rate_chunks:
        return []
    rate = rate_for_revenue(
        parse_rate_schedule(" ".join(_chunk_text(h) for h in rate_chunks)), revenue
    )
    if rate is None:
        return []
    return sorted(
        (h for h in rate_chunks if _defines_rate_for(h, rate, revenue)),
        key=_rate_source_priority,
        reverse=True,
    )


def _keep_chunk(
    selected: list, candidates: list, *, protected: Callable[[object], bool]
) -> list:
    """Make sure one of the candidates is in the prompt, replacing the weakest unprotected chunk if full."""
    selected_keys = {_hit_key(hit) for hit in selected}
    if any(_hit_key(c) in selected_keys for c in candidates):
        return selected
    result = list(selected)
    if len(result) >= MAX_PROMPT_CHUNKS:
        replaceable = [i for i, hit in enumerate(result) if not protected(hit)]
        if not replaceable:
            return selected
        weakest = min(replaceable, key=lambda i: (rerank_score(result[i]) or 0.0, -i))
        result.pop(weakest)
    result.append(candidates[0])
    return result
