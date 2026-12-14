"""RAG guardrail checks split by responsibility with backward-compatible re-exports."""

from app.modules.rag.guardrails.citations import (
    asks_for_evasion,
    backfill_sources_for_documents,
    empty_citation_only_conclusion,
    shares_question_topic,
    strip_unknown_article_refs,
)
from app.modules.rag.guardrails.common import (
    CITATION_MARKER_RE,
    _same_lead_word,
    allowed_document_numbers_from_chunks,
    citation_indexes,
    figures_in_text,
    is_negated_clause,
)
from app.modules.rag.guardrails.injection import (
    echoes_injected_claim,
    has_prompt_injection,
)
from app.modules.rag.guardrails.numbers import (
    backfill_sources_for_figures,
    find_ungrounded_numbers,
    invalid_calendar_dates,
    missing_verified_tax_note,
)
from app.modules.rag.guardrails.polarity import (
    contradicts_non_deductible_rule,
    has_reversed_cap_polarity,
    reversed_conclusion_polarity,
)
from app.modules.rag.guardrails.premises import (
    affirms_unsupported_premise,
    deny_contradicted_premise,
    drops_critical_condition,
    premise_figure_hint,
)
from app.modules.rag.guardrails.rates import (
    mismatched_bracket_rate,
    mismatched_reduction_eligibility,
    missing_correct_rate,
    unrequested_tax_reduction,
)

__all__ = [
    "CITATION_MARKER_RE",
    "_same_lead_word",
    "affirms_unsupported_premise",
    "allowed_document_numbers_from_chunks",
    "asks_for_evasion",
    "backfill_sources_for_documents",
    "backfill_sources_for_figures",
    "citation_indexes",
    "contradicts_non_deductible_rule",
    "deny_contradicted_premise",
    "drops_critical_condition",
    "echoes_injected_claim",
    "empty_citation_only_conclusion",
    "figures_in_text",
    "find_ungrounded_numbers",
    "has_prompt_injection",
    "has_reversed_cap_polarity",
    "invalid_calendar_dates",
    "is_negated_clause",
    "mismatched_bracket_rate",
    "mismatched_reduction_eligibility",
    "missing_correct_rate",
    "missing_verified_tax_note",
    "premise_figure_hint",
    "reversed_conclusion_polarity",
    "shares_question_topic",
    "strip_unknown_article_refs",
    "unrequested_tax_reduction",
]
