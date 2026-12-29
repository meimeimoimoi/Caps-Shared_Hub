import logging
import time

from app.config import settings
from app.core.cit_math import NUMBER_TOKEN_RE, normalize_number_token
from app.core.concurrency import get_request_deadline, remaining_timeout
from app.core.debug_trace import (
    record_attempt,
    record_refusal,
    record_tool_calling,
    record_verdict,
)
from app.core.legal_refs import extract_document_numbers
from app.core.models import invoke_chat_ollama, llm_model
from app.modules.rag.calculation import formula_calculator
from app.modules.rag.query.chat_privacy import sanitize_attachment_text
from app.modules.rag.query.tax_intent import intent_for, normalize_terms, tax_treatment
from app.modules.rag.retrieval.reranker import rerank_score
from app.modules.rag.retrieval.rate_selector import _is_rate_definition_chunk
from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint
from app.modules.rag.calculation.cit_calculator import (
    EXPLICIT_CIT_RATE_RE,
    GENERAL_RATE_MARKERS,
    _extract_labeled_vnd,
    compute_chat_cit_hint,
    revenue_tier_label,
)
from app.modules.rag.query.clarification import (
    _SECTOR_KEYWORDS,
    detect_missing_case_clarification,
)
from app.modules.rag.generation.fallback import (
    QUOTE_FALLBACK_MIN_RERANK_SCORE,
    _quote_top_source,
)
from app.modules.rag.generation.formatting import (
    _format_three_part_answer,
    _outcome,
    _parse_model_answer,
    _renumber_markers,
    build_citations,
    format_context_chunks,
    iso_date_only,
)
from app.modules.rag.calculation.formula_calculator import (
    MissingFacts,
    evaluate_formula,
)
from app.modules.rag.tools.dispatcher import dispatch_tax_tools
from app.modules.rag.guardrails import (
    allowed_document_numbers_from_chunks,
    citation_indexes,
    drops_critical_condition,
    missing_correct_rate,
    premise_figure_hint,
    shares_question_topic,
    strip_unknown_article_refs,
)
from app.modules.rag.generation.prompts import (
    _has_multi_year_period_str,
    build_grounded_answer_prompt,
)
from app.modules.rag.generation.part_answers import answer_parts
from app.modules.rag.retrieval.part_evidence import EvidencePart
from app.modules.rag.generation.validation import (
    missing_answer_parts,
    missing_payroll_exception,
    missing_treatment_topics,
    only_listed_term,
    validate_and_backfill_attempt,
)
from app.schemas.answers import (
    INSUFFICIENT_KNOWLEDGE_ANSWER,
    UNSUPPORTED_QUESTION_ANSWER,
)
from app.schemas.chat_dto import BusinessContext
from app.schemas.statuses import AnswerStatus

logger = logging.getLogger(__name__)

_RELEVANT_SOURCE_SCORE = 0.6

# Snapshot original calculator and model references at import time so tests mocking any legacy target still route there.
_ORIG_LLM_MODEL = llm_model
_ORIG_LLM_INVOKE = llm_model.invoke
_ORIG_DISPATCH_TAX_TOOLS = dispatch_tax_tools
_ORIG_EVALUATE_FORMULA = evaluate_formula
_ORIG_COMPUTE_CHAT_CIT_HINT = compute_chat_cit_hint
_ORIG_COMPUTE_CAP_EXCESS_HINT = compute_cap_excess_hint


def _should_bypass_missing_facts(
    missing_facts: MissingFacts,
    *,
    is_multi_year: bool,
    period_str: str,
) -> bool:
    """Apply PR #267 rule: bypass missing late-payment clarification on multi-year periods."""
    is_late_payment_missing = (
        "tiền chậm nộp" in (missing_facts.message or "").lower()
        or any("chậm nộp" in f.lower() for f in missing_facts.facts)
    )
    if is_multi_year and is_late_payment_missing:
        logger.info(
            "Bypassing missing late-payment clarification for multi-year period (%s): %s",
            period_str,
            ", ".join(missing_facts.facts),
        )
        return True
    logger.info(
        "Chat question lacks facts for its formula: %s",
        ", ".join(missing_facts.facts),
    )
    return False


def _has_distinct_validity_periods(retrieved_chunks: list) -> bool:
    """Return True when retrieved chunks contain at least two distinct non-empty validity spans."""
    spans: set[tuple[str, str]] = set()
    for chunk in retrieved_chunks or []:
        payload = getattr(chunk, "payload", None) or {}
        eff_from = str(payload.get("effective_from") or "").strip()[:10]
        eff_to = str(payload.get("effective_to") or "").strip()[:10]
        if eff_from or eff_to:
            spans.add((eff_from, eff_to))
            if len(spans) >= 2:
                return True
    return False


def _build_business_context_details(
    question: str,
    period_str: str,
    business_context: BusinessContext | None,
    used_default_period: bool,
) -> tuple[str | None, list[str], set[str], str | None]:
    """Derive prompt block, surfaced assumptions, allowed figure tokens, and effective tier."""
    q_norm = " ".join((question or "").lower().split())
    has_explicit_revenue = (
        _extract_labeled_vnd(q_norm, r"\b(?:tổng\s+)?doanh\s+thu(?:\s+năm\s+\d{4})?")
        is not None
    )
    asks_general_rate = any(marker in q_norm for marker in GENERAL_RATE_MARKERS)
    effective_revenue_tier = (
        business_context.revenue_tier
        if (
            business_context
            and business_context.revenue_tier
            and not has_explicit_revenue
            and not asks_general_rate
        )
        else None
    )

    applied_assumptions: list[str] = []
    context_lines: list[str] = []
    profile_texts: list[str] = []

    if used_default_period:
        applied_assumptions.append(f"kỳ tính thuế mặc định {period_str}")
        context_lines.append(f"- Kỳ tính thuế mặc định: {period_str}")

    if business_context and business_context.revenue_tier:
        if tier_label := revenue_tier_label(business_context.revenue_tier):
            context_lines.append(f"- Quy mô doanh thu năm: {tier_label}")
            profile_texts.append(tier_label)
            if effective_revenue_tier:
                applied_assumptions.append(f"quy mô doanh thu {tier_label}")

    if business_context and business_context.business_sector:
        sector = business_context.business_sector.strip()
        if sector:
            context_lines.append(f"- Ngành nghề / lĩnh vực kinh doanh: {sector}")
            profile_texts.append(sector)
            question_names_sector = sector.lower() in q_norm or any(
                sec in q_norm for sec in _SECTOR_KEYWORDS
            )
            if not question_names_sector:
                applied_assumptions.append(f"ngành nghề {sector}")

    note_figures = {
        normalize_number_token(tok)
        for text in profile_texts
        for tok in NUMBER_TOKEN_RE.findall(text)
    }
    business_context_block = (
        "Ngữ cảnh doanh nghiệp mặc định (từ hồ sơ người dùng — CHỈ áp dụng cho câu hỏi về trường hợp cụ thể của doanh nghiệp khi câu hỏi chưa nêu khác; KHÔNG dùng để thay thế hoặc ghi đè câu hỏi về quy định chung/thuế suất phổ thông):\n"
        + "\n".join(context_lines)
        if context_lines
        else None
    )
    return (
        business_context_block,
        applied_assumptions,
        note_figures,
        effective_revenue_tier,
    )


class GroundedGenerator:
    @staticmethod
    def generate_answer(
        question: str,
        retrieved_chunks: list,
        period_str: str,
        *,
        deadline: float | None = None,
        last_conclusion: str | None = None,
        business_context: BusinessContext | None = None,
        used_default_period: bool = False,
        attachment_context_block: str | None = None,
        attachment_text: str | None = None,
        parts: list[EvidencePart] | None = None,
    ) -> dict:
        treatment = tax_treatment(question)
        if not parts and treatment and (missing := missing_treatment_topics(treatment, retrieved_chunks)):
            record_refusal("missing_direct_tax_provision")
            return _outcome(
                AnswerStatus.REJECTED,
                f"Chưa đủ căn cứ đã duyệt để kết luận về thuế {treatment.tax} trong "
                f"{' và '.join(missing)} khi tính thuế TNDN cho kỳ này.",
            )
        if not retrieved_chunks and not parts:
            record_refusal("no_retrieved_chunks")
            return _outcome(AnswerStatus.REJECTED, INSUFFICIENT_KNOWLEDGE_ANSWER)
        if not parts and only_listed_term(question, retrieved_chunks):
            record_refusal("term_listed_without_definition")
            return _outcome(
                AnswerStatus.REJECTED,
                "Các căn cứ tìm được chỉ liệt kê thuật ngữ này, chưa đủ để giải thích chính xác nghĩa của nó.",
            )

        if clarification_msg := detect_missing_case_clarification(
            question, retrieved_chunks, business_context=business_context
        ):
            record_refusal("need_clarification_missing_case")
            return _outcome(AnswerStatus.NEED_CLARIFICATION, clarification_msg)

        (
            business_context_block,
            applied_assumptions,
            profile_note_figures,
            effective_revenue_tier,
        ) = _build_business_context_details(
            question, period_str, business_context, used_default_period
        )
        assumptions_arg = applied_assumptions or None

        is_multi_year = _has_multi_year_period_str(period_str)
        is_multi_period = is_multi_year or _has_distinct_validity_periods(
            retrieved_chunks
        )

        legacy_mock_active = (
            evaluate_formula is not _ORIG_EVALUATE_FORMULA
            or compute_chat_cit_hint is not _ORIG_COMPUTE_CHAT_CIT_HINT
            or compute_cap_excess_hint is not _ORIG_COMPUTE_CAP_EXCESS_HINT
            or formula_calculator.extract_formula_facts
            is not formula_calculator._ORIG_EXTRACT_FORMULA_FACTS
        )

        effective_deadline = deadline if deadline is not None else get_request_deadline()

        intent = intent_for(question)
        legal_only = bool(intent and intent.tasks and not intent.requests_calculation)
        mixed = bool(intent and intent.requests_calculation and any(task != "calculation" for task in intent.tasks))
        missing_calculation = None
        # Verify explicit inputs even when the model would skip the calculator tool.
        explicit_hint = (
            compute_chat_cit_hint(question, retrieved_chunks)
            if not legal_only and not legacy_mock_active and EXPLICIT_CIT_RATE_RE.search(question)
            and not is_multi_year and "giảm" not in question.lower()
            else None
        )
        if legal_only:
            calc_hint = None
        elif explicit_hint and not explicit_hint.formula_only:
            calc_hint = explicit_hint
        elif settings.CALC_TOOL_CALLING_ENABLED and not legacy_mock_active:
            if effective_deadline is not None and time.monotonic() >= effective_deadline:
                raise TimeoutError("Chat generation deadline exceeded.")
            tool_timeout = remaining_timeout(
                settings.CALC_TOOL_CALLING_TIMEOUT_SECONDS, effective_deadline
            )
            if dispatch_tax_tools is _ORIG_DISPATCH_TAX_TOOLS and effective_deadline is not None:
                dispatch_result = dispatch_tax_tools(
                    question,
                    retrieved_chunks,
                    period_str=period_str,
                    revenue_tier=effective_revenue_tier,
                    is_multi_year=is_multi_year,
                    timeout_seconds=tool_timeout,
                    deadline=effective_deadline,
                )
            else:
                dispatch_result = dispatch_tax_tools(
                    question,
                    retrieved_chunks,
                    period_str=period_str,
                    revenue_tier=effective_revenue_tier,
                    is_multi_year=is_multi_year,
                    timeout_seconds=tool_timeout,
                )
            record_tool_calling(
                dispatch_result.available_tools,
                dispatch_result.called_tools,
                dispatch_result.tool_latency_ms,
            )
            if mixed and dispatch_result.missing_facts is not None:
                missing_calculation = dispatch_result.missing_facts.message
            elif dispatch_result.missing_facts is not None:
                if not _should_bypass_missing_facts(
                    dispatch_result.missing_facts,
                    is_multi_year=is_multi_year,
                    period_str=period_str,
                ):
                    record_refusal("need_clarification_missing_formula_facts")
                    return _outcome(
                        AnswerStatus.NEED_CLARIFICATION,
                        dispatch_result.missing_facts.message,
                    )
            calc_hint = dispatch_result.hint
        else:
            # Run pure-Python deterministic calculators first (0 LLM calls).
            tax_hint = compute_chat_cit_hint(
                question, retrieved_chunks, revenue_tier=effective_revenue_tier
            )
            has_computed_tax = bool(tax_hint and not tax_hint.formula_only)
            cap_hint = (
                None
                if has_computed_tax
                else compute_cap_excess_hint(question, retrieved_chunks)
            )

            # Only run evaluate_formula (may call qwen3:8b) when the two calculators above yielded no result.
            formula_hint = None
            if not has_computed_tax and cap_hint is None:
                if effective_deadline is not None and time.monotonic() >= effective_deadline:
                    raise TimeoutError("Chat generation deadline exceeded.")
                if evaluate_formula is _ORIG_EVALUATE_FORMULA and effective_deadline is not None:
                    formula_result = evaluate_formula(
                        question, retrieved_chunks, deadline=effective_deadline
                    )
                else:
                    formula_result = evaluate_formula(question, retrieved_chunks)
                if mixed and isinstance(formula_result, MissingFacts):
                    missing_calculation = formula_result.message
                elif isinstance(formula_result, MissingFacts):
                    if not _should_bypass_missing_facts(
                        formula_result,
                        is_multi_year=is_multi_year,
                        period_str=period_str,
                    ):
                        record_refusal("need_clarification_missing_formula_facts")
                        return _outcome(
                            AnswerStatus.NEED_CLARIFICATION, formula_result.message
                        )
                else:
                    formula_hint = formula_result

            calc_hint = (
                tax_hint if has_computed_tax else cap_hint or formula_hint or tax_hint
            )

        if missing_calculation:
            calc_hint = None
        context = format_context_chunks(retrieved_chunks)
        source_count = len(retrieved_chunks)
        scores = [
            round(float(getattr(hit, "score", 0) or 0), 3) for hit in retrieved_chunks
        ]
        retry_note: str | None = None
        # Figures a content check put in its retry note (a summed total, the correct rate) are not ungrounded.
        note_figures: set[str] = set(profile_note_figures)
        last_used_chunks: list = []
        effective_attachment_block = attachment_context_block
        if not effective_attachment_block and attachment_text and attachment_text.strip():
            safe_attachment = sanitize_attachment_text(attachment_text.strip())
            effective_attachment_block = (
                "<<<TAI_LIEU_DINH_KEM>>>\n"
                f"{safe_attachment}\n"
                "<<<HET_TAI_LIEU_DINH_KEM>>>"
            )

        if parts:
            return answer_parts(
                question, parts, retrieved_chunks, period_str, deadline=effective_deadline,
                calc_hint=calc_hint, missing_calculation=missing_calculation,
                business_context=business_context_block, assumptions=assumptions_arg,
                note_figures=note_figures, attachment_block=effective_attachment_block,
                attachment_text=attachment_text,
            )

        attempt = 0
        max_attempts = 2
        while attempt < max_attempts:
            if effective_deadline is not None and time.monotonic() >= effective_deadline:
                raise TimeoutError("Chat generation deadline exceeded.")

            prompt = build_grounded_answer_prompt(
                question=normalize_terms(question) if treatment else question,
                context=context,
                period_str=period_str,
                retry_note=retry_note,
                calc_hint_block=(
                    "Chưa đủ dữ kiện để tính số tiền. Trả lời các ý pháp lý có căn cứ, "
                    "sau đó nêu thông tin cần bổ sung: " + missing_calculation
                    if missing_calculation else calc_hint.prompt_block if calc_hint else None
                ),
                previous_conclusion=last_conclusion,
                business_context_block=business_context_block,
                attachment_context_block=effective_attachment_block,
                is_multi_period=is_multi_period,
            )
            llm_started = time.perf_counter()
            res = invoke_chat_ollama(
                llm_model,
                prompt,
                deadline=effective_deadline,
                orig_client=_ORIG_LLM_MODEL,
                orig_invoke=_ORIG_LLM_INVOKE,
            )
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
                # Dense similarity alone is not a reason to overrule an abstention.
                has_rerank = any(rerank_score(hit) is not None for hit in retrieved_chunks)
                top = max(
                    ((rerank_score(hit) or 0.0) if has_rerank else score
                     for score, hit in zip(scores, retrieved_chunks) if shares_question_topic(question, hit)),
                    default=0.0,
                )
                general_rate = (
                    "thuế suất" in question.lower()
                    and any(marker in question.lower() for marker in GENERAL_RATE_MARKERS)
                    and any(_is_rate_definition_chunk(hit)[0] for hit in retrieved_chunks)
                )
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
                    and (general_rate or top >= _RELEVANT_SOURCE_SCORE)
                    and not missing_named_doc
                ):
                    logger.info(
                        "Chat answer not answerable with relevant sources (top=%.3f); asking again",
                        top,
                    )
                    retry_note = (
                        "Đối chiếu đúng đối tượng và từng ý trong câu hỏi với căn cứ. "
                        "Nếu không có quy định trực tiếp hoặc chỉ có định nghĩa chung, giữ answerable = false."
                    )
                    if hint := premise_figure_hint(question, retrieved_chunks):
                        retry_note += " " + hint
                    attempt += 1
                    continue
                if not (intent and intent.tasks) and answer is not None and (
                    quoted := _quote_top_source(
                        question,
                        retrieved_chunks,
                        period_str,
                        "not_answerable",
                        applied_assumptions=assumptions_arg,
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

            if calc_hint and calc_hint.calculation_steps:
                prefix = calc_hint.calculation_steps + "\n"
                if "thu nhập tính thuế" in conclusion_text.lower() and "×" in conclusion_text:
                    prefix = prefix.splitlines()[0] + "\n"
                if answer.plain_text is not None:
                    answer.plain_text = prefix + answer.plain_text
                else:
                    answer.conclusion = prefix + answer.conclusion
                conclusion_text = answer.body_text()

            if treatment and (completion := missing_payroll_exception(treatment, conclusion_text, used_chunks)):
                index, exception = completion
                addition = f" Ngoại lệ áp dụng khi {exception} [{used_indexes[index]}]."
                if answer.plain_text is not None:
                    answer.plain_text += addition
                else:
                    answer.conclusion += addition
                conclusion_text = answer.body_text()
                record_verdict(attempt + 1, "cited_exception", "Restored the cited exception", passed=True)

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
                attachment_text=attachment_text,
            )
            used_indexes = validated.used_indexes
            used_chunks = validated.used_chunks
            last_used_chunks = used_chunks
            conclusion_text = validated.conclusion_text
            note_figures = validated.note_figures
            issues = validated.issues

            if issues:
                if missing := missing_answer_parts(question, conclusion_text):
                    evidence = "\n".join(hit.payload.get("text_content", "") for hit in retrieved_chunks)
                    if attempt + 1 >= max_attempts or missing_answer_parts(question, evidence):
                        record_refusal("missing_answer_parts")
                        return _outcome(
                            AnswerStatus.REJECTED,
                            f"Chưa đủ căn cứ để trả lời đầy đủ phần về {' và '.join(missing)} trong câu hỏi.",
                        )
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
                _format_three_part_answer(
                    answer,
                    question,
                    used_chunks,
                    period_str,
                    applied_assumptions=assumptions_arg,
                ),
                build_citations(used_chunks, include_text=True),
            )

        if intent and intent.tasks:
            record_refusal("unverified_conclusion")
            return _outcome(AnswerStatus.REJECTED, UNSUPPORTED_QUESTION_ANSWER)
        if quoted := _quote_top_source(
            question,
            retrieved_chunks,
            period_str,
            "checks_failing",
            preferred_chunks=last_used_chunks,
            applied_assumptions=assumptions_arg,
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
