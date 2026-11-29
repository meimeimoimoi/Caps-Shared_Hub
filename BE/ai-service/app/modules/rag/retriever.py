import logging
import math
import os
import re
import threading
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
from rank_bm25 import BM25Plus

from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.core.models import embedding_model
from app.core.qdrant import qdrant_client, to_rfc3339
from app.core.text_utils import strip_vietnamese_accents
from app.modules.rag.cit_calculator import CALC_INTENT_KEYWORDS, CALCULATION_QUESTION_RE
from app.schemas.statuses import DocumentStatus

logger = logging.getLogger(__name__)

# Wide dense recall floor so situational questions (~0.32-0.48 cosine) reach the reranker.
_BASE_SCORE_FLOOR = 0.30
_RERANK_MIN_PROB = 0.05
_MAX_CHUNKS_PER_DOCUMENT = 4
_DEFAULT_LIMIT = 6
_RERANK_SHORTLIST_SIZE = 10
# Drafts cite more clauses than one chat answer; prod retrieved 10 before the reranker branch.
DRAFT_RETRIEVAL_LIMIT = 10
_MAX_SIBLING_CLAUSES = 2
_SIBLING_SCROLL_LIMIT = 8
_RRF_K = 60

# Concept-only query for locating the active period's tax-rate article without hardcoding rates or amounts.
_RATE_CLAUSE_QUERY = (
    "Điều quy định về thuế suất thuế thu nhập doanh nghiệp mức thuế suất chung "
    "và mức thuế suất áp dụng theo tổng doanh thu năm"
)
_RATE_QUESTION_RE = re.compile(r"\bthuế\s+suất\b|\bthue\s+suat\b", re.IGNORECASE)
_PREFERENTIAL_RATE_RE = re.compile(
    r"\bưu\s+đãi\b|\buu\s+dai\b|\bmiễn\s+giảm\b|\bmien\s+giam\b",
    re.IGNORECASE,
)
_DEDUCTIBILITY_ONLY_RE = re.compile(r"\bđược\s+trừ\b|\bduoc\s+tru\b", re.IGNORECASE)
_EXPLICIT_PAYABLE_RE = re.compile(
    r"\bphải\s+nộp\b|\bnộp\s+bao\s+nhiêu\b|\bsố\s+thuế\s+tndn\b|\bsố\s+thuế\s+thu\s+nhập\b",
    re.IGNORECASE,
)
_MAX_RATE_CLAUSES = 3

# Conversational confirmation suffixes that dilute semantic similarity on True/False questions.
_QUESTION_NOISE_SUFFIX_RE = re.compile(
    r"(?:\b(?:có\s+đúng\s+không|đúng\s+hay\s+sai|đúng\s+không|phải\s+không|hay\s+không"
    r"|co\s+dung\s+khong|dung\s+hay\s+sai|dung\s+khong|phai\s+khong)\b|[?!])+",
    re.IGNORECASE,
)
_THUE_TNDN_INLINE_RE = re.compile(r"\bthuế\s+tndn\b", re.IGNORECASE)
_BARE_TNDN_INLINE_RE = re.compile(r"\btndn\b", re.IGNORECASE)
_LEADING_DOC_NUMBER_LINE_RE = re.compile(r"^[^\n]{0,80}?\d{1,4}/(?:19|20)\d{2}[^\n]*?—\s*")
_SAME_ARTICLE_CLAUSE_REF_RE = re.compile(
    r"\bkhoản\s+(\d{1,2})(?:\s*(?:,|và|hoặc)\s*(?:khoản\s+)?(\d{1,2}))?(?:\s*(?:,|và|hoặc)\s*(?:khoản\s+)?(\d{1,2}))?\s+điều\s+này\b",
    re.IGNORECASE,
)
_BM25_TOKEN_RE = re.compile(r"[0-9a-zà-ỹ]+(?:[-/][0-9a-zà-ỹ]+)*", re.IGNORECASE)

# Domain-concept expansions for unaccented Vietnamese queries (sorted longest-first at lookup time).
_UNACCENTED_TERM_EXPANSIONS = (
    ("khong duoc tru", "khoản chi không được trừ"),
    ("duoc tru", "khoản chi được trừ"),
    ("thue suat", "thuế suất thuế thu nhập doanh nghiệp"),
    ("khau hao", "khấu hao tài sản cố định"),
    ("chuyen lo", "chuyển lỗ bù trừ lỗ"),
    ("bu tru", "bù trừ lỗ"),
    ("huu tri", "hưu trí tự nguyện"),
    ("phuc loi", "chi phúc lợi"),
    ("tien phat", "tiền phạt vi phạm hành chính"),
    ("lai vay", "chi phí lãi vay giao dịch liên kết"),
    ("cham nop", "tiền chậm nộp"),
    ("quyet toan", "quyết toán thuế"),
    ("tam nop", "tạm nộp thuế theo quý"),
)

# Everyday Vietnamese & English CIT concepts matched accent-insensitively with word boundaries (no hardcoded numbers).
_CONCEPT_SYNONYM_EXPANSIONS = (
    ("corporate income tax rate", "thuế suất thuế thu nhập doanh nghiệp"),
    ("cit rate", "thuế suất thuế thu nhập doanh nghiệp"),
    ("corporate income tax", "thuế thu nhập doanh nghiệp"),
    ("cong ty con", "doanh nghiệp có quan hệ liên kết công ty mẹ công ty con"),
    ("phat vi pham hop dong", "khoản tiền phạt bồi thường vi phạm hợp đồng kinh tế thu nhập khác"),
    ("co phai nop", "thu nhập được miễn thuế doanh nghiệp có tổng doanh thu năm không quá"),
    ("nghi mat", "chi có tính chất phúc lợi chi trực tiếp cho người lao động du lịch nghỉ mát"),
    ("du lich", "chi có tính chất phúc lợi chi trực tiếp cho người lao động du lịch nghỉ mát"),
    ("phuc loi", "chi có tính chất phúc lợi trực tiếp cho người lao động quỹ tiền lương thực hiện"),
    ("dong phuc", "chi trang phục cho người lao động"),
    ("trang phuc", "chi trang phục cho người lao động"),
    ("giai the", "chấm dứt hoạt động giải thể thời hạn nộp hồ sơ quyết toán thuế"),
    ("pha san", "chấm dứt hoạt động phá sản thời hạn nộp hồ sơ quyết toán thuế"),
    ("mien thue", "thu nhập được miễn thuế"),
)

_RERANKER_MAX_LENGTH = 384
_RERANKER_BATCH_SIZE = 4


def _reranker_cpu_threads() -> int:
    """Threads for CPU inference: configured, or half the cores so Ollama keeps the rest."""
    configured = settings.RAG_RERANKER_CPU_THREADS
    if configured > 0:
        return configured
    return max(2, (os.cpu_count() or 4) // 2)


def _resolve_reranker_device(torch_mod) -> str:
    configured = (settings.RAG_RERANKER_DEVICE or "auto").strip().lower()
    if configured and configured != "auto":
        return configured
    return "cuda" if torch_mod.cuda.is_available() else "cpu"


class _CrossEncoderReranker:
    """Thread-safe lazy Cross-Encoder with CPU INT8 dynamic quantization for fast Vietnamese legal reranking."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tokenizer = None
        self._model = None
        self._device: str = "cpu"
        # Set after a failed load so every later request skips the download until the service restarts.
        self._load_failed = False

    def status(self) -> str:
        """Readiness of the Cross-Encoder: disabled, not_loaded, ok, or failed (chat then uses hybrid RRF)."""
        if not settings.RAG_RERANKER_ENABLED:
            return "disabled"
        if self._load_failed:
            return "failed"
        return "ok" if self._model is not None else "not_loaded"

    def _ensure_loaded(self) -> None:
        if self._model is not None:
            return
        with self._lock:
            if self._model is not None:
                return
            try:
                self._load()
            except Exception:
                self._load_failed = True
                raise

    def _load(self) -> None:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        self._device = _resolve_reranker_device(torch)
        if self._device == "cpu":
            torch.set_num_threads(_reranker_cpu_threads())

        model_name = settings.RAG_RERANKER_MODEL
        tokenizer = AutoTokenizer.from_pretrained(model_name)
        model_kwargs = {"torch_dtype": torch.float16} if self._device.startswith("cuda") else {}
        model = AutoModelForSequenceClassification.from_pretrained(
            model_name, **model_kwargs
        ).to(self._device)
        model.eval()

        if self._device == "cpu" and isinstance(model, torch.nn.Module):
            model = torch.ao.quantization.quantize_dynamic(
                model, {torch.nn.Linear}, dtype=torch.qint8
            )

        self._tokenizer = tokenizer
        self._model = model
        logger.info("Loaded Cross-Encoder reranker '%s' on %s", model_name, self._device)

    def warmup(self) -> None:
        if not settings.RAG_RERANKER_ENABLED:
            return
        self.score("thuế thu nhập doanh nghiệp", ["Quy định về thuế thu nhập doanh nghiệp."])

    def score(self, query: str, passages: list[str]) -> list[float] | None:
        if not passages or not settings.RAG_RERANKER_ENABLED or self._load_failed:
            return None
        try:
            import torch

            self._ensure_loaded()
            # Sort by passage length before batching to minimize padding overhead on CPU.
            order = sorted(range(len(passages)), key=lambda idx: len(passages[idx]))
            ordered_scores = [0.0] * len(passages)

            with torch.inference_mode():
                for start in range(0, len(order), _RERANKER_BATCH_SIZE):
                    batch_idx = order[start : start + _RERANKER_BATCH_SIZE]
                    pairs = [[query, passages[idx]] for idx in batch_idx]
                    raw_inputs = self._tokenizer(
                        pairs,
                        padding=True,
                        truncation=True,
                        return_tensors="pt",
                        max_length=_RERANKER_MAX_LENGTH,
                    )
                    inputs = {
                        k: (v.to(self._device) if hasattr(v, "to") else v)
                        for k, v in raw_inputs.items()
                    }
                    logits = self._model(**inputs, return_dict=True).logits.view(-1).float()
                    for idx, logit in zip(batch_idx, logits.tolist()):
                        clamped = max(-20.0, min(20.0, logit))
                        ordered_scores[idx] = 1.0 / (1.0 + math.exp(-clamped))
            return ordered_scores
        except Exception:
            logger.warning("Cross-Encoder reranker unavailable; falling back to hybrid RRF", exc_info=True)
            return None


_reranker = _CrossEncoderReranker()


def reranker_status() -> str:
    """Cross-Encoder state for /readyz; "failed" means chat runs on the hybrid RRF fallback."""
    return _reranker.status()


def warmup_reranker() -> None:
    """Preload Cross-Encoder weights during application startup so the first user query does not stall."""
    _reranker.warmup()


def _strip_question_noise(query: str) -> str:
    cleaned = _QUESTION_NOISE_SUFFIX_RE.sub(" ", query or "")
    return " ".join(cleaned.split()).strip() or (query or "").strip()


def _prepare_search_query(query: str) -> str:
    """Clean conversational suffixes and append accented CIT concepts for unaccented, everyday, or English queries."""
    cleaned = _strip_question_noise(query)
    lower_cleaned = cleaned.lower()
    ascii_cleaned = strip_vietnamese_accents(lower_cleaned)

    expansions: list[str] = []
    matched_spans: list[str] = []
    # Match longer phrases first so 'khong duoc tru' does not get shadowed by 'duoc tru'.
    for ascii_kw, accented in sorted(_UNACCENTED_TERM_EXPANSIONS, key=lambda item: len(item[0]), reverse=True):
        if ascii_kw in lower_cleaned and not any(ascii_kw in prev for prev in matched_spans):
            expansions.append(accented)
            matched_spans.append(ascii_kw)

    for syn_kw, accented in sorted(_CONCEPT_SYNONYM_EXPANSIONS, key=lambda item: len(item[0]), reverse=True):
        if re.search(rf"\b{re.escape(syn_kw)}\b", ascii_cleaned) and not any(
            syn_kw in prev for prev in matched_spans
        ):
            expansions.append(accented)
            matched_spans.append(syn_kw)

    if not expansions and ascii_cleaned == lower_cleaned and "tndn" in ascii_cleaned:
        expansions.append("thuế thu nhập doanh nghiệp")

    if expansions:
        return f"{cleaned} ({' '.join(expansions)})"
    return cleaned


def _prepare_rerank_query(query: str) -> str:
    """Keep a natural Vietnamese sentence while spelling out TNDN/CIT inline so PIT clauses are demoted."""
    cleaned = _strip_question_noise(query)
    if "thu nhập doanh nghiệp" not in cleaned.lower():
        if _THUE_TNDN_INLINE_RE.search(cleaned):
            cleaned = _THUE_TNDN_INLINE_RE.sub("thuế thu nhập doanh nghiệp", cleaned)
        elif _BARE_TNDN_INLINE_RE.search(cleaned):
            cleaned = _BARE_TNDN_INLINE_RE.sub("thuế thu nhập doanh nghiệp", cleaned)
        elif "cit rate" in cleaned.lower():
            cleaned = f"{cleaned} (thuế suất thuế thu nhập doanh nghiệp)"
    return cleaned


def _format_hit_for_rerank(hit: object) -> str:
    """Format structural heading + body without enactment years (temporal validity is already enforced by Qdrant)."""
    payload = getattr(hit, "payload", None) or {}
    meta_parts = [
        str(payload.get("article") or "").strip(),
        str(payload.get("clause") or "").strip(),
        str(payload.get("point") or "").strip(),
    ]
    header = " | ".join(part for part in meta_parts if part)
    raw_body = str(payload.get("text_content") or "").strip()
    body = _LEADING_DOC_NUMBER_LINE_RE.sub("", raw_body).strip()
    return f"[{header}] {body}" if header else body


def _tokenize_bm25(text: str) -> list[str]:
    lowered = (text or "").lower()
    accented_tokens = _BM25_TOKEN_RE.findall(lowered)
    ascii_tokens = _BM25_TOKEN_RE.findall(strip_vietnamese_accents(lowered))
    return accented_tokens + [tok for tok in ascii_tokens if tok not in accented_tokens]


def _compute_hybrid_rrf(query: str, hits: list, passages: list[str]) -> list[float]:
    """Combine dense vector rank, BM25Plus rank (RRF), and normalized BM25Plus lexical strength."""
    n = len(hits)
    if n == 0:
        return []
    if n == 1:
        return [1.0]

    dense_order = sorted(
        range(n),
        key=lambda i: (float(getattr(hits[i], "score", 0.0) or 0.0), -i),
        reverse=True,
    )
    dense_rank = {idx: rank for rank, idx in enumerate(dense_order, start=1)}

    corpus_tokens = [_tokenize_bm25(p) or ["_"] for p in passages]
    query_tokens = _tokenize_bm25(query) or ["_"]
    bm25 = BM25Plus(corpus_tokens)
    bm25_raw = [max(0.0, float(s)) for s in bm25.get_scores(query_tokens)]
    max_bm25 = max(bm25_raw, default=0.0)
    bm25_norm = [s / max_bm25 if max_bm25 > 0 else 0.0 for s in bm25_raw]

    bm25_order = sorted(range(n), key=lambda i: (bm25_raw[i], -i), reverse=True)
    bm25_rank = {idx: rank for rank, idx in enumerate(bm25_order, start=1)}

    max_rrf = 2.0 / (_RRF_K + 1)
    return [
        0.50 * (((1.0 / (_RRF_K + dense_rank[i])) + (1.0 / (_RRF_K + bm25_rank[i]))) / max_rrf)
        + 0.50 * bm25_norm[i]
        for i in range(n)
    ]


_MID_PERIOD_EXPIRED_PENALTY = 0.65


def _is_valid_at_period_end(hit: object, period_end: str | None) -> bool:
    if not period_end:
        return True
    payload = getattr(hit, "payload", None) or {}
    eff_to = str(payload.get("effective_to") or "").strip()
    if not eff_to:
        return True
    return eff_to[:10] >= period_end[:10]


_APPENDIX_QUERY_RE = re.compile(
    r"\b(?:mẫu|tờ\s+khai|phụ\s+lục|bảng\s+kê|chỉ\s+tiêu|hồ\s+sơ|biểu\s+mẫu|\d{2}(?:-\d+)?/[a-zđ]+)\b",
    re.IGNORECASE,
)
_FORM_CODE_RE = re.compile(r"\b(\d{2}(?:-\d+)?/[a-zđ]+)\b", re.IGNORECASE)
_APPENDIX_NON_FORM_PENALTY = 0.25


def _is_appendix_chunk(hit: object) -> bool:
    payload = getattr(hit, "payload", None) or {}
    article = str(payload.get("article") or "").strip().lower()
    clause = str(payload.get("clause") or "").strip().lower()
    return article.startswith("phụ lục") or clause.startswith("mẫu số")


def _rerank_hits(
    query: str,
    hits: list,
    limit: int,
    *,
    use_cross_encoder: bool = True,
    period_end: str | None = None,
) -> list:
    """Stage-1 Hybrid RRF shortlist followed by Stage-2 Neural Cross-Encoder reranking."""
    if not hits:
        return []

    asks_appendix = bool(_APPENDIX_QUERY_RE.search(query or ""))
    asked_form_codes = {m.lower() for m in _FORM_CODE_RE.findall(query or "")}
    if not asks_appendix:
        non_appendix = [h for h in hits if not _is_appendix_chunk(h)]
        if len(non_appendix) >= limit:
            hits = non_appendix

    rerank_query = _prepare_rerank_query(query)
    bm25_query = _prepare_search_query(query)
    bm25_passages = [
        f"{(getattr(h, 'payload', None) or {}).get('document_number', '')} {_format_hit_for_rerank(h)}"
        for h in hits
    ]
    ce_passages = [_format_hit_for_rerank(h) for h in hits]
    rrf_scores = _compute_hybrid_rrf(bm25_query, hits, bm25_passages)

    shortlist_size = min(len(hits), max(limit + 4, _RERANK_SHORTLIST_SIZE))
    shortlist_indices = sorted(
        range(len(hits)),
        key=lambda i: (rrf_scores[i], -i),
        reverse=True,
    )[:shortlist_size]

    rerank_probs = (
        _reranker.score(rerank_query, [ce_passages[i] for i in shortlist_indices])
        if use_cross_encoder
        else None
    )

    has_full_period_candidate = bool(
        period_end and any(_is_valid_at_period_end(hits[i], period_end) for i in shortlist_indices)
    )

    def _hit_multiplier(hit: object) -> float:
        mult = 1.0
        if has_full_period_candidate and not _is_valid_at_period_end(hit, period_end):
            mult *= _MID_PERIOD_EXPIRED_PENALTY
        if not asks_appendix and _is_appendix_chunk(hit):
            mult *= _APPENDIX_NON_FORM_PENALTY
        elif asked_form_codes:
            clause = str((getattr(hit, "payload", None) or {}).get("clause") or "").lower()
            if any(code in clause for code in asked_form_codes):
                mult *= 2.0
        return mult

    scored_hits: list[tuple[float, int, object]] = []
    if rerank_probs is not None:
        for pos, orig_idx in enumerate(shortlist_indices):
            hit = hits[orig_idx]
            prob = rerank_probs[pos]
            raw_score = getattr(hit, "score", None)
            dense_score = float(raw_score) if raw_score is not None else 0.5
            if prob < _RERANK_MIN_PROB and dense_score < 0.65:
                continue
            final_score = (0.80 * prob + 0.20 * rrf_scores[orig_idx]) * _hit_multiplier(hit)
            scored_hits.append((final_score, -orig_idx, hit))

        if not scored_hits:
            scored_hits = [
                (
                    (0.80 * rerank_probs[pos] + 0.20 * rrf_scores[orig_idx]) * _hit_multiplier(hits[orig_idx]),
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
            final_score = (0.70 * rrf_scores[orig_idx] + 0.30 * dense_score) * _hit_multiplier(hit)
            scored_hits.append((final_score, -orig_idx, hit))

    scored_hits.sort(reverse=True)
    return _cap_hits_per_document([hit for _, _, hit in scored_hits], limit)


def _cap_hits_per_document(ranked_hits: list, limit: int) -> list:
    """Preserve rank order while capping chunks per document, refilling from overflow if slots remain."""
    if limit <= 0:
        return []
    doc_cap = min(_MAX_CHUNKS_PER_DOCUMENT, max(limit - 1, 1))
    picked: list = []
    overflow: list = []
    per_doc: dict[str, int] = {}
    for hit in ranked_hits:
        doc_no = str((getattr(hit, "payload", None) or {}).get("document_number") or "").lower()
        if doc_no and per_doc.get(doc_no, 0) >= doc_cap:
            overflow.append(hit)
            continue
        per_doc[doc_no] = per_doc.get(doc_no, 0) + 1
        picked.append(hit)
        if len(picked) >= limit:
            return picked
    return picked + overflow[: limit - len(picked)]


def _is_rate_definition_chunk(hit: object) -> tuple[bool, bool]:
    """Return (is_general_rate_clause, is_revenue_tiered_rate_clause) using structural concepts only."""
    payload = getattr(hit, "payload", None) or {}
    header = " ".join(str(payload.get(k) or "") for k in ("article", "clause", "point")).lower()
    text = str(payload.get("text_content") or "").lower()
    if "%" not in text:
        return False, False
    if "thuế suất" not in header and "thuế suất" not in text:
        return False, False
    body = text.split("\n", 1)[-1] if "\n" in text else text
    if "giảm" in body and "thuế suất" not in body:
        return False, False
    if "ưu đãi" in header or "dầu khí" in body or "tối thiểu toàn cầu" in text or "thu nhập doanh nghiệp bổ sung" in text:
        return False, False
    has_revenue_tier = "doanh thu" in body
    return (not has_revenue_tier), has_revenue_tier


def _has_complete_rate_clauses(hits: list) -> bool:
    """True when retrieved chunks cover both the general CIT rate clause and revenue-tiered rate clauses."""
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
    if not asks_rate and _DEDUCTIBILITY_ONLY_RE.search(q_norm) and not _EXPLICIT_PAYABLE_RE.search(q_norm):
        return False
    asks_amount = bool(CALCULATION_QUESTION_RE.search(q_norm)) and any(
        kw in q_norm for kw in CALC_INTENT_KEYWORDS
    )
    return (asks_rate or asks_amount) and not _has_complete_rate_clauses(hits)


_MIN_STRICT_HITS = 8


def _build_temporal_filter(period_start: str, period_end: str, *, valid_at_end: bool = False) -> Filter:
    rfc_start = to_rfc3339(period_start, is_end=False)
    rfc_end = to_rfc3339(period_end, is_end=True)
    # Annual CIT settlement uses the law in force at the end of the period (e.g. 96/2015 expired 2026-03-10).
    lower = rfc_end if valid_at_end else rfc_start
    return Filter(
        must=[
            FieldCondition(key="status", match=MatchValue(value=DocumentStatus.APPROVED)),
            FieldCondition(key="effective_from", range=DatetimeRange(lte=rfc_end)),
            Filter(
                should=[
                    FieldCondition(key="effective_to", range=DatetimeRange(gte=lower)),
                    IsEmptyCondition(is_empty=PayloadField(key="effective_to")),
                    IsNullCondition(is_null=PayloadField(key="effective_to")),
                ]
            ),
        ],
    )


def _rate_source_priority(hit: object) -> tuple[int, str]:
    """Prefer National Assembly laws (/QH) with the latest effective_from when selecting rate clauses."""
    p = getattr(hit, "payload", None) or {}
    doc_no = str(p.get("document_number") or "")
    is_law = 1 if "/QH" in doc_no.upper() else 0
    return (is_law, str(p.get("effective_from") or ""))


def _select_diverse_rate_clauses(candidates: list, existing_hits: list, max_extra: int) -> list:
    """Ensure both a general rate clause and revenue-tiered rate clauses are represented."""
    has_general = any(_is_rate_definition_chunk(h)[0] for h in existing_hits)
    has_tiered = any(_is_rate_definition_chunk(h)[1] for h in existing_hits)

    seen_ids = {getattr(h, "id", None) for h in existing_hits if getattr(h, "id", None) is not None}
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

    # One revenue bracket alone lets the model read the wrong one (TS-05 cited only the 17% clause for 2 tỷ):
    # once an article's bracket is in context, its other brackets are added too.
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
        article_key = (str(payload.get("document_number") or ""), str(payload.get("article") or ""))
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


def _fetch_missing_article_siblings(hits: list, period_start: str, period_end: str) -> list:
    """Fetch Khoản 1 or explicitly cross-referenced clauses ('khoản X Điều này') of top-ranked articles."""
    if not hits or not hasattr(qdrant_client, "scroll"):
        return []

    anchor_doc = ""
    anchor_article = ""
    for candidate in hits[:3]:
        p = getattr(candidate, "payload", None) or {}
        doc_no = str(p.get("document_number") or "").strip()
        article = str(p.get("article") or "").strip()
        clause = str(p.get("clause") or "").strip()
        text = str(p.get("text_content") or "")
        if doc_no and article and article.lower().startswith("điều") and (
            clause or _SAME_ARTICLE_CLAUSE_REF_RE.search(text)
        ):
            anchor_doc = doc_no
            anchor_article = article
            break

    if not anchor_doc or not anchor_article:
        return []

    present_clauses = {
        str((getattr(h, "payload", None) or {}).get("clause") or "").strip()
        for h in hits
        if str((getattr(h, "payload", None) or {}).get("document_number") or "").strip() == anchor_doc
        and str((getattr(h, "payload", None) or {}).get("article") or "").strip() == anchor_article
    }

    target_clauses: list[str] = []
    if "Khoản 1" not in present_clauses and any(c and c != "Khoản 1" for c in present_clauses):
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
                    label = f"Khoản {int(num)}"
                    if label not in present_clauses and label not in target_clauses:
                        target_clauses.append(label)

    if not target_clauses:
        return []

    base_filter = _build_temporal_filter(period_start, period_end, valid_at_end=True)
    seen_ids = {getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None}
    siblings: list = []
    for clause_label in target_clauses[:_MAX_SIBLING_CLAUSES]:
        sibling_filter = Filter(
            must=[
                *(base_filter.must or []),
                FieldCondition(key="document_number", match=MatchValue(value=anchor_doc)),
                FieldCondition(key="article", match=MatchValue(value=anchor_article)),
                FieldCondition(key="clause", match=MatchValue(value=clause_label)),
            ]
        )
        try:
            points, _ = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=sibling_filter,
                limit=_SIBLING_SCROLL_LIMIT,
                with_payload=True,
                with_vectors=False,
            )
        except Exception:
            logger.debug("Sibling clause lookup skipped for %s", clause_label, exc_info=True)
            continue
        candidates = [
            pt
            for pt in (points or [])
            if getattr(pt, "id", None) not in seen_ids
            and str((getattr(pt, "payload", None) or {}).get("clause") or "").strip() == clause_label
        ]
        if not candidates:
            continue
        # The clause's opening chunk (no point label) carries its general rule; otherwise take the first point.
        pick = next(
            (pt for pt in candidates if not str((getattr(pt, "payload", None) or {}).get("point") or "").strip()),
            candidates[0],
        )
        siblings.append(pick)
        seen_ids.add(getattr(pick, "id", None))
    return siblings


_MAX_POINT_SIBLINGS = 2
_POINT_ANCHORS = 2
_POINT_LETTERS = "abcdđeghiklmnopqrstuvxy"
_POINT_LABEL_RE = re.compile(r"([a-zđ])(\d*)\s*$", re.IGNORECASE)


def _point_order(label: str) -> tuple[int, int]:
    """Order "Điểm a" < "Điểm b" < "Điểm c1" < "Điểm c2" < "Điểm đ" in Vietnamese alphabet order."""
    match = _POINT_LABEL_RE.search(label or "")
    if not match:
        return (len(_POINT_LETTERS), 0)
    letter, number = match.group(1).lower(), match.group(2)
    return (_POINT_LETTERS.find(letter) if letter in _POINT_LETTERS else len(_POINT_LETTERS), int(number or 0))


def _fetch_neighbour_points(hits: list, period_start: str, period_end: str) -> list:
    """Fetch the points next to a top-ranked point of the same clause.

    A clause often splits one rule across points: "tự xác định số thuế được giảm khi tạm nộp" (point a) and
    "doanh thu thực tế vượt 10 tỷ thì nộp đủ" (point b). Ranking may keep only one of them (MG-08 cited point b
    for a question answered by point a), so the points just before and after the anchor are added.
    """
    if not hits or not hasattr(qdrant_client, "scroll"):
        return []
    base_filter = _build_temporal_filter(period_start, period_end, valid_at_end=True)
    present = {
        tuple(str((getattr(h, "payload", None) or {}).get(k) or "").strip() for k in ("document_number", "article", "clause", "point"))
        for h in hits
    }
    seen_ids = {getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None}
    added: list = []
    for anchor in hits[:_POINT_ANCHORS]:
        p = getattr(anchor, "payload", None) or {}
        doc_no, article, clause, point = (str(p.get(k) or "").strip() for k in ("document_number", "article", "clause", "point"))
        if not (doc_no and article and clause and point):
            continue
        clause_filter = Filter(
            must=[
                *(base_filter.must or []),
                FieldCondition(key="document_number", match=MatchValue(value=doc_no)),
                FieldCondition(key="article", match=MatchValue(value=article)),
                FieldCondition(key="clause", match=MatchValue(value=clause)),
            ]
        )
        try:
            points, _ = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=clause_filter,
                limit=_SIBLING_SCROLL_LIMIT * 2,
                with_payload=True,
                with_vectors=False,
            )
        except Exception:
            logger.debug("Neighbour point lookup skipped for %s %s", article, clause, exc_info=True)
            continue
        by_point: dict[str, object] = {}
        for pt in points or []:
            label = str((getattr(pt, "payload", None) or {}).get("point") or "").strip()
            if label and label not in by_point:
                by_point[label] = pt
        if point not in by_point:
            by_point[point] = anchor
        ordered = sorted(by_point, key=_point_order)
        at = ordered.index(point)
        for label in (ordered[at - 1] if at > 0 else None, ordered[at + 1] if at + 1 < len(ordered) else None):
            if label is None:
                continue
            pick = by_point[label]
            if (doc_no, article, clause, label) in present or getattr(pick, "id", None) in seen_ids:
                continue
            added.append(pick)
            present.add((doc_no, article, clause, label))
            seen_ids.add(getattr(pick, "id", None))
            if len(added) >= _MAX_POINT_SIBLINGS:
                return added
    return added


# An article whose title is only about personal income tax ("Điều 2. Giảm 30% số thuế thu nhập cá nhân…").
_ARTICLE_TITLE_RE = re.compile(r"Điều\s+\d+[a-z]?\.\s+([^\n>]+?)(?:\s*->|\n|$)", re.IGNORECASE)
_PERSONAL_TAX_RE = re.compile(r"\bthu\s+nhập\s+cá\s+nhân\b", re.IGNORECASE)
_CORPORATE_TAX_RE = re.compile(r"\bdoanh\s+nghiệp\b", re.IGNORECASE)
_ASKS_ABOUT_INDIVIDUALS_RE = re.compile(r"\b(?:cá\s+nhân|ca\s+nhan|tncn|pit)\b", re.IGNORECASE)


def _is_personal_tax_article(hit: object) -> bool:
    payload = getattr(hit, "payload", None) or {}
    title_source = " ".join(str(payload.get(k) or "") for k in ("article", "text_content"))
    match = _ARTICLE_TITLE_RE.search(title_source)
    if not match:
        return False
    title = match.group(1)
    return bool(_PERSONAL_TAX_RE.search(title)) and not _CORPORATE_TAX_RE.search(title)


def drop_personal_tax_articles(question: str, hits: list) -> list:
    """Remove personal-income-tax articles from a CIT question's context unless it asks about individuals.

    Decrees such as NĐ 398 put the PIT reduction (Điều 2) next to the CIT reduction (Điều 3) with the same
    wording, and the model then answered a company question with "thuế thu nhập cá nhân" (KK-08).
    """
    if _ASKS_ABOUT_INDIVIDUALS_RE.search(question or ""):
        return hits
    kept = [hit for hit in hits if not _is_personal_tax_article(hit)]
    return kept or hits


_DOC_META_CACHE: tuple[float, dict[str, list[tuple[str, str, str]]]] | None = None
_DOC_META_TTL_SECONDS = 60.0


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
            res = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                limit=1000,
                offset=offset,
                with_payload=["document_number", "status", "effective_from", "effective_to"],
                with_vectors=False,
            )
            pts, offset = res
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


_REDUCTION_QUERY = "giảm 30% số thuế thu nhập doanh nghiệp phải nộp doanh thu năm không quá"
_REVENUE_AMOUNT_RE = re.compile(r"doanh\s+thu(?:\s+năm\s+\d{4})?\s*(?:là|=|:)?\s*(\d+(?:[.,]\d+)?)\s*(tỷ|triệu)\b", re.IGNORECASE)


def _fetch_reduction_clauses(question: str, hits: list, period_start: str, period_end: str) -> list:
    """Attach active 30% CIT reduction clauses when a payable-tax calculation has revenue and lacks them."""
    if not (CALCULATION_QUESTION_RE.search(question or "") and any(k in (question or "").lower() for k in CALC_INTENT_KEYWORDS)):
        return []
    if not _REVENUE_AMOUNT_RE.search(question or ""):
        return []
    if any("giảm 30%" in str((getattr(h, "payload", None) or {}).get("text_content") or "").lower() for h in hits):
        return []
    seen_ids = {getattr(h, "id", None) for h in hits if getattr(h, "id", None) is not None}
    candidates = TemporalRetriever._search(_REDUCTION_QUERY, period_start, period_end, 6)
    ranked = _rerank_hits(_REDUCTION_QUERY, candidates, 2, use_cross_encoder=False, period_end=period_end)
    return [h for h in ranked if getattr(h, "id", None) not in seen_ids and "giảm 30%" in str((getattr(h, "payload", None) or {}).get("text_content") or "").lower()]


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
        hit_refs = {
            ref
            for h in (hits or [])
            for ref in extract_document_numbers(str((getattr(h, "payload", None) or {}).get("document_number") or ""))
        }
        missing_refs = asked_refs - hit_refs
        if not missing_refs:
            return False
        index = _load_doc_metadata_index()
        if index is None:
            return False
        p_start, p_end = period_start[:10], period_end[:10]
        for ref in missing_refs:
            entries = index.get(ref)
            if not entries:
                return True
            has_valid = any(
                status == DocumentStatus.APPROVED
                and (not eff_from or eff_from <= p_end)
                and (not eff_to or eff_to >= p_end)
                for status, eff_from, eff_to in entries
            )
            if not has_valid:
                return True
        return False
    @staticmethod
    def retrieve(query: str, period_start: str, period_end: str, limit: int = _DEFAULT_LIMIT):
        effective_query = _prepare_search_query(query)
        candidate_limit = max(limit * 6, 40)
        hits = TemporalRetriever._search(effective_query, period_start, period_end, candidate_limit)
        return _rerank_hits(query, hits, limit, use_cross_encoder=True, period_end=period_end)

    @staticmethod
    def retrieve_for_chat(question: str, period_start: str, period_end: str, limit: int = _DEFAULT_LIMIT):
        """Retrieve ranked clauses for chat, expanding referenced same-article siblings and rate brackets."""
        hits = drop_personal_tax_articles(question, TemporalRetriever.retrieve(question, period_start, period_end, limit))
        siblings = _fetch_missing_article_siblings(hits, period_start, period_end)
        if siblings:
            hits = hits + siblings
        neighbours = _fetch_neighbour_points(hits, period_start, period_end)
        if neighbours:
            hits = hits + neighbours

        if not needs_rate_clauses(question, hits):
            reduction = _fetch_reduction_clauses(question, hits, period_start, period_end)
            return hits + reduction if reduction else hits

        # Rank rate-article candidates via Hybrid RRF, then prioritize current laws (/QH) before selecting brackets.
        rate_candidates = TemporalRetriever._search(_RATE_CLAUSE_QUERY, period_start, period_end, 35)
        ranked_rates = _rerank_hits(_RATE_CLAUSE_QUERY, rate_candidates, 18, use_cross_encoder=False, period_end=period_end)
        ranked_rates = sorted(ranked_rates, key=_rate_source_priority, reverse=True)
        extra = _select_diverse_rate_clauses(ranked_rates, hits, _MAX_RATE_CLAUSES)
        combined = hits + extra
        reduction = _fetch_reduction_clauses(question, combined, period_start, period_end)
        return combined + reduction if reduction else combined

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
        if len(strict_hits) >= _MIN_STRICT_HITS:
            return strict_hits
        # Few clauses survive the strict end-of-period filter: fall back to anything in force during the period.
        return TemporalRetriever._query(
            query_vector,
            _build_temporal_filter(period_start, period_end, valid_at_end=False),
            candidate_limit,
        )
