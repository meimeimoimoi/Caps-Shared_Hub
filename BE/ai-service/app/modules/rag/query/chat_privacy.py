"""Limit the context available to the chat model."""

import re
import unicodedata

from app.config import settings
from app.schemas.chat_dto import CHAT_EXCERPT_MAX_CHARS

_PRIVATE_LINE = re.compile(
    r"(?im)(?:^|(?<=[.!?])(?=[ \t]))(?:(?![.!?][ \t]).)*(?:mã số thuế|số tài khoản|tên doanh nghiệp|tên người nộp thuế|"
    r"căn cước|hộ chiếu|địa chỉ|điện thoại|mst|cccd)\s*[:=].*$"
)
_EMAIL = re.compile(r"(?i)\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b")
_IDENTIFIER = re.compile(r"(?<!\w)(?<!\d[.,])(?:\+84[ .-]?)?(?:\d[ -]?){8,19}\d(?!\w|[.,]\d|\s*(?:đồng|vnd|vnđ|đ|₫)(?!\w))", re.I)
_WORD = re.compile(r"[^\W\d_]{3,}", re.UNICODE)
_STOP = frozenset("tôi bạn này được không theo trong cùng trước phải hãy giúp mình tôi của cần muốn xin với sao văn bản những".split())


def filter_text(text: str) -> str:
    return _IDENTIFIER.sub("[đã ẩn]", _EMAIL.sub("[đã ẩn]", _PRIVATE_LINE.sub("", text))).strip()


def _keywords(text: str) -> set[str]:
    return set(_WORD.findall(_fold(text))) - {_fold(word) for word in _STOP}


def _fold(text: str) -> str:
    return "".join(
        char for char in unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
        if unicodedata.category(char) != "Mn"
    )


def relevant_history(question: str, history: list | None, limit: int | None = None) -> list | None:
    switches = re.compile(r"(?i)^\s*(?:chủ đề khác|đổi chủ đề|chuyển sang|đổi công ty|công ty khác|doanh nghiệp khác|bỏ qua nội dung trước)\b")
    if switches.search(question):
        return None
    turns = []
    for turn in history or []:
        if turn.role == "user" and switches.search(turn.content):
            turns.clear()
        clean = filter_text(turn.content)
        if clean:
            turns.append(turn.model_copy(update={"content": clean[:settings.CHAT_HISTORY_TURN_CHARS]}))
    window = settings.CIT_HISTORY_MAX_TURNS if limit is None else max(0, limit)
    return (turns[-window:] or None) if window else None


def sanitize_attachment_text(text: str) -> str:
    """Neutralize prompt fence delimiters inside untrusted attachment content."""
    return (text or "").replace("<<<", "«").replace(">>>", "»")


def attachment_prompt(excerpt: str) -> str:
    return f"<<<TAI_LIEU_DINH_KEM>>>\n{sanitize_attachment_text(excerpt)}\n<<<HET_TAI_LIEU_DINH_KEM>>>"


def relevant_attachment(question: str, extracted_text: str) -> str | None:
    terms = _keywords(question)
    clean = filter_text(extracted_text)
    windows = []
    # Preserve line boundaries so a relevant line cannot carry other rows of a form into the model.
    for segment in re.split(r"\n+|(?<=[.!?])\s+", clean):
        for start in range(0, len(segment), 900):
            chunk = segment[start:start + 900].strip()
            score = len(terms & _keywords(chunk))
            if score >= 2:
                windows.append((score, chunk))
    windows.sort(key=lambda pair: pair[0], reverse=True)
    excerpt = "\n\n".join(dict.fromkeys(chunk for _, chunk in windows[:2]))
    return sanitize_attachment_text(excerpt[:CHAT_EXCERPT_MAX_CHARS]) or None


def document_excerpts(question: str, documents: list[str]) -> str | None:
    """Keep file order and source line numbers without forwarding names or raw identifiers."""
    excerpts = []
    budget = CHAT_EXCERPT_MAX_CHARS // max(1, len(documents))
    terms = _keywords(question)
    for index, text in enumerate(documents, start=1):
        ranked = []
        for line, source in enumerate(text.splitlines(), start=1):
            clean = filter_text(source)
            for offset in range(0, len(clean), 900):
                fragment = clean[offset:offset + 900]
                score = len(terms & _keywords(fragment))
                if score >= 2:
                    ranked.append((score, line, sanitize_attachment_text(fragment)))
        if ranked:
            ranked.sort(key=lambda row: -row[0])
            excerpt = "\n".join(f"[Tệp {index}, dòng {line}] {text}" for _, line, text in ranked[:2])
            excerpts.append(excerpt[:budget - 2])
    return "\n\n".join(excerpts) or None
