import logging
import time

from app.core.debug_trace import record_attempt, record_refusal, record_verdict
from app.core.legal_refs import extract_document_numbers
from app.core.models import llm_model
from app.modules.rag.cap_calculator import compute_cap_excess_hint
from app.modules.rag.cit_calculator import compute_chat_cit_hint
from app.modules.rag.clarification import detect_missing_case_clarification
from app.modules.rag.fallback import (
    QUOTE_FALLBACK_MIN_RERANK_SCORE,
    _quote_top_source,
)
from app.modules.rag.formatting import (
    _format_three_part_answer,
    _outcome,
    _parse_model_answer,
    _renumber_markers,
    build_citations,
    format_context_chunks,
    iso_date_only,
)
from app.modules.rag.formula_calculator import (
    MissingFacts,
    evaluate_formula,
)
from app.modules.rag.guardrails import (
    allowed_document_numbers_from_chunks,
    citation_indexes,
    drops_critical_condition,
    missing_correct_rate,
    premise_figure_hint,
    strip_unknown_article_refs,
)
from app.modules.rag.prompts import build_grounded_answer_prompt
from app.modules.rag.validation import validate_and_backfill_attempt
from app.schemas.answers import (
    INSUFFICIENT_KNOWLEDGE_ANSWER,
    UNSUPPORTED_QUESTION_ANSWER,
)
from app.schemas.statuses import AnswerStatus

logger = logging.getLogger(__name__)

_RELEVANT_SOURCE_SCORE = 0.6


class GroundedGenerator:
    @staticmethod
    def generate_answer(
        question: str,
        retrieved_chunks: list,
        period_str: str,
        *,
        deadline: float | None = None,
        last_conclusion: str | None = None,
    ) -> dict:
        if not retrieved_chunks:
            record_refusal("no_retrieved_chunks")
            return _outcome(AnswerStatus.REJECTED, INSUFFICIENT_KNOWLEDGE_ANSWER)

        if clarification_msg := detect_missing_case_clarification(
            question, retrieved_chunks
        ):
            record_refusal("need_clarification_missing_case")
            return _outcome(AnswerStatus.NEED_CLARIFICATION, clarification_msg)

        # Chạy các calculator thuần Python trước (0 tốn LLM)
        tax_hint = compute_chat_cit_hint(question, retrieved_chunks)
        has_computed_tax = bool(tax_hint and not tax_hint.formula_only)
        cap_hint = (
            None
            if has_computed_tax
            else compute_cap_excess_hint(question, retrieved_chunks)
        )

        # Chỉ chạy evaluate_formula (có thể gọi qwen3:8b) khi 2 calculator trên chưa ra kết quả
        formula_hint = None
        if not has_computed_tax and cap_hint is None:
            if deadline is not None and time.monotonic() >= deadline:
                raise TimeoutError("Chat generation deadline exceeded.")
            formula_result = evaluate_formula(question, retrieved_chunks)
            if isinstance(formula_result, MissingFacts):
                logger.info(
                    "Chat question lacks facts for its formula: %s",
                    ", ".join(formula_result.facts),
                )
                record_refusal("need_clarification_missing_formula_facts")
                return _outcome(AnswerStatus.NEED_CLARIFICATION, formula_result.message)
            formula_hint = formula_result

        context = format_context_chunks(retrieved_chunks)
        source_count = len(retrieved_chunks)
        scores = [
            round(float(getattr(hit, "score", 0) or 0), 3) for hit in retrieved_chunks
        ]
        calc_hint = (
            tax_hint if has_computed_tax else cap_hint or formula_hint or tax_hint
        )
        retry_note: str | None = None
        # Figures a content check put in its retry note (a summed total, the correct rate) are not ungrounded.
        note_figures: set[str] = set()
        last_used_chunks: list = []

        attempt = 0
        max_attempts = 2
        while attempt < max_attempts:
            if deadline is not None and time.monotonic() >= deadline:
                raise TimeoutError("Chat generation deadline exceeded.")

            prompt = build_grounded_answer_prompt(
                question=question,
                context=context,
                period_str=period_str,
                retry_note=retry_note,
                calc_hint_block=calc_hint.prompt_block if calc_hint else None,
                previous_conclusion=last_conclusion,
            )
            llm_started = time.perf_counter()
            res = llm_model.invoke(prompt)
            answer = _parse_model_answer(str(res.content or ""))
            record_attempt(
                attempt + 1,
                str(res.content or ""),
                (time.perf_counter() - llm_started) * 1000,
                retry_note=retry_note,
                answerable=None if answer is None else answer.answerable,
                used_sources=None if answer is None else sorted(answer.used_sources),
            )

            if answer is None:
                record_verdict(
                    attempt + 1, "unparseable_output", "Model reply was not valid JSON"
                )
                if attempt + 1 < max_attempts:
                    retry_note = (
                        'Đầu ra trước không phải JSON hợp lệ (có thể do chưa escape dấu ngoặc kép " trong chuỗi conclusion). '
                        'Hãy trả về DUY NHẤT 1 đối tượng JSON hợp lệ, tránh dùng dấu ngoặc kép chưa escape bên trong "conclusion".'
                    )
                    attempt += 1
                    continue
                record_refusal("unparseable_output")
                return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)

            if answer.answerable is False:
                record_verdict(
                    attempt + 1,
                    "unparseable_output" if answer is None else "not_answerable",
                    "Model reply was not valid JSON"
                    if answer is None
                    else "Model set answerable=false",
                )
                top = max((s for s in scores if s), default=0.0)
                question_docs = extract_document_numbers(question)
                missing_named_doc = bool(
                    question_docs
                    and not (
                        question_docs
                        & allowed_document_numbers_from_chunks(retrieved_chunks)
                    )
                )
                if (
                    attempt == 0
                    and answer is not None
                    and top >= _RELEVANT_SOURCE_SCORE
                    and not missing_named_doc
                ):
                    logger.info(
                        "Chat answer not answerable with relevant sources (top=%.3f); asking again",
                        top,
                    )
                    retry_note = (
                        f"Lần trước bạn đặt answerable = false, nhưng các đoạn căn cứ [1]–[{source_count}] có thể liên quan. "
                        "Đọc lại từng đoạn: nếu có đoạn quy định trực tiếp về vấn đề được hỏi thì đặt answerable = true và trả lời; "
                        'với câu hỏi đúng/sai mà con số khác căn cứ thì mở đầu bằng "Sai." và nêu con số đúng trong căn cứ. '
                        "Chỉ giữ answerable = false khi không đoạn nào nói về vấn đề này."
                    )
                    if hint := premise_figure_hint(question, retrieved_chunks):
                        retry_note += " " + hint
                    max_attempts = 3
                    attempt += 1
                    continue
                if answer is not None and (
                    quoted := _quote_top_source(
                        question, retrieved_chunks, period_str, "not_answerable"
                    )
                ):
                    record_verdict(
                        attempt + 1, "quote_top_source", "not_answerable", passed=True
                    )
                    return quoted
                logger.info("Chat answer rejected: not answerable (scores=%s)", scores)
                record_refusal(
                    "unparseable_output" if answer is None else "not_answerable"
                )
                return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)
            if answer.plain_text is None and not answer.conclusion:
                logger.info(
                    "Chat answer rejected: empty conclusion (scores=%s)", scores
                )
                record_verdict(
                    attempt + 1, "empty_conclusion", "Model reply had no conclusion"
                )
                record_refusal("empty_conclusion")
                return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)

            conclusion_text = answer.body_text()
            # An article no source holds is removed here instead of asking again, which could end in a refusal.
            cleaned_text, unknown_refs = strip_unknown_article_refs(
                conclusion_text, question, retrieved_chunks
            )
            if unknown_refs:
                logger.info(
                    "Chat answer named articles outside the sources %s; removed",
                    unknown_refs,
                )
                record_verdict(
                    attempt + 1,
                    "unknown_article_refs",
                    "Removed: " + "; ".join(unknown_refs),
                    passed=True,
                )
                if answer.plain_text is not None:
                    answer.plain_text = cleaned_text
                else:
                    answer.conclusion = cleaned_text
                conclusion_text = cleaned_text
            referenced = citation_indexes(conclusion_text)
            if any(not 1 <= idx <= source_count for idx in referenced):
                logger.info(
                    "Chat answer rejected: marker outside sources %s",
                    sorted(referenced),
                )
                record_verdict(
                    attempt + 1,
                    "marker_outside_sources",
                    f"Markers {sorted(referenced)} outside [1]-[{source_count}]",
                )
                if attempt + 1 < max_attempts:
                    last_conclusion = conclusion_text
                    retry_note = f"Bạn chỉ được dùng ký hiệu trích dẫn từ [1] đến [{source_count}]; bỏ các chỉ số ngoài phạm vi."
                    attempt += 1
                    continue
                record_refusal("marker_outside_sources")
                return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)

            used = referenced or {
                idx for idx in answer.used_sources if 1 <= idx <= source_count
            }
            if not used:
                logger.info("Chat answer rejected: no used sources (scores=%s)", scores)
                record_verdict(attempt + 1, "no_used_sources", "Answer cites no source")
                if attempt + 1 < max_attempts:
                    last_conclusion = conclusion_text
                    retry_note = f"Kết luận bắt buộc phải gắn ít nhất một ký hiệu căn cứ [1]–[{source_count}] và liệt kê trong used_sources."
                    attempt += 1
                    continue
                record_refusal("no_used_sources")
                return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)

            used_indexes = sorted(used)
            used_chunks = [retrieved_chunks[idx - 1] for idx in used_indexes]

            validated = validate_and_backfill_attempt(
                question=question,
                answer=answer,
                conclusion_text=conclusion_text,
                used_indexes=used_indexes,
                used_chunks=used_chunks,
                retrieved_chunks=retrieved_chunks,
                period_str=period_str,
                calc_hint=calc_hint,
                note_figures=note_figures,
                attempt_num=attempt + 1,
                log=logger,
                drops_critical_condition_fn=drops_critical_condition,
            )
            used_indexes = validated.used_indexes
            used_chunks = validated.used_chunks
            last_used_chunks = used_chunks
            conclusion_text = validated.conclusion_text
            note_figures = validated.note_figures
            issues = validated.issues

            if issues:
                logger.info("Retry attempt %d with %d issues", attempt + 1, len(issues))
                last_conclusion = conclusion_text
                retry_note = "\n".join(f"- {msg}" for msg in issues)
                attempt += 1
                continue

            if completion := missing_correct_rate(
                question, conclusion_text, used_chunks
            ):
                # A bare "Sai" is completed with the rate sentence quoted from the cited chunk.
                index, sentence = completion
                logger.info(
                    "Chat answer denied the premise without the correct rate; appending it"
                )
                addition = f" {sentence} [{used_indexes[index]}]"
                if answer.plain_text is not None:
                    answer.plain_text += addition
                else:
                    answer.conclusion += addition

            mapping = {old: new for new, old in enumerate(used_indexes, start=1)}
            answer.conclusion = _renumber_markers(answer.conclusion, mapping)
            if answer.plain_text is not None:
                answer.plain_text = _renumber_markers(answer.plain_text, mapping)
            logger.info("Chat answer accepted: used=%s scores=%s", used_indexes, scores)

            return _outcome(
                AnswerStatus.ANSWERED,
                _format_three_part_answer(answer, question, used_chunks, period_str),
                build_citations(used_chunks, include_text=True),
            )

        if quoted := _quote_top_source(
            question,
            retrieved_chunks,
            period_str,
            "checks_failing",
            preferred_chunks=last_used_chunks,
        ):
            record_verdict(attempt, "quote_top_source", "checks_failing", passed=True)
            return quoted
        logger.info(
            "Chat answer rejected: checks still failing after %d attempts", attempt
        )
        record_refusal("checks_failing_after_retries")
        return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)


__all__ = [
    "QUOTE_FALLBACK_MIN_RERANK_SCORE",
    "GroundedGenerator",
    "_parse_model_answer",
    "_quote_top_source",
    "_renumber_markers",
    "build_citations",
    "format_context_chunks",
    "iso_date_only",
]
