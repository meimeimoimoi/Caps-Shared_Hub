"""Citation formatting, context serialization, and model answer parsing for RAG and Drafting."""

from collections.abc import Sequence
from dataclasses import dataclass, field
import json
import re

from app.core.ai_response import strip_think_blocks
from app.modules.rag.guardrails import CITATION_MARKER_RE, citation_indexes
from app.schemas.statuses import AnswerStatus

_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)
_SECTION_PREFIX_RE = re.compile(
    r"^(?:\*\*|###?\s*)?(?:1\.\s*|2\.\s*|3\.\s*)?"
    r"(?:dữ\s+kiện|căn\s+cứ(?:\s+pháp\s+lý(?:\s+trích\s+dẫn)?)?|kết\s+luận)"
    r"(?:\*\*)?\s*[:\-–]\s*",
    re.IGNORECASE,
)
_CLEAN_QUESTION_CLARIFICATION_RE = re.compile(
    r"(?:^|\n)\s*Clarification:\s*.+$", re.IGNORECASE | re.DOTALL
)


def iso_date_only(value: str | None) -> str | None:
    if not value:
        return None
    clean = str(value).strip()
    return clean[:10] if len(clean) >= 10 else clean


def build_citations(retrieved_chunks: list, *, include_text: bool = True) -> list[dict]:
    """Build normalized legal citation dictionaries from Qdrant hit payloads."""
    citations = []
    for h in retrieved_chunks:
        p = h.payload or {}
        citation = {
            "legal_source_id": p.get("legal_source_id"),
            "document_number": p.get("document_number"),
            "doc_title": p.get("document_title") or p.get("doc_title"),
            "article": p.get("article"),
            "clause": p.get("clause"),
            "point": p.get("point"),
            "amends": p.get("amends"),
            "effective_from": iso_date_only(p.get("effective_from")),
            "effective_to": iso_date_only(p.get("effective_to")),
        }
        if include_text:
            citation["text"] = p.get("text_content")
        citations.append(citation)
    return citations


def format_context_chunks(retrieved_chunks: list) -> str:
    """Format retrieved chunks with numbered citation metadata headers for RAG and Drafting."""
    blocks: list[str] = []
    for idx, hit in enumerate(retrieved_chunks, start=1):
        payload = hit.payload or {}
        ref_parts = [
            str(part).strip()
            for part in (
                payload.get("document_number"),
                payload.get("document_title") or payload.get("doc_title"),
                payload.get("article"),
                payload.get("clause"),
                payload.get("point"),
                payload.get("amends"),
            )
            if part and str(part).strip()
        ]
        eff_from = iso_date_only(payload.get("effective_from"))
        eff_to = iso_date_only(payload.get("effective_to"))
        if eff_from or eff_to:
            eff_label = f"Hiệu lực: {eff_from or '...'} đến {eff_to or 'hiện tại'}"
            ref_parts.append(eff_label)

        header = f"[{idx}] " + (
            " | ".join(ref_parts) if ref_parts else "Căn cứ pháp lý"
        )
        text = str(payload.get("text_content") or "").strip()
        blocks.append(f"{header}\n{text}" if text else header)
    return "\n---\n".join(blocks)


def _build_canonical_legal_basis(used_chunks: list) -> str:
    lines: list[str] = []
    for idx, hit in enumerate(used_chunks, start=1):
        payload = hit.payload or {}
        parts = [
            str(part).strip()
            for part in (
                payload.get("document_number"),
                payload.get("document_title") or payload.get("doc_title"),
                payload.get("article"),
                payload.get("clause"),
                payload.get("point"),
                payload.get("amends"),
            )
            if part and str(part).strip()
        ]
        if parts:
            lines.append(f"[{idx}] " + ", ".join(parts) + ".")
    return (
        "\n".join(lines)
        or "Căn cứ theo tài liệu pháp lý đã được phê duyệt trong kho tri thức [1]."
    )


def _has_all_three_headings(text: str) -> bool:
    lowered = text.lower()
    return (
        0 <= lowered.find("dữ kiện") < lowered.find("căn cứ") < lowered.find("kết luận")
    )


@dataclass
class _ModelAnswer:
    answerable: bool | None = None
    used_sources: set[int] = field(default_factory=set)
    conclusion: str = ""
    plain_text: str | None = None

    def body_text(self) -> str:
        return self.plain_text if self.plain_text is not None else self.conclusion


def _coerce_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        return "\n".join(
            text for text in (_coerce_text(v) for v in value.values()) if text
        )
    if isinstance(value, list):
        return "\n".join(text for text in (_coerce_text(v) for v in value) if text)
    return str(value).strip()


def _parse_model_answer(raw_content: str) -> _ModelAnswer | None:
    """Parse the LLM reply; return None for malformed JSON that must not be shown verbatim."""
    text = strip_think_blocks(raw_content)
    fenced = _FENCE_RE.fullmatch(text)
    candidate = fenced.group(1).strip() if fenced else text
    if not candidate.startswith("{"):
        start, end = candidate.find("{"), candidate.rfind("}")
        candidate = candidate[start : end + 1] if 0 <= start < end else ""
    if candidate.startswith("{"):
        try:
            data = json.loads(candidate)
            if isinstance(data, dict):
                raw_ans = data.get("answerable")
                answerable = (
                    raw_ans
                    if isinstance(raw_ans, bool)
                    else (
                        raw_ans.strip().lower() == "true"
                        if isinstance(raw_ans, str)
                        and raw_ans.strip().lower() in ("true", "false")
                        else None
                    )
                )
                raw_sources = (
                    data.get("used_sources")
                    if isinstance(data.get("used_sources"), list)
                    else []
                )
                used_sources = {
                    int(s)
                    for item in raw_sources
                    if (s := str(item).strip().strip("[]")).isdigit()
                }
                conclusion = _SECTION_PREFIX_RE.sub(
                    "", _coerce_text(data.get("conclusion"))
                ).strip()
                return _ModelAnswer(
                    answerable=answerable,
                    used_sources=used_sources,
                    conclusion=conclusion,
                )
        except ValueError:
            pass
    if "{" in text and '"conclusion"' in text:
        return None
    return _ModelAnswer(plain_text=text) if text else None


def _renumber_markers(text: str, mapping: dict[int, int]) -> str:
    def _renumber(match: re.Match) -> str:
        cited = sorted(citation_indexes(match.group(0)))
        if not all(idx in mapping for idx in cited):
            return match.group(0)
        return "[" + ", ".join(str(mapping[idx]) for idx in cited) + "]"

    return CITATION_MARKER_RE.sub(_renumber, text)


def _format_three_part_answer(
    answer: _ModelAnswer,
    question: str,
    used_chunks: list,
    period_str: str,
    applied_assumptions: Sequence[str] | None = None,
) -> str:
    clean_q = " ".join(_CLEAN_QUESTION_CLARIFICATION_RE.sub("", question or "").split())
    facts = f"Câu hỏi tra cứu (kỳ tính thuế {period_str}): {clean_q}"
    assumptions = [
        item.strip() for item in (applied_assumptions or ()) if item and item.strip()
    ]
    if assumptions:
        facts += "\nGiả định áp dụng từ hồ sơ doanh nghiệp: " + "; ".join(assumptions)
    legal_basis = _build_canonical_legal_basis(used_chunks)
    if answer.plain_text is not None:
        if _has_all_three_headings(answer.plain_text):
            if (
                assumptions
                and "giả định áp dụng từ hồ sơ doanh nghiệp"
                not in answer.plain_text.lower()
            ):
                return re.sub(
                    r"(?im)^(dữ\s+kiện\s*:\s*\n?)",
                    lambda m: (
                        f"{m.group(1)}Giả định áp dụng từ hồ sơ doanh nghiệp: "
                        + "; ".join(assumptions)
                        + "\n"
                    ),
                    answer.plain_text,
                    count=1,
                )
            return answer.plain_text
        conclusion = (
            _SECTION_PREFIX_RE.sub("", answer.plain_text).strip() or answer.plain_text
        )
        return f"Dữ kiện:\n{facts}\n\nCăn cứ:\n{legal_basis}\n\nKết luận:\n{conclusion}"
    return (
        f"Dữ kiện:\n{facts}\n\nCăn cứ:\n{legal_basis}\n\nKết luận:\n{answer.conclusion}"
    )


def _outcome(status: AnswerStatus, answer: str, citations: list | None = None) -> dict:
    return {"answer_status": status, "answer": answer, "citations": citations or []}
