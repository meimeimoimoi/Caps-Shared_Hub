"""Build a bounded, request-local evidence map for multi-part questions."""
from dataclasses import dataclass
from itertools import zip_longest
import time

from app.config import settings
from app.core.legal_refs import extract_document_numbers
from app.modules.rag.guardrails.common import _topic_phrases, canonical_terms
from app.modules.rag.query.tax_intent import folded, normalize_terms, query_intent, tax_treatment
from app.modules.rag.retrieval.context_budget import _apply_prompt_budget, _hit_key
from app.schemas.ai_results import IntentTask, QueryIntent

_LABELS = {
    "definition": "Giải thích thuật ngữ",
    "eligibility": "Điều kiện áp dụng",
    "deductibility": "Chi phí được trừ",
    "lookup": "Quy định cần tra cứu",
    "comparison": "So sánh quy định",
    "calculation": "Cách tính và số tiền",
    "case": "Áp dụng cho trường hợp cụ thể",
}


@dataclass(frozen=True)
class EvidencePart:
    task: IntentTask
    label: str
    question: str
    sources: tuple[int, ...]
    treatment: str = "none"
    subject: str = ""


def _unique_hits(pools):
    seen = set()
    for row in zip_longest(*pools):
        for hit in row:
            if hit is not None and (key := _hit_key(hit)) not in seen:
                seen.add(key)
                yield hit


def _grounded_span(spans, index, count, question):
    if len(spans) != count:
        return ""
    value = spans[index].strip()
    if not value or len(value) > settings.RAG_PART_MAX_CHARS or value.casefold() not in question.casefold():
        return ""
    return value


def _topic_key(text):
    return folded(canonical_terms(text))


def _prefer_subject(pool, subject):
    if not subject:
        return pool
    term = _topic_key(subject)
    focused = [hit for hit in pool if term in _topic_key(hit.payload.get("text_content", ""))]
    # Prefer provisions about the subject over incidental references in exceptions.
    headings = []
    for hit in focused:
        header, separator, _ = hit.payload["text_content"].partition("Nội dung:")
        if separator and header.strip() and term in _topic_key(header.strip().splitlines()[-1]):
            headings.append(hit)
    return headings or focused or pool


def retrieve_parts(retriever, question: str, intent: QueryIntent, start: str, end: str,
                   revenue_tier: str | None, deadline: float) -> tuple[list, list[EvidencePart]]:
    """Only user text can supply facts. Keep shared context for elliptical follow-ups."""
    original = normalize_terms(question)
    treatment = tax_treatment(question)
    subjects = [_grounded_span(intent.subjects, i, len(intent.tasks), original)
                for i in range(len(intent.tasks))]
    # Generic actors are not distinct legal topics. Inherit only an unambiguous subject.
    specific = [s for s in subjects if _topic_phrases(s, 1)]
    shared = specific[0] if len({_topic_key(s) for s in specific}) == 1 else ""
    distinct = len({_topic_key(s) for s in specific}) > 1
    pools = {}
    parts = []
    for i, task in enumerate(intent.tasks):
        if time.monotonic() >= deadline:
            raise TimeoutError("Multi-part retrieval deadline exceeded")
        fragment = _grounded_span(intent.fragments, i, len(intent.tasks), original)
        subject = subjects[i] if subjects[i] in specific else shared
        label = _LABELS[task]
        facet = intent.treatment
        if treatment and facet == "both":
            facet = "expense" if task == "deductibility" else "revenue"
            label = f"{treatment.tax} trong " + ("chi phí được trừ" if facet == "expense" else "doanh thu")
        prompt = f"{label} · {fragment}" if fragment else label
        search = f"{subject} {prompt}. {original}".strip()
        single = intent.model_copy(update={"tasks": (task,), "fragments": (), "treatment": facet})
        if search not in pools:
            with query_intent(search, single):
                hits = retriever.retrieve_for_part(search, start, end, revenue_tier=revenue_tier)
                if extract_document_numbers(original) and retriever.has_unavailable_explicit_document(
                    original, hits, start, end
                ):
                    hits = []
                # A shared result pool may include a sibling topic. Only let a distinct
                # subject use passages that actually identify it.
                if distinct and subject:
                    hits = [hit for hit in hits if _topic_key(subject) in _topic_key(hit.payload.get("text_content", ""))]
                pools[search] = _prefer_subject(hits, subject)
        title = label
        if intent.tasks.count(task) > 1:
            title = f"{label} · {subject or fragment or str(i + 1)}"
        parts.append((task, title, fragment or original, facet, pools[search], subject if distinct else ""))
    hits = _apply_prompt_budget(list(_unique_hits(pools.values())))
    indexes = {_hit_key(hit): i for i, hit in enumerate(hits, 1)}
    return hits, [
        EvidencePart(task, label, source, tuple(dict.fromkeys(
            indexes[key] for hit in pool if (key := _hit_key(hit)) in indexes
        )), facet, subject)
        for task, label, source, facet, pool, subject in parts
    ]
