import logging
import math
import os
import re
import threading

from rank_bm25 import BM25Plus

from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.core.text_utils import strip_vietnamese_accents

logger = logging.getLogger(__name__)

_RERANK_MIN_PROB = 0.05
_MAX_CHUNKS_PER_DOCUMENT = 4
_RERANK_SHORTLIST_SIZE = 10
_RRF_K = 60
_RERANKER_MAX_LENGTH = 384
_RERANKER_BATCH_SIZE = 4
_MID_PERIOD_EXPIRED_PENALTY = 0.65
_APPENDIX_NON_FORM_PENALTY = 0.25
_SECTOR_MISMATCH_PENALTY = 0.5
# Payload key holding the cross-encoder probability of a hit for the question it was ranked for.
RERANK_SCORE_KEY = "rerank_score"

_QUESTION_NOISE_SUFFIX_RE = re.compile(
    r"(?:\b(?:có\s+đúng\s+không|đúng\s+hay\s+sai|đúng\s+không|phải\s+không|hay\s+không"
    r"|co\s+dung\s+khong|dung\s+hay\s+sai|dung\s+khong|phai\s+khong)\b|[?!])+",
    re.IGNORECASE,
)
_THUE_TNDN_INLINE_RE = re.compile(r"\bthuế\s+tndn\b", re.IGNORECASE)
_BARE_TNDN_INLINE_RE = re.compile(r"\btndn\b", re.IGNORECASE)
_LEADING_DOC_NUMBER_LINE_RE = re.compile(
    r"^[^\n]{0,80}?\d{1,4}/(?:19|20)\d{2}[^\n]*?—\s*"
)
_BM25_TOKEN_RE = re.compile(r"[0-9a-zà-ỹ]+(?:[-/][0-9a-zà-ỹ]+)*", re.IGNORECASE)
_APPENDIX_QUERY_RE = re.compile(
    r"\b(?:mẫu|phụ\s+lục|bảng\s+kê|chỉ\s+tiêu|biểu\s+mẫu|\d{2}(?:-\d+[a-zđ]?)?[/.][a-zđ]+)\b",
    re.IGNORECASE,
)
_FORM_CODE_RE = re.compile(r"\b(\d{2}(?:-\d+[a-zđ]?)?[/.][a-zđ]+)\b", re.IGNORECASE)
_LINE_ITEM_CODE_RE = re.compile(r"\bchỉ\s+tiêu\s+([A-Z]\d+[a-z]?)\b", re.IGNORECASE)
_PRIMARY_FORM_CODE_RE = re.compile(r"\b\d{2}[/.][a-zđ]+\b", re.IGNORECASE)
_SUB_SCHEDULE_CODE_RE = re.compile(r"\b\d{2}-\d+[a-zđ]?[/.][a-zđ]+\b", re.IGNORECASE)
_PRIMARY_RETURN_QUERY_RE = re.compile(
    r"\b(?:mẫu\s+tờ\s+khai|tờ\s+khai\s+quyết\s+toán)\b", re.IGNORECASE
)
_ASKS_SUB_SCHEDULE_RE = re.compile(r"\bphụ\s+lục\b", re.IGNORECASE)


def _normalize_form_code(code: str) -> str:
    return code.lower().replace(".", "/")


def _hit_matches_form_codes(hit: object, asked_form_codes: set[str]) -> bool:
    if not asked_form_codes:
        return False
    payload = getattr(hit, "payload", None) or {}
    haystack = (
        f"{payload.get('article') or ''} {payload.get('clause') or ''} "
        f"{str(payload.get('text_content') or '')[:400]}"
    )
    found = {_normalize_form_code(m) for m in _FORM_CODE_RE.findall(haystack)}
    return bool(asked_form_codes & found)


def _hit_matches_line_items(hit: object, asked_line_items: set[str]) -> bool:
    if not asked_line_items:
        return False
    payload = getattr(hit, "payload", None) or {}
    text = str(payload.get("text_content") or "")
    for code in asked_line_items:
        if re.search(rf"(?<![A-Za-z0-9]){re.escape(code)}(?![A-Za-z0-9])", text, re.IGNORECASE):
            return True
    return False


def _is_primary_return_appendix(hit: object) -> bool:
    """True when an appendix chunk belongs to a primary return form (e.g. 03.TNDN) rather than a sub-schedule (e.g. 03-8B.TNDN)."""
    if not _is_appendix_chunk(hit):
        return False
    article = str((getattr(hit, "payload", None) or {}).get("article") or "")
    return bool(_PRIMARY_FORM_CODE_RE.search(article)) and not _SUB_SCHEDULE_CODE_RE.search(article)


def _is_sub_schedule_appendix(hit: object) -> bool:
    """True when an appendix chunk belongs to a sub-schedule (e.g. 03-2.TNDN, 03-8B.TNDN)."""
    if not _is_appendix_chunk(hit):
        return False
    article = str((getattr(hit, "payload", None) or {}).get("article") or "")
    return bool(_SUB_SCHEDULE_CODE_RE.search(article))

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

_CONCEPT_SYNONYM_EXPANSIONS = (
    ("corporate income tax rate", "thuế suất thuế thu nhập doanh nghiệp"),
    ("cit rate", "thuế suất thuế thu nhập doanh nghiệp"),
    ("corporate income tax", "thuế thu nhập doanh nghiệp"),
    ("cong ty con", "doanh nghiệp có quan hệ liên kết công ty mẹ công ty con"),
    (
        "phat vi pham hop dong",
        "khoản tiền phạt bồi thường vi phạm hợp đồng kinh tế thu nhập khác",
    ),
    (
        "co phai nop",
        "thu nhập được miễn thuế doanh nghiệp có tổng doanh thu năm không quá",
    ),
    (
        "nghi mat",
        "chi có tính chất phúc lợi chi trực tiếp cho người lao động du lịch nghỉ mát",
    ),
    (
        "du lich",
        "chi có tính chất phúc lợi chi trực tiếp cho người lao động du lịch nghỉ mát",
    ),
    (
        "phuc loi",
        "chi có tính chất phúc lợi trực tiếp cho người lao động quỹ tiền lương thực hiện",
    ),
    ("dong phuc", "chi trang phục cho người lao động"),
    ("trang phuc", "chi trang phục cho người lao động"),
    ("giai the", "chấm dứt hoạt động giải thể thời hạn nộp hồ sơ quyết toán thuế"),
    ("pha san", "chấm dứt hoạt động phá sản thời hạn nộp hồ sơ quyết toán thuế"),
    ("mien thue", "thu nhập được miễn thuế"),
)

_SECTOR_SCOPED_TITLES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (r"kinh doanh bao hiem", (r"bao hiem",)),
    (
        r"tai san ma hoa",
        (r"tai san ma hoa", r"tien ma hoa", r"tien ao", r"tien so", r"crypto"),
    ),
    (r"san gon", (r"san gon", r"golf")),
    (r"thuy dien", (r"thuy dien",)),
    (r"dau khi", (r"dau khi",)),
    (r"xo so", (r"xo so",)),
    (r"y te cong lap", (r"y te", r"benh vien")),
    (r"truyen hinh|phat thanh", (r"truyen hinh", r"phat thanh")),
    (r"khoa hoc va cong nghe", (r"khoa hoc", r"cong nghe")),
    (r"thiet bi dien tu", (r"dien tu",)),
    (
        r"\boda\b|ho tro phat trien chinh thuc",
        (r"\boda\b", r"ho tro phat trien chinh thuc", r"vay uu dai"),
    ),
    (r"xa hoi hoa", (r"xa hoi hoa",)),
    (r"nha thau phu", (r"nha thau",)),
    (r"hop dong bt\b", (r"\bbt\b",)),
    (r"khau hao", (r"khau hao", r"tai san co dinh", r"\btscd\b")),
    (
        r"giao dich lien ket",
        (r"lien ket", r"\bapa\b", r"chuyen gia", r"lai vay", r"cong ty (?:me|con)"),
    ),
    (r"tranh danh thue hai lan", (r"hiep dinh", r"hai lan", r"nuoc ngoai")),
    (r"ho kinh doanh|ca nhan kinh doanh", (r"ho kinh doanh", r"ca nhan kinh doanh")),
    (r"toan cau", (r"toan cau", r"globe", r"thue bo sung", r"toi thieu")),
)
_SECTOR_SCOPED_TITLE_RES = tuple(
    (re.compile(title_pattern), tuple(re.compile(q) for q in question_patterns))
    for title_pattern, question_patterns in _SECTOR_SCOPED_TITLES
)
_GENERAL_FRAMEWORK_TITLE_RE = re.compile(
    r"\bluat\s+thue\s+thu\s+nhap\s+doanh\s+nghiep\b"
)


def _sector_scoped_questions(hit: object) -> tuple[re.Pattern[str], ...] | None:
    """Question patterns that make this hit's sector-scoped document relevant, or None for a general document."""
    payload = getattr(hit, "payload", None) or {}
    title = str(payload.get("document_title") or payload.get("doc_title") or "")
    ascii_title = strip_vietnamese_accents(title.lower())
    if not ascii_title or _GENERAL_FRAMEWORK_TITLE_RE.search(ascii_title):
        return None
    for title_re, question_res in _SECTOR_SCOPED_TITLE_RES:
        if title_re.search(ascii_title):
            return question_res
    return None


def _is_sector_mismatch(hit: object, ascii_query: str) -> bool:
    """True when the hit comes from a sector-scoped document and the question does not name that sector."""
    question_res = _sector_scoped_questions(hit)
    if question_res is None:
        return False
    return not any(q.search(ascii_query) for q in question_res)


def _reranker_cpu_threads() -> int:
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
    """Thread-safe lazy Cross-Encoder with CPU INT8 dynamic quantization for Vietnamese legal reranking."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tokenizer = None
        self._model = None
        self._device: str = "cpu"
        self._load_failed = False

    def status(self) -> str:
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
        model_kwargs = (
            {"torch_dtype": torch.float16} if self._device.startswith("cuda") else {}
        )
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
        logger.info(
            "Loaded Cross-Encoder reranker '%s' on %s", model_name, self._device
        )

    def warmup(self) -> None:
        if not settings.RAG_RERANKER_ENABLED:
            return
        self.score(
            "thuế thu nhập doanh nghiệp", ["Quy định về thuế thu nhập doanh nghiệp."]
        )

    def score(self, query: str, passages: list[str]) -> list[float] | None:
        if not passages or not settings.RAG_RERANKER_ENABLED or self._load_failed:
            return None
        try:
            import torch

            self._ensure_loaded()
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
                    logits = (
                        self._model(**inputs, return_dict=True).logits.view(-1).float()
                    )
                    for idx, logit in zip(batch_idx, logits.tolist()):
                        clamped = max(-20.0, min(20.0, logit))
                        ordered_scores[idx] = 1.0 / (1.0 + math.exp(-clamped))
            return ordered_scores
        except Exception:
            logger.warning(
                "Cross-Encoder reranker unavailable; falling back to hybrid RRF",
                exc_info=True,
            )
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
    for ascii_kw, accented in sorted(
        _UNACCENTED_TERM_EXPANSIONS, key=lambda item: len(item[0]), reverse=True
    ):
        if ascii_kw in lower_cleaned and not any(
            ascii_kw in prev for prev in matched_spans
        ):
            expansions.append(accented)
            matched_spans.append(ascii_kw)

    for syn_kw, accented in sorted(
        _CONCEPT_SYNONYM_EXPANSIONS, key=lambda item: len(item[0]), reverse=True
    ):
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


def _extract_body_only(raw_text: str) -> str:
    """Loại bỏ header breadcrumb dài để Cross-Encoder 384-token tập trung 100% vào nội dung điều luật."""
    text = (raw_text or "").strip()
    if "Nội dung:" in text:
        return text.split("Nội dung:", 1)[-1].strip()
    return _LEADING_DOC_NUMBER_LINE_RE.sub("", text).strip()


def _format_hit_for_rerank(hit: object) -> str:
    payload = getattr(hit, "payload", None) or {}
    article = str(payload.get("article") or "").strip()
    clause = str(payload.get("clause") or "").strip()
    point = str(payload.get("point") or "").strip()

    if not point:
        contained = payload.get("contained_points") or []
        if len(contained) == 1:
            point = str(contained[0]).strip()
        elif len(contained) > 1:
            point = f"{contained[0]}..{contained[-1]}"

    part_tag = ""
    total_parts = int(payload.get("total_parts") or 1)
    if total_parts > 1:
        part_tag = f"Phần {payload.get('part_index', 1)}/{total_parts}"

    meta_parts = [p for p in (article, clause, point, part_tag) if p]
    header = " | ".join(meta_parts)
    body = _extract_body_only(str(payload.get("text_content") or ""))
    return f"[{header}] {body}" if header else body


def _hit_matches_explicit_doc(hit: object, asked_doc_refs: set[str]) -> bool:
    if not asked_doc_refs:
        return False
    doc_no = str((getattr(hit, "payload", None) or {}).get("document_number") or "")
    return bool(asked_doc_refs & extract_document_numbers(doc_no))


def _tokenize_bm25(text: str) -> list[str]:
    lowered = (text or "").lower()
    accented_tokens = _BM25_TOKEN_RE.findall(lowered)
    ascii_tokens = _BM25_TOKEN_RE.findall(strip_vietnamese_accents(lowered))
    return accented_tokens + [tok for tok in ascii_tokens if tok not in accented_tokens]


def _compute_hybrid_rrf(query: str, hits: list, passages: list[str]) -> list[float]:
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
        0.50
        * (
            ((1.0 / (_RRF_K + dense_rank[i])) + (1.0 / (_RRF_K + bm25_rank[i])))
            / max_rrf
        )
        + 0.50 * bm25_norm[i]
        for i in range(n)
    ]


def _is_valid_at_period_end(hit: object, period_end: str | None) -> bool:
    if not period_end:
        return True
    payload = getattr(hit, "payload", None) or {}
    eff_to = str(payload.get("effective_to") or "").strip()
    if not eff_to:
        return True
    return eff_to[:10] >= period_end[:10]


def _is_appendix_chunk(hit: object) -> bool:
    payload = getattr(hit, "payload", None) or {}
    article = str(payload.get("article") or "").strip().lower()
    clause = str(payload.get("clause") or "").strip().lower()
    return article.startswith("phụ lục") or clause.startswith("mẫu số")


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

    # Không loại bỏ văn bản mà người dùng gọi đích danh số hiệu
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

    shortlist_size = min(len(hits), max(limit + 4, _RERANK_SHORTLIST_SIZE))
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
                _hit_matches_explicit_doc(hit, asked_doc_refs) and explicit_added < 6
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
            mult *= 1.25
        if not asks_appendix and _is_appendix_chunk(hit) and not is_explicit_doc:
            mult *= _APPENDIX_NON_FORM_PENALTY
        elif asked_form_codes:
            if _hit_matches_form_codes(hit, asked_form_codes):
                mult *= 2.0
                # Prefer part 1 of a multi-part form appendix (contains title & applicability scope)
                if int((getattr(hit, "payload", None) or {}).get("part_index") or 1) == 1:
                    mult *= 1.25
        elif asks_primary_return:
            if _is_primary_return_appendix(hit):
                mult *= 1.35
                if int((getattr(hit, "payload", None) or {}).get("part_index") or 1) == 1:
                    mult *= 1.15
            elif _is_sub_schedule_appendix(hit):
                mult *= 0.75
        if asked_line_items and _hit_matches_line_items(hit, asked_line_items):
            mult *= 1.8
            if _is_primary_return_appendix(hit):
                mult *= 1.2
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
                and dense_score < 0.65
                and not is_protected_explicit
            ):
                continue
            final_score = (0.80 * prob + 0.20 * rrf_scores[orig_idx]) * _hit_multiplier(
                hit
            )
            scored_hits.append((final_score, -orig_idx, hit))

        if not scored_hits:
            scored_hits = [
                (
                    (0.80 * rerank_probs[pos] + 0.20 * rrf_scores[orig_idx])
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
                0.70 * rrf_scores[orig_idx] + 0.30 * dense_score
            ) * _hit_multiplier(hit)
            scored_hits.append((final_score, -orig_idx, hit))

    scored_hits.sort(reverse=True)
    if len(asked_doc_refs) == 1:
        return [hit for _, _, hit in scored_hits[:limit]]
    return _cap_hits_per_document([hit for _, _, hit in scored_hits], limit)
