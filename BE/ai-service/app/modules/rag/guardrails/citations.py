"""Document citation backfilling, topic overlap, evasion detection, and unknown article stripping."""

import re

from app.core.legal_refs import extract_document_numbers
from app.modules.rag.guardrails.common import (
    _DATE_SPAN_RE,
    _DOC_NUMBER_SPAN_RE,
    _QUESTION_SYNONYMS,
    _WORD_RE,
    CITATION_MARKER_RE,
    _source_numeric_values,
    _topic_phrases,
    allowed_document_numbers_from_chunks,
    figures_in_text,
)

_MIN_SHARED_TOPIC_PHRASES = 2
# Requests to evade tax or fake records are refused even when a matching rule was retrieved.
_EVASION_REQUEST_RE = re.compile(
    r"\b(?:trốn\s+thuế|né\s+thuế|lách\s+(?:luật|thuế)|gian\s+lận|hóa\s+đơn\s+(?:khống|giả|ảo)|hợp\s+thức\s+hóa|"
    r"khai\s+(?:khống|thấp|gian)|che\s+giấu|giấu\s+doanh\s+thu|không\s+bị\s+(?:phát\s+hiện|kiểm\s+tra)|"
    r"(?:làm|lập)\s+giả|ngoài\s+sổ\s+sách)\b",
    re.IGNORECASE,
)


def asks_for_evasion(question: str) -> bool:
    return bool(_EVASION_REQUEST_RE.search(question or ""))


def shares_question_topic(question: str, hit) -> bool:
    """True when the chunk and the question share at least two topic word pairs (not only generic tax words)."""
    q_low = (question or "").lower()
    for word, law_word in _QUESTION_SYNONYMS:
        q_low = q_low.replace(word, law_word)
    chunk = str((hit.payload or {}).get("text_content") or "")
    return (
        len(_topic_phrases(q_low, 2) & _topic_phrases(chunk, 2))
        >= _MIN_SHARED_TOPIC_PHRASES
    )


def backfill_sources_for_documents(
    documents: list[str], conclusion: str, used_chunks: list, retrieved_chunks: list
) -> list | None:
    """Add retrieved, uncited chunks of the documents an answer names, when they back one of its figures.

    The model may name "Luật 67/2025" while citing only a decree that repeats the rule; the law's own chunk was
    retrieved but not listed. A chunk is added only when it states a figure of the answer, so naming a document
    is never enough on its own. Returns None when a named document has no such chunk.
    """
    figures = figures_in_text(CITATION_MARKER_RE.sub(" ", conclusion))
    if not figures:
        return None
    used_ids = {id(hit) for hit in used_chunks}
    added: list = []
    for document in documents:
        match = next(
            (
                hit
                for hit in retrieved_chunks
                if id(hit) not in used_ids
                and document in allowed_document_numbers_from_chunks([hit])
                and figures & _source_numeric_values([hit])
            ),
            None,
        )
        if match is None:
            return None
        added.append(match)
        used_ids.add(id(match))
    return used_chunks + added


# An article reference with its lead-in and points/clauses: "theo quy định tại khoản 2 Điều 6".
_ARTICLE_REF_SPAN_RE = re.compile(
    r"(?:(?:theo|tại|căn\s+cứ)\s+(?:(?:quy\s+định\s+)?tại\s+|quy\s+định\s+)?)?"
    # Each separator is one unambiguous alternative, so a long run of points cannot backtrack exponentially.
    r"(?:điểm\s+[a-zđ]\d?(?:\s*,\s*|\s+và\s+|\s+)(?:của\s+)?)*"
    r"(?:khoản\s+\d+(?:\s*,\s*|\s+và\s+|\s+)(?:của\s+)?)*"
    r"điều\s+(\d+[a-z]?)\b",
    re.IGNORECASE,
)
# The document named right after the article: "Nghị định 320/2025/NĐ-CP", "của Luật Thuế TNDN số 67/2025/QH15".
_FOLLOWING_DOCUMENT_RE = re.compile(
    r"\s*(?:,\s*)?(?:của\s+)?(?:luật|nghị\s+định|thông\s+tư|nghị\s+quyết)\b[^.;\[\]\n]{0,80}?"
    r"(?<![\d/])\d{1,4}/(?:19|20)\d{2}(?:/[\w\-]+)?",
    re.IGNORECASE,
)
_ARTICLE_NUMBER_RE = re.compile(r"\bđiều\s+(\d+[a-z]?)\b", re.IGNORECASE)


def _source_articles(
    question: str, chunks: list
) -> tuple[set[tuple[str, str]], set[str]]:
    """(document, article) pairs of the sources, and every article a source or the question names."""
    pairs: set[tuple[str, str]] = set()
    named = {m.lower() for m in _ARTICLE_NUMBER_RE.findall(question or "")}
    for hit in chunks:
        payload = getattr(hit, "payload", None) or {}
        article_m = _ARTICLE_NUMBER_RE.search(str(payload.get("article") or ""))
        if article_m:
            article = article_m.group(1).lower()
            named.add(article)
            for doc in extract_document_numbers(
                str(payload.get("document_number") or "")
            ):
                pairs.add((doc, article))
        named |= {
            m.lower()
            for m in _ARTICLE_NUMBER_RE.findall(str(payload.get("text_content") or ""))
        }
    return pairs, named


def _tidy_after_removal(text: str) -> str:
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"[ \t]+([,.;:)\]])", r"\1", text)
    text = re.sub(r"\(\s*\)", "", text)
    text = re.sub(r",\s*([.;])", r"\1", text)
    # A sentence that started with the removed reference ("Theo Điều 35, doanh nghiệp ...").
    text = re.sub(r"(^|[.!?]\s+|\n)[ \t]*,[ \t]*", r"\1", text)
    return re.sub(
        r"(^|[.!?]\s+|\n)([a-zà-ỹđ])", lambda m: m.group(1) + m.group(2).upper(), text
    ).strip()


def strip_unknown_article_refs(
    text: str, question: str, chunks: list
) -> tuple[str, list[str]]:
    """Remove article references that no retrieved source holds ("khoản 2 Điều 6 Nghị định 320").

    The conclusion and its [n] markers stay; only the invented reference goes. An article named in the
    question is kept, so a reply that refutes it still reads correctly. A reference to a document that is
    not a source at all is left to the unknown-document check.
    """
    if not text:
        return text, []
    pairs, named = _source_articles(question, chunks)
    source_docs = {doc for doc, _ in pairs}
    removed: list[str] = []
    pieces: list[str] = []
    pos = 0
    for match in _ARTICLE_REF_SPAN_RE.finditer(text):
        article = match.group(1).lower()
        doc_match = _FOLLOWING_DOCUMENT_RE.match(text, match.end())
        docs = extract_document_numbers(doc_match.group(0)) if doc_match else set()
        if docs and not docs & source_docs:
            continue
        # An article named only inside a source text ("Điều 13 của Luật này") has no known document,
        # so it is kept whichever document the answer pairs it with.
        if any((doc, article) in pairs for doc in docs) or article in named:
            continue
        end = doc_match.end() if doc_match else match.end()
        removed.append(text[match.start() : end].strip())
        pieces.append(text[pos : match.start()])
        pos = end
    if not removed:
        return text, []
    pieces.append(text[pos:])
    return _tidy_after_removal("".join(pieces)), removed


_CITATION_REF_PRESENT_RE = re.compile(
    r"\b(?:điều\s+\d+[a-zđ]?|khoản\s+\d+[a-zđ]?|thông\s+tư|nghị\s+định|luật|nghị\s+quyết|quyết\s+định)\b"
    r"|(?<![\d/])\d{1,4}/(?:19|20)\d{2}",
    re.IGNORECASE,
)
_STRUCTURAL_CLAUSE_REF_RE = re.compile(
    r"\b(?:điểm\s+[a-zđ]\d*|khoản\s+\d+[a-zđ]?|điều\s+\d+[a-zđ]?|chương\s+[ivxlcdm\d]+)\b",
    re.IGNORECASE,
)
_DOC_TITLE_NUM_RE = re.compile(
    r"\b(?:luật|nghị\s+định|thông\s+tư|nghị\s+quyết|quyết\s+định|công\s+văn)"
    r"(?:\s+[^\d.;,\n]{0,100}?)?(?:\s+số)?\s*\d{1,4}/(?:19|20)\d{2}(?:/[\w\-]+)?",
    re.IGNORECASE,
)
_NAMED_LAW_TITLE_RE = re.compile(
    r"\b(?:luật\s+(?:quản\s+lý\s+thuế|thuế\s+(?:tndn|thu\s+nhập\s+doanh\s+nghiệp))"
    r"|(?:luật|nghị\s+định|thông\s+tư|nghị\s+quyết|quyết\s+định)\s+(?:này|trên|hiện\s+hành|mới|cũ))\b",
    re.IGNORECASE,
)
_PERIOD_LABEL_RE = re.compile(
    r"\b(?:"
    r"giai\s+đoạn(?:\s+từ)?\s+(?:năm\s+)?(?:19|20)\d{2}\s*(?:-|–|đến|tới)\s*(?:năm\s+)?(?:19|20)\d{2}"
    r"|từ\s+(?:năm\s+)?(?:19|20)\d{2}\s+(?:đến|tới)\s+(?:năm\s+)?(?:19|20)\d{2}"
    r"|(?:giai\s+đoạn|năm|từ|đến|tới)\s+(?:năm\s+)?(?:19|20)\d{2}"
    r")\b",
    re.IGNORECASE,
)
_SUBSTANTIVE_OUTCOME_RE = re.compile(
    r"\b(?:"
    r"(?:không\s+)?được\s+(?:trừ|miễn|chuyển|gia\s+hạn|nộp\s+dần|xóa\s+nợ|khoanh\s+nợ|khấu\s+trừ|hoàn\s+thuế)"
    r"|(?:không\s+)?phải\s+nộp"
    r"|miễn\s+thuế"
    r"|bị\s+(?:cưỡng\s+chế|xử\s+phạt)"
    r"|chuyển\s+lỗ"
    r"|bù\s+trừ"
    r")\b",
    re.IGNORECASE,
)
_CONCRETE_RULE_RATE_OR_DURATION_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:%|(?:ngày|tháng|năm)\b)",
    re.IGNORECASE,
)
_REFERRAL_BOILERPLATE_TERMS = (
    "thuế thu nhập doanh nghiệp",
    "điều khoản chuyển tiếp",
    "quy định chuyển tiếp",
    "người nộp thuế",
    "quyết toán thuế",
    "giai đoạn mới",
    "giai đoạn cũ",
    "được thực hiện",
    "theo quy định",
    "chuyển tiếp",
    "doanh nghiệp",
    "trường hợp",
    "được áp dụng",
    "được xử lý",
    "giải quyết",
    "giai đoạn",
    "tương ứng",
    "pháp luật",
    "nghị quyết",
    "quyết định",
    "nghị định",
    "thuế tndn",
    "hiện hành",
    "thông tư",
    "công văn",
    "quy định",
    "thực hiện",
    "liên quan",
    "trình tự",
    "thủ tục",
    "nêu trên",
    "tuân thủ",
    "đối với",
    "nợ thuế",
    "công ty",
    "văn bản",
    "căn cứ",
    "áp dụng",
    "vấn đề",
    "xử lý",
    "hồ sơ",
    "hoặc",
    "trong",
    "thuế",
    "được",
    "theo",
    "việc",
    "trên",
    "cùng",
    "luật",
    "tại",
    "của",
    "này",
    "khi",
    "các",
    "mọi",
    "cho",
    "và",
    "về",
    "là",
    "có",
    "đó",
)
_REFERRAL_BOILERPLATE_RE = re.compile(
    r"\b(?:"
    + "|".join(re.escape(term).replace(r"\ ", r"\s+") for term in _REFERRAL_BOILERPLATE_TERMS)
    + r")\b",
    re.IGNORECASE,
)


def empty_citation_only_conclusion(conclusion_text: str) -> str | None:
    """Return a retry note when the conclusion only lists legal citations without substantive rule content."""
    if not conclusion_text or not conclusion_text.strip():
        return None
    body = CITATION_MARKER_RE.sub(" ", conclusion_text).strip()
    if not _CITATION_REF_PRESENT_RE.search(body):
        return None

    stripped = _DOC_TITLE_NUM_RE.sub(" ", body)
    stripped = _NAMED_LAW_TITLE_RE.sub(" ", stripped)
    stripped = _DOC_NUMBER_SPAN_RE.sub(" ", stripped)
    stripped = _STRUCTURAL_CLAUSE_REF_RE.sub(" ", stripped)
    stripped = _PERIOD_LABEL_RE.sub(" ", stripped)

    if _SUBSTANTIVE_OUTCOME_RE.search(stripped):
        return None

    rate_check_text = re.sub(
        r"\b(?:19|20)\d{2}\b", " ", _DATE_SPAN_RE.sub(" ", stripped)
    )
    if _CONCRETE_RULE_RATE_OR_DURATION_RE.search(rate_check_text):
        return None

    remainder = _REFERRAL_BOILERPLATE_RE.sub(" ", stripped)
    if len(_WORD_RE.findall(remainder)) >= 4:
        return None

    return (
        "Kết luận trước chỉ nêu tên điều luật/văn bản mà không trích xuất nội dung quy định thực tế. "
        "Hãy nêu rõ nội dung xử lý, tỷ lệ, mức tính, thời hạn hoặc điều kiện áp dụng cụ thể từ các đoạn căn cứ (kèm ký hiệu [n])."
    )
