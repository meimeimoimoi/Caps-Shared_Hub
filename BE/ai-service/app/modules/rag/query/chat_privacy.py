"""Limit the context available to the chat model."""

import re
import unicodedata

from app.schemas.chat_dto import CHAT_EXCERPT_MAX_CHARS

_PRIVATE_LINE = re.compile(
    r"(?im)^.*(?:mã số thuế|số tài khoản|tên doanh nghiệp|tên người nộp thuế|"
    r"căn cước|hộ chiếu|địa chỉ|điện thoại|mst|cccd)\s*[:=].*$"
)
_EMAIL = re.compile(r"(?i)\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b")
_IDENTIFIER = re.compile(r"(?<![\w.,])(?:\+84[ .-]?)?(?:\d[ -]?){8,19}\d(?![\w.,])")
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


def relevant_history(question: str, history: list | None) -> list | None:
    terms = _keywords(question)
    turns = []
    for turn in history or []:
        clean = filter_text(turn.content)
        if len(_keywords(clean) & terms) >= 2:
            turns.append(turn.model_copy(update={"content": clean[:600]}))
    return turns[-2:] or None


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
