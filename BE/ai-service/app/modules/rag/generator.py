from dataclasses import dataclass, field
import json
import logging
import re
import time

from app.core.ai_response import strip_think_blocks
from app.core.cit_math import normalize_number_token
from app.core.debug_trace import record_attempt, record_refusal, record_verdict
from app.core.legal_refs import extract_document_numbers
from app.core.models import llm_model
from app.modules.rag.cit_calculator import (
    compute_cap_excess_hint,
    compute_chat_cit_hint,
    detect_missing_case_clarification,
)
from app.modules.rag.formula_calculator import (
    compute_formula_hint,
    detect_missing_formula_facts,
)
from app.modules.rag.guardrails import (
    CITATION_MARKER_RE,
    affirms_unsupported_premise,
    deny_contradicted_premise,
    allowed_document_numbers_from_chunks,
    asks_for_evasion,
    backfill_sources_for_documents,
    backfill_sources_for_figures,
    citation_indexes,
    contradicts_non_deductible_rule,
    drops_critical_condition,
    figures_in_text,
    find_ungrounded_numbers,
    has_reversed_cap_polarity,
    mismatched_bracket_rate,
    missing_correct_rate,
    mismatched_reduction_eligibility,
    missing_verified_tax_note,
    premise_figure_hint,
    reversed_conclusion_polarity,
    shares_question_topic,
    strip_unknown_article_refs,
)
from app.modules.rag.prompts import build_grounded_answer_prompt
from app.modules.rag.reranker import rerank_score
from app.schemas.answers import (
    INSUFFICIENT_KNOWLEDGE_ANSWER,
    UNSUPPORTED_QUESTION_ANSWER,
)
from app.schemas.statuses import AnswerStatus

logger = logging.getLogger(__name__)

_RELEVANT_SOURCE_SCORE = 0.6
# The top chunk is quoted instead of refusing when the cross-encoder scored it at least this high.
QUOTE_FALLBACK_MIN_RERANK_SCORE = 0.6
_QUOTE_FALLBACK_MAX_CHARS = 1500
_QUOTE_FALLBACK_LEAD = (
    "Đoạn căn cứ liên quan trực tiếp nhất đến câu hỏi quy định nguyên văn như sau [1]:"
)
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
    answer: _ModelAnswer, question: str, used_chunks: list, period_str: str
) -> str:
    clean_q = " ".join(_CLEAN_QUESTION_CLARIFICATION_RE.sub("", question or "").split())
    facts = f"Câu hỏi tra cứu (kỳ tính thuế {period_str}): {clean_q}"
    legal_basis = _build_canonical_legal_basis(used_chunks)
    if answer.plain_text is not None:
        if _has_all_three_headings(answer.plain_text):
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


def _chunk_body(hit) -> str:
    """Chunk text without the "Document — Điều — Khoản" breadcrumb line."""
    text = str((hit.payload or {}).get("text_content") or "").strip()
    lines = text.split("\n", 1)
    body = lines[1].strip() if len(lines) == 2 and " — " in lines[0] else text
    if len(body) > _QUOTE_FALLBACK_MAX_CHARS:
        body = body[:_QUOTE_FALLBACK_MAX_CHARS].rsplit(" ", 1)[0] + " ..."
    return body


def _quote_top_source(
    question: str,
    retrieved_chunks: list,
    period_str: str,
    reason: str,
    preferred_chunks: list | None = None,
) -> dict | None:
    """Quote the top chunk verbatim instead of refusing, when it is strongly relevant to the question.

    The model sometimes declares a question not answerable, or keeps failing checks, while the best chunk
    states the rule directly. Evasion requests and questions naming a document that was not retrieved
    are still refused.
    """
    preferred_candidates = [
        (chunk, rerank_score(chunk))
        for chunk in (preferred_chunks or [])
        if (rerank_score(chunk) or -1.0) >= QUOTE_FALLBACK_MIN_RERANK_SCORE
    ]
    if preferred_candidates:
        top, score = max(preferred_candidates, key=lambda pair: pair[1])
    else:
        top = retrieved_chunks[0]
        score = rerank_score(top)
    if score is None or score < QUOTE_FALLBACK_MIN_RERANK_SCORE:
        return None
    if asks_for_evasion(question) or not shares_question_topic(question, top):
        return None
    if extract_document_numbers(question) - allowed_document_numbers_from_chunks(
        retrieved_chunks
    ):
        return None
    body = _chunk_body(top)
    if not body:
        return None
    logger.info(
        "Chat answer quoted the top source instead of refusing (reason=%s, rerank=%.3f)",
        reason,
        score,
    )
    answer = _ModelAnswer(conclusion=f'{_QUOTE_FALLBACK_LEAD}\n"{body}"')
    return _outcome(
        AnswerStatus.ANSWERED,
        _format_three_part_answer(answer, question, [top], period_str),
        build_citations([top], include_text=True),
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
    ) -> dict:
        if not retrieved_chunks:
            record_refusal("no_retrieved_chunks")
            return _outcome(AnswerStatus.REJECTED, INSUFFICIENT_KNOWLEDGE_ANSWER)

        if clarification_msg := detect_missing_case_clarification(
            question, retrieved_chunks
        ):
            record_refusal("need_clarification_missing_case")
            return _outcome(AnswerStatus.NEED_CLARIFICATION, clarification_msg)
        if missing_facts := detect_missing_formula_facts(question, retrieved_chunks):
            logger.info(
                "Chat question lacks facts for its formula: %s",
                ", ".join(missing_facts.facts),
            )
            record_refusal("need_clarification_missing_formula_facts")
            return _outcome(AnswerStatus.NEED_CLARIFICATION, missing_facts.message)

        context = format_context_chunks(retrieved_chunks)
        source_count = len(retrieved_chunks)
        scores = [
            round(float(getattr(hit, "score", 0) or 0), 3) for hit in retrieved_chunks
        ]
        # A computed tax figure wins; a formula-only tax hint yields to a cap or formula the code can compute.
        tax_hint = compute_chat_cit_hint(question, retrieved_chunks)
        calc_hint = (
            tax_hint
            if tax_hint and not tax_hint.formula_only
            else compute_cap_excess_hint(question, retrieved_chunks)
            or compute_formula_hint(question, retrieved_chunks)
            or tax_hint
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
            last_used_chunks = used_chunks

            issues: list[str] = []
            note_figures = set(note_figures)

            fabricated = sorted(
                extract_document_numbers(conclusion_text)
                - allowed_document_numbers_from_chunks(used_chunks)
            )
            if fabricated:
                # Allow naming a document from the question when the answer explicitly refutes/disclaims it.
                q_docs = extract_document_numbers(question)
                negated_docs = {
                    doc
                    for doc in fabricated
                    if doc in q_docs
                    and re.search(
                        rf"(?:không\s+(?:phải|thuộc|quy\s+định|nằm)\s+(?:theo|tại|ở|trong)[^.\n]{{0,40}}{re.escape(doc)}|thay\s+vì[^.\n]{{0,40}}{re.escape(doc)})",
                        conclusion_text,
                        re.IGNORECASE,
                    )
                }
                fabricated = [doc for doc in fabricated if doc not in negated_docs]
            if fabricated and (
                with_documents := backfill_sources_for_documents(
                    fabricated, conclusion_text, used_chunks, retrieved_chunks
                )
            ):
                # The named document was retrieved but not cited (the answer named a law while citing a decree).
                logger.info(
                    "Chat answer cited other retrieved sources for documents %s",
                    fabricated,
                )
                used_indexes = sorted(
                    set(used_indexes)
                    | {
                        next(
                            i
                            for i, hit in enumerate(retrieved_chunks, start=1)
                            if hit is extra
                        )
                        for extra in with_documents[len(used_chunks) :]
                    }
                )
                used_chunks = [retrieved_chunks[idx - 1] for idx in used_indexes]
                last_used_chunks = used_chunks
                fabricated = []
            if fabricated:
                logger.info(
                    "Chat answer mentions unknown documents %s (attempt %d)",
                    fabricated,
                    attempt + 1,
                )
                issues.append(
                    "Không nêu số hiệu văn bản ngoài đoạn căn cứ đã chọn: "
                    + ", ".join(fabricated)
                )
                record_verdict(attempt + 1, "unknown_document_numbers", issues[-1])

            ungrounded_figures = find_ungrounded_numbers(
                question,
                conclusion_text,
                used_chunks,
                period_str=period_str,
                calc_hint=calc_hint,
                extra_allowed=note_figures,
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
                )
            ):
                logger.info(
                    "Chat answer cited other retrieved sources for figures %s",
                    ungrounded_figures,
                )
                used_indexes = sorted(
                    set(used_indexes)
                    | {
                        next(
                            i
                            for i, hit in enumerate(retrieved_chunks, start=1)
                            if hit is extra
                        )
                        for extra in backfilled[len(used_chunks) :]
                    }
                )
                used_chunks = [retrieved_chunks[idx - 1] for idx in used_indexes]
                last_used_chunks = used_chunks
                ungrounded_figures = []
            if ungrounded_figures:
                logger.info(
                    "Chat answer mentions ungrounded figures %s (attempt %d)",
                    ungrounded_figures,
                    attempt + 1,
                )
                issues.append(
                    "Bỏ các con số/tỷ lệ/thời hạn không có trong căn cứ: "
                    + ", ".join(ungrounded_figures)
                )
                record_verdict(attempt + 1, "ungrounded_figures", issues[-1])

            # An answer that already states the law's figure gets its "Sai" here instead of another model call.
            if denied_text := deny_contradicted_premise(
                question, conclusion_text, used_chunks, calc_hint=calc_hint
            ):
                logger.info(
                    "Chat answer stated the law's figure without denying the premise; adding the verdict"
                )
                record_verdict(
                    attempt + 1,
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
                # When the answer didn't deny the wrong premise yet, drop conflicting ungrounded-figure noise for the same token.
                premise_nums = figures_in_text(premise_msg)
                issues = [
                    msg
                    for msg in issues
                    if not msg.startswith("Bỏ các con số/tỷ lệ/thời hạn")
                ]
                remaining_ungrounded = [
                    f
                    for f in ungrounded_figures
                    if normalize_number_token(f) not in premise_nums
                    and f not in premise_nums
                ]
                if remaining_ungrounded:
                    issues.append(
                        "Bỏ các con số/tỷ lệ/thời hạn không có trong căn cứ: "
                        + ", ".join(remaining_ungrounded)
                    )
            for check_name, check_msg in (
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
                    "drops_critical_condition",
                    drops_critical_condition(question, conclusion_text, used_chunks),
                ),
                (
                    "reversed_conclusion_polarity",
                    reversed_conclusion_polarity(conclusion_text, used_chunks),
                ),
            ):
                if check_msg:
                    # Name the check so a rejected question can be traced in the log.
                    logger.info(
                        "Chat answer failed check %s (attempt %d)",
                        check_name,
                        attempt + 1,
                    )
                    record_verdict(attempt + 1, check_name, check_msg)
                    issues.append(check_msg)
                    note_figures |= figures_in_text(check_msg)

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
