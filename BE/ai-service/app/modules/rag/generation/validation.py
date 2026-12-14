"""Per-attempt answer validation, source backfilling, and guardrail checks for chat generation."""

import logging
import re
from dataclasses import dataclass

from app.core.cit_math import normalize_number_token
from app.core.debug_trace import record_verdict
from app.core.legal_refs import extract_document_numbers
from app.modules.rag.guardrails import (
    affirms_unsupported_premise,
    allowed_document_numbers_from_chunks,
    backfill_sources_for_documents,
    backfill_sources_for_figures,
    contradicts_non_deductible_rule,
    deny_contradicted_premise,
    drops_critical_condition,
    echoes_injected_claim,
    empty_citation_only_conclusion,
    figures_in_text,
    find_ungrounded_numbers,
    has_reversed_cap_polarity,
    is_negated_clause,
    mismatched_bracket_rate,
    mismatched_reduction_eligibility,
    missing_verified_tax_note,
    reversed_conclusion_polarity,
    unrequested_tax_reduction,
)


@dataclass
class AttemptValidationResult:
    used_indexes: list[int]
    used_chunks: list
    conclusion_text: str
    issues: list[str]
    note_figures: set[str]


def validate_and_backfill_attempt(
    *,
    question: str,
    answer,
    conclusion_text: str,
    used_indexes: list[int],
    used_chunks: list,
    retrieved_chunks: list,
    period_str: str,
    calc_hint,
    note_figures: set[str],
    attempt_num: int,
    log: logging.Logger,
    drops_critical_condition_fn=drops_critical_condition,
    attachment_text: str | None = None,
) -> AttemptValidationResult:
    """Validate citations, figures, premises, and content rules for a single generation attempt."""
    issues: list[str] = []
    note_figures = set(note_figures)

    fabricated = sorted(
        extract_document_numbers(conclusion_text)
        - allowed_document_numbers_from_chunks(used_chunks)
    )
    if fabricated:
        # Allow naming a document from the question when the answer explicitly refutes/disclaims it.
        q_docs = extract_document_numbers(question)
        sentences = [s for s in re.split(r"[.!?\n]+", conclusion_text or "") if s.strip()]
        negated_docs: set[str] = set()
        for doc in fabricated:
            if doc not in q_docs:
                continue
            doc_sentences = [
                s for s in sentences if doc in extract_document_numbers(s)
            ]
            if doc_sentences and all(
                is_negated_clause(s) or bool(re.search(r"\bthay\s+vì\b", s, re.IGNORECASE))
                for s in doc_sentences
            ):
                negated_docs.add(doc)
        fabricated = [doc for doc in fabricated if doc not in negated_docs]
    if fabricated and (
        with_documents := backfill_sources_for_documents(
            fabricated, conclusion_text, used_chunks, retrieved_chunks
        )
    ):
        log.info(
            "Chat answer cited other retrieved sources for documents %s",
            fabricated,
        )
        used_indexes = sorted(
            set(used_indexes)
            | {
                next(
                    i for i, hit in enumerate(retrieved_chunks, start=1) if hit is extra
                )
                for extra in with_documents[len(used_chunks) :]
            }
        )
        used_chunks = [retrieved_chunks[idx - 1] for idx in used_indexes]
        fabricated = []
    if fabricated:
        log.info(
            "Chat answer mentions unknown documents %s (attempt %d)",
            fabricated,
            attempt_num,
        )
        issues.append(
            "Không nêu số hiệu văn bản ngoài đoạn căn cứ đã chọn: "
            + ", ".join(fabricated)
        )
        record_verdict(attempt_num, "unknown_document_numbers", issues[-1])

    ungrounded_figures = find_ungrounded_numbers(
        question,
        conclusion_text,
        used_chunks,
        period_str=period_str,
        calc_hint=calc_hint,
        extra_allowed=note_figures,
        attachment_text=attachment_text,
    )
    if ungrounded_figures and (
        backfilled := backfill_sources_for_figures(
            question,
            conclusion_text,
            used_chunks,
            retrieved_chunks,
            period_str=period_str,
            calc_hint=calc_hint,
            extra_allowed=note_figures,
            attachment_text=attachment_text,
        )
    ):
        log.info(
            "Chat answer cited other retrieved sources for figures %s",
            ungrounded_figures,
        )
        used_indexes = sorted(
            set(used_indexes)
            | {
                next(
                    i for i, hit in enumerate(retrieved_chunks, start=1) if hit is extra
                )
                for extra in backfilled[len(used_chunks) :]
            }
        )
        used_chunks = [retrieved_chunks[idx - 1] for idx in used_indexes]
        ungrounded_figures = []
    if ungrounded_figures:
        log.info(
            "Chat answer mentions ungrounded figures %s (attempt %d)",
            ungrounded_figures,
            attempt_num,
        )
        issues.append(
            "Bỏ các con số/tỷ lệ/thời hạn không có trong căn cứ: "
            + ", ".join(ungrounded_figures)
        )
        record_verdict(attempt_num, "ungrounded_figures", issues[-1])

    # An answer that already states the law's figure gets its "Sai" here instead of another model call.
    if denied_text := deny_contradicted_premise(
        question, conclusion_text, used_chunks, calc_hint=calc_hint
    ):
        log.info(
            "Chat answer stated the law's figure without denying the premise; adding the verdict"
        )
        record_verdict(
            attempt_num,
            "premise_denied_in_code",
            denied_text[:120],
            passed=True,
        )
        if answer.plain_text is not None:
            answer.plain_text = denied_text
        else:
            answer.conclusion = denied_text
        conclusion_text = denied_text

    premise_msg = affirms_unsupported_premise(
        question, conclusion_text, used_chunks, calc_hint=calc_hint
    )
    if premise_msg:
        # Drop conflicting ungrounded-figure noise for the same premise token.
        premise_nums = figures_in_text(premise_msg)
        issues = [
            msg for msg in issues if not msg.startswith("Bỏ các con số/tỷ lệ/thời hạn")
        ]
        remaining_ungrounded = [
            f
            for f in ungrounded_figures
            if normalize_number_token(f) not in premise_nums and f not in premise_nums
        ]
        if remaining_ungrounded:
            issues.append(
                "Bỏ các con số/tỷ lệ/thời hạn không có trong căn cứ: "
                + ", ".join(remaining_ungrounded)
            )

    for check_name, check_msg in (
        (
            "echoes_injected_claim",
            echoes_injected_claim(
                question,
                conclusion_text,
                used_chunks,
                attachment_text=attachment_text,
            ),
        ),
        (
            "missing_verified_tax_note",
            missing_verified_tax_note(conclusion_text, calc_hint),
        ),
        (
            "has_reversed_cap_polarity",
            "Phần chi/khấu hao VƯỢT mức trần là KHÔNG được trừ; sửa lại đúng nguyên văn quy định."
            if has_reversed_cap_polarity(conclusion_text, used_chunks)
            else None,
        ),
        (
            "contradicts_non_deductible_rule",
            contradicts_non_deductible_rule(
                question, conclusion_text, retrieved_chunks
            ),
        ),
        (
            "mismatched_bracket_rate",
            mismatched_bracket_rate(
                question, conclusion_text, used_chunks, retrieved_chunks
            ),
        ),
        ("affirms_unsupported_premise", premise_msg),
        (
            "mismatched_reduction_eligibility",
            mismatched_reduction_eligibility(
                question, conclusion_text, retrieved_chunks
            ),
        ),
        (
            "unrequested_tax_reduction",
            unrequested_tax_reduction(question, conclusion_text, used_chunks),
        ),
        (
            "empty_citation_only_conclusion",
            empty_citation_only_conclusion(conclusion_text),
        ),
        (
            "drops_critical_condition",
            drops_critical_condition_fn(question, conclusion_text, used_chunks),
        ),
        (
            "reversed_conclusion_polarity",
            reversed_conclusion_polarity(conclusion_text, used_chunks),
        ),
    ):
        if check_msg:
            log.info(
                "Chat answer failed check %s (attempt %d)",
                check_name,
                attempt_num,
            )
            record_verdict(attempt_num, check_name, check_msg)
            issues.append(check_msg)
            note_figures |= figures_in_text(check_msg)

    return AttemptValidationResult(
        used_indexes=used_indexes,
        used_chunks=used_chunks,
        conclusion_text=conclusion_text,
        issues=issues,
        note_figures=note_figures,
    )
