import re
from typing import Any

from app.core.legal_refs import extract_document_numbers
from app.modules.drafting.tax_calculator import extract_template_fields
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

# A document number such as "67/2025/QH15" or "89/2026/TT-BTC"; the lookbehind skips dates like "15/12/2025".
_REF_DOCUMENT_RE = re.compile(r"(?<![\d/])(\d{1,4})/((?:19|20)\d{2})(?!\d)(?:/[\wĐđ\-]+)?")
_REF_ARTICLE_RE = re.compile(r"\bđiều\s+(\d+)\b", re.IGNORECASE)
_REF_CLAUSE_RE = re.compile(r"\bkhoản\s+(\d+)\b", re.IGNORECASE)
_REF_POINT_RE = re.compile(r"\bđiểm\s+([a-zđ]\d*)\b", re.IGNORECASE)
# "tháng 8/2026" or "quý 3/2026" is a month or quarter, not document number 8/2026.
_REF_MONTH_RE = re.compile(r"\b(?:tháng|quý)\s*$", re.IGNORECASE)
# A reference belongs to the sentence it is written in.
_REF_SENTENCE_BREAK_RE = re.compile(r"(?:[.;!?]\s|\n)")
# Article, clause and point written right after the document number: "89/2026/TT-BTC, Điều 12, Khoản 3".
_REF_TRAILING_PARTS_RE = re.compile(
    r"(?:\s*,?\s*(?:điều\s+\d+|khoản\s+\d+|điểm\s+[a-zđ]\d*)\b)+", re.IGNORECASE
)
_REF_NEXT_DOCUMENT_RE = re.compile(
    r"\s*,?\s*(?:của|tại)\s+(?:luật|nghị\s+định|thông\s+tư|quyết\s+định|nghị\s+quyết)\b", re.IGNORECASE
)
# Sentences are cut at their end only: a ";" inside one separates items of the same sentence.
_SENTENCE_END_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")

# (document "number/year", article, clause or None, point or None)
ArticleRef = tuple[str, str, str | None, str | None]


def _last_number(pattern: re.Pattern[str], text: str) -> str | None:
    found = pattern.findall(text)
    return found[-1].lower() if found else None


def _article_refs(text: str) -> list[tuple[ArticleRef, str]]:
    """References that name an article and a document number.

    Either order: "Điều 9, Khoản 2, Điểm b ... 67/2025/QH15" or "89/2026/TT-BTC, Điều 12, Khoản 3".
    """
    refs: list[tuple[ArticleRef, str]] = []
    previous_end = 0
    for match in _REF_DOCUMENT_RE.finditer(text or ""):
        before = text[previous_end : match.start()]
        previous_end = match.end()
        if _REF_MONTH_RE.search(before):
            continue
        breaks = list(_REF_SENTENCE_BREAK_RE.finditer(before))
        segment = before[breaks[-1].end() :] if breaks else before
        if _REF_ARTICLE_RE.search(segment) is None:
            after = _REF_TRAILING_PARTS_RE.match(text, match.end())
            # "…, Điều 5 của Luật …" names the article of the document written next, not of this one.
            if after is None or _REF_NEXT_DOCUMENT_RE.match(text, after.end()):
                continue
            segment = after.group(0)
            previous_end = after.end()
        article = _last_number(_REF_ARTICLE_RE, segment)
        if article is None:
            continue
        clause = _last_number(_REF_CLAUSE_RE, segment)
        point = _last_number(_REF_POINT_RE, segment)
        document = f"{int(match.group(1))}/{match.group(2)}"
        display = ", ".join(
            part
            for part in (f"Điểm {point}" if point else "", f"Khoản {clause}" if clause else "", f"Điều {article}")
            if part
        )
        refs.append(((document, article, clause, point), f"{display} {match.group(0)}"))
    return refs


def _source_part(pattern: re.Pattern[str], prefix: str, value: Any) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    found = pattern.search(text) or pattern.search(f"{prefix} {text}")
    return found.group(1).lower() if found else None


def _grounding_refs(
    citations: list[dict[str, Any]], retrieved_hits: list | None
) -> tuple[set[ArticleRef], set[str]]:
    """Articles the retrieved passages are or refer to, and the documents they come from."""
    sources = [
        (c.get("document_number"), c.get("article"), c.get("clause"), c.get("point"), c.get("text"))
        for c in citations or []
    ]
    for hit in retrieved_hits or []:
        payload = getattr(hit, "payload", None) or {}
        sources.append(
            (
                payload.get("document_number"),
                payload.get("article"),
                payload.get("clause"),
                payload.get("point"),
                payload.get("text_content"),
            )
        )
    grounded: set[ArticleRef] = set()
    documents: set[str] = set()
    for document, article, clause, point, text in sources:
        documents |= extract_document_numbers(str(document or ""))
        article_no = _source_part(_REF_ARTICLE_RE, "điều", article)
        if article_no is not None:
            for doc in extract_document_numbers(str(document or "")):
                grounded.add(
                    (
                        doc,
                        article_no,
                        _source_part(_REF_CLAUSE_RE, "khoản", clause),
                        _source_part(_REF_POINT_RE, "điểm", point),
                    )
                )
        grounded.update(ref for ref, _ in _article_refs(str(text or "")))
    return grounded, documents


def _is_invented_article(ref: ArticleRef, grounded: set[ArticleRef], documents: set[str]) -> bool:
    """A retrieved document cited at an article no passage supports; an unretrieved document is FABRICATED_LEGAL_BASIS."""
    return ref[0] in documents and not _is_grounded(ref, grounded)


def _is_grounded(ref: ArticleRef, grounded: set[ArticleRef]) -> bool:
    document, article, clause, point = ref
    return any(
        doc == document
        and art == article
        and (clause is None or src_clause is None or src_clause == clause)
        and (point is None or src_point is None or src_point == point)
        for doc, art, src_clause, src_point in grounded
    )


def _model_written_fields(draft_content: dict[str, Any], snapshot_data: Any, template_schema: Any) -> list[str]:
    """Keys whose text the model wrote: not a snapshot echo, not a legal basis field the code fills from citations."""
    code_filled = {
        str(f.get("id") or "") for f in extract_template_fields(template_schema) if f.get("fillMode") == "legal_basis"
    }
    snapshot_keys = set(snapshot_data or {}) if isinstance(snapshot_data, dict) else set()
    return [
        key
        for key, value in draft_content.items()
        if isinstance(value, str) and key not in snapshot_keys and key not in code_filled
    ]


def find_ungrounded_article_refs(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    template_schema: Any,
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> list[str]:
    """Article references the model wrote that no retrieved passage is or mentions.

    The document number alone is not enough: "Điều 10 Thông tư 89/2026" is invented when only the appendix of that
    circular was retrieved.
    """
    grounded, documents = _grounding_refs(citations, retrieved_hits)
    found: list[str] = []
    for key in _model_written_fields(draft_content, snapshot_data, template_schema):
        for ref, display in _article_refs(draft_content[key]):
            if _is_invented_article(ref, grounded, documents) and display not in found:
                found.append(display)
    return found


def remove_ungrounded_article_refs(
    draft_content: dict[str, Any],
    snapshot_data: Any,
    template_schema: Any,
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> tuple[dict[str, Any], bool]:
    """Drop the sentences that cite an article no retrieved passage supports."""
    grounded, documents = _grounding_refs(citations, retrieved_hits)
    cleaned = dict(draft_content)
    changed = False
    for key in _model_written_fields(draft_content, snapshot_data, template_schema):
        sentences = _SENTENCE_END_SPLIT_RE.split(draft_content[key])
        kept = [
            s for s in sentences if not any(_is_invented_article(ref, grounded, documents) for ref, _ in _article_refs(s))
        ]
        if len(kept) != len(sentences):
            cleaned[key] = " ".join(kept).strip()
            changed = True
    return cleaned, changed


def ungrounded_article_refs_issue(refs: list[str]) -> DraftIssueItem:
    return DraftIssueItem(
        code="UNGROUNDED_ARTICLE_REFERENCE",
        type="GROUNDING_ISSUE",
        severity=DraftIssueSeverity.BLOCKING,
        description=(
            "Bản nháp dẫn điều, khoản không có trong các đoạn văn bản được truy xuất; các câu này đã bị bỏ: "
            + "; ".join(refs[:5])
            + "."
        ),
    )
