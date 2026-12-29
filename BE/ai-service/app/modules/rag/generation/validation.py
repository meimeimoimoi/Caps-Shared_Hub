"""Per-attempt answer validation, source backfilling, and guardrail checks for chat generation."""

import logging
import re
from dataclasses import dataclass

from app.core.cit_math import normalize_number_token
from app.core.debug_trace import record_verdict
from app.core.legal_refs import extract_document_numbers
from app.modules.rag.query.tax_intent import TaxTreatment, folded, has_clear_request, intent_for, tax_treatment, taxes_in
from app.modules.rag.guardrails.common import CITATION_MARKER_RE, _topic_phrases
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


def missing_treatment_topics(treatment: TaxTreatment, chunks: list) -> list[str]:
    supported = set()
    for hit in chunks:
        supported.update(treatment.supported_topics((hit.payload or {}).get("text_content") or ""))
    return [topic for topic in treatment.topics if topic not in supported]


def only_listed_term(question: str, chunks: list) -> bool:
    """Distinguish a term in an enumeration from a definition of that term."""
    match = re.match(r"^([\w ]{2,55}?) la gi\b", folded(question))
    if not match:
        return False
    term = re.escape(match[1].strip())
    listed = False
    for hit in chunks:
        text = folded((hit.payload or {}).get("text_content", "")).split("noi dung:")[-1]
        if not re.search(rf"\b{term}\b", text):
            continue
        if re.search(rf"\b{term}\s+(?:la|duoc hieu|bao gom|gom|co nghia)\b", text):
            return False
        listed |= bool(re.search(rf",\s*{term}\b|\b{term}\s*,", text))
    return listed


def missing_payroll_exception(treatment: TaxTreatment, conclusion: str, chunks: list) -> tuple[int, str] | None:
    """Complete only a negative answer backed by an explicit non-deductibility provision."""
    body = folded(conclusion)
    if (not re.search(r"\bkhong (?:duoc )?tru\b", body) or "TNCN" not in taxes_in(body)
            or re.search(r"\b(?:hop dong|ngoai le|tru khi|tru truong hop|neu|luon luon|moi truong hop)\b", body)):
        return None
    for index, hit in enumerate(chunks):
        text = (hit.payload or {}).get("text_content", "")
        exception = treatment.payroll_exception(text)
        if exception and "khong duoc tru" in folded(text.partition("Nội dung:")[0]) and "Nội dung:" in text:
            return index, exception
    return None


def missing_answer_parts(question: str, answer: str) -> list[str]:
    """Structured answers are verified per task. Never certify a flat reply for known multiple tasks."""
    intent = intent_for(question)
    if intent and intent.tasks:
        if not intent.multipart:
            return []
        return [f"ý {i}" for i in range(1, len(intent.tasks) + 1)]

    # Offline fallback: require overlap on distinct topics in independent questions.
    parts = re.split(r"\s+(?:và|va|đồng thời|dong thoi)\s+|[?;]", question.lower())
    requests = [part.strip() for part in parts if has_clear_request(part)]
    if len(requests) < 2:
        return []
    body = folded(re.split(r"(?i)kết luận\s*:", answer)[-1])
    missing = []
    for part in requests:
        topics = _topic_phrases(part, 2)
        if topics and not any(folded(term) in body for term in topics):
            missing.append(part)
    return missing


def _coverage_issue(question: str, conclusion: str, chunks: list) -> str | None:
    """Check the conclusion itself, excluding echoed facts and legal headers."""
    body = folded(re.split(r"(?i)kết luận\s*:", conclusion)[-1])
    content = CITATION_MARKER_RE.sub("", body).strip()
    if content.rstrip("?.! ") == folded(question).rstrip("?.! ") or content.endswith("?"):
        return "Trả lời trực tiếp thay vì nhắc lại câu hỏi."
    if missing := missing_answer_parts(question, conclusion):
        return "Chưa trả lời đủ các ý về " + " và ".join(missing) + "."
    treatment = tax_treatment(question)
    if treatment:
        if missing_treatment_topics(treatment, chunks):
            return f"Trích dẫn đúng đoạn nói về thuế {treatment.tax} và {' và '.join(treatment.topics)}."
        if treatment.tax not in taxes_in(body):
            return f"Kết luận phải trả lời trực tiếp về thuế {treatment.tax}."
        if treatment.revenue and not re.search(r"\bdoanh thu\b", body):
            return "Nêu rõ khoản thuế có tính vào doanh thu hay không."
        if treatment.expense and not re.search(r"\b(?:duoc tru|khong tru|tinh vao chi phi)\b", body):
            return "Nêu rõ khoản thuế có được tính vào chi phí được trừ hay không."
        if any(treatment.payroll_exception((hit.payload or {}).get("text_content", "")) for hit in chunks):
            if not ("hop dong" in body and "luong" in body and
                    re.search(r"(?:khong|chua) (?:bao gom|gom|bao ham)", body)):
                return "Giữ nguyên ngoại lệ về hợp đồng lao động và điều kiện tiền lương trong căn cứ."
    return None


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

    if issue := _coverage_issue(question, conclusion_text, used_chunks):
        record_verdict(attempt_num, "incomplete_answer", issue)
        issues.append(issue)
    return AttemptValidationResult(
        used_indexes=used_indexes,
        used_chunks=used_chunks,
        conclusion_text=conclusion_text,
        issues=issues,
        note_figures=note_figures,
    )
