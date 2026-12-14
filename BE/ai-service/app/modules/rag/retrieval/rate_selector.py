import re
from typing import Callable

from app.core.legal_params import (
    REDUCTION_PERCENT_RE,
    parse_rate_schedule,
    rate_for_revenue,
)
from app.modules.rag.calculation.cit_calculator import (
    CALC_INTENT_KEYWORDS,
    CALCULATION_QUESTION_RE,
    GENERAL_RATE_MARKERS,
    _extract_labeled_vnd,
    revenue_tier_probe_vnd,
)
from app.modules.rag.retrieval.context_budget import MAX_PROMPT_CHUNKS, _hit_key
from app.modules.rag.retrieval.reranker import _rerank_hits, rerank_score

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

_REVENUE_LABEL = r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?"
_STATED_RATE_RE = re.compile(
    r"\b(?:thuế\s+suất|tax\s+rate)\s*(?:là\s+|ở\s+mức\s+)?(\d+(?:[.,]\d+)?)\s*%",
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
    # Strip the Chapter/Article breadcrumb prefix before "nội dung:"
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
