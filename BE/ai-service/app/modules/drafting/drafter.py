import hashlib
import json
import logging
import time
from typing import Any

from app.core.concurrency import get_request_deadline
from app.core.debug_trace import record_attempt, record_verdict
from app.core.models import draft_llm_model as llm_model, invoke_chat_ollama
from app.modules.drafting.calculation_note import build_calculation_note
from app.modules.drafting.draft_json import parse_draft_reply
from app.modules.drafting.draft_postprocess import (
    _NARRATIVE_KEYS,
    _SENTENCE_SPLIT_RE,
    _apply_fill_modes,
    _citation_line,
    _enrich_draft_content,
    _rate_clause,
    _reconcile_tax_amount_fields,
    _refill_emptied_narrative,
    drop_fields_outside_template,
    remove_sentences_with_numbers,
)
from app.modules.drafting.draft_query import (
    MAX_DRAFT_RETRIEVAL_QUERY_CHARS,
    _INJECTION_QUERY_MARKERS,
    _join_within_budget,
    _synthesize_snapshot_narrative,
    build_draft_retrieval_query,
    draft_rate_revenue,
    normalize_document_number,
    prioritize_draft_hits,
)
from app.modules.drafting.prompts import NO_APPROVED_LEGAL_BASIS_NOTE, build_draft_prompt
from app.modules.drafting.tax_calculator import (
    EXPENSE_AMOUNT_KEYS,
    REVENUE_KEYS,
    derive_cit_calculation,
    lookup_numeric_by_keys,
    with_role_keys,
)
from app.modules.drafting.validators import (
    deductibility_reversed,
    deductibility_reversed_issue,
    evaluate_draft_issues,
    find_contradicted_tax_rate,
    find_injected_values_in_draft,
    find_input_contradictions,
    find_missing_tax_rate,
    find_unauthorized_draft_numbers,
    find_ungrounded_article_refs,
    find_ungrounded_draft_rates,
    instruction_in_snapshot_issue,
    off_topic_expense,
    off_topic_expense_issue,
    remove_ungrounded_article_refs,
    strip_instruction_values,
    ungrounded_article_refs_issue,
)
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

logger = logging.getLogger(__name__)

# Snapshot original model references so tests patching drafter.llm_model remain compatible.
_ORIG_LLM_MODEL = llm_model
_ORIG_LLM_INVOKE = llm_model.invoke

_INVALID_JSON_NOTE = (
    "bản nháp trước không phải JSON hợp lệ. Chỉ trả về đúng một đối tượng JSON hợp lệ theo Cấu trúc mẫu biểu (Template), "
    "không kèm chữ nào ngoài JSON."
)
_TRUNCATED_JSON_NOTE = (
    "bản nháp trước quá dài nên bị cắt giữa chừng. Trả về JSON ngắn gọn: chỉ các trường có trong Cấu trúc mẫu biểu (Template) "
    "và Input Snapshot, không chép lại các dòng chỉ tiêu của mẫu tờ khai, nội dung giải trình tối đa 5 câu."
)
_AI_DRAFT_UNAVAILABLE = DraftIssueItem(
    code="AI_DRAFT_UNAVAILABLE",
    type="GROUNDING_ISSUE",
    severity=DraftIssueSeverity.BLOCKING,
    description=(
        "AI không tạo được nội dung bản nháp hợp lệ sau khi thử lại; bản nháp chỉ gồm dữ liệu đầu vào. "
        "Vui lòng tạo lại bản nháp hoặc chuyển Chuyên gia soạn."
    ),
)
_AI_DRAFT_TRUNCATED = DraftIssueItem(
    code="AI_DRAFT_TRUNCATED",
    type="TEMPLATE_COMPLETENESS",
    severity=DraftIssueSeverity.WARNING,
    description="Bản nháp của AI bị cắt giữa chừng; chỉ giữ các trường đã viết đầy đủ. Kiểm tra các trường còn trống.",
)


class DocumentDrafter:
    @staticmethod
    def generate_draft(
        snapshot_data: dict,
        template_schema: Any,
        legal_context: str,
        citations: list[dict[str, Any]] | None = None,
        retrieved_hits: list | None = None,
        template_context: Any = None,
    ) -> dict:
        resolved_citations = citations or []
        raw_snapshot = snapshot_data if isinstance(snapshot_data, dict) else {}
        # The model never sees snapshot values that carry injected instructions.
        snapshot_data = strip_instruction_values(raw_snapshot)
        has_legal_basis = bool(legal_context and legal_context.strip()) and len(resolved_citations) > 0
        # Figures are looked up by declared role first; the prompt still gets the snapshot as the user sent it
        figures = with_role_keys(snapshot_data, template_schema)
        derived_tax_info = (
            derive_cit_calculation(figures, legal_context, retrieved_hits)
            if has_legal_basis
            else {}
        )

        law_text = " ".join(
            [legal_context or ""]
            + [str((getattr(hit, "payload", None) or {}).get("text_content") or "") for hit in retrieved_hits or []]
        )
        retry_note: str | None = None
        off_topic: str | None = None
        rate_issue: DraftIssueItem | None = None
        draft_content: dict | None = None
        unauthorized: list[str] = []
        tax_issues: list[DraftIssueItem] = []
        output_issue: DraftIssueItem | None = None
        truncated_reply: dict | None = None
        effective_deadline = get_request_deadline()
        for attempt in range(2):
            if effective_deadline is not None and time.monotonic() >= effective_deadline:
                raise TimeoutError("Drafting deadline exceeded.")
            prompt = build_draft_prompt(
                snapshot_data=snapshot_data,
                template_schema=template_schema,
                legal_context=legal_context,
                derived_tax_info=derived_tax_info or None,
                retry_note=retry_note,
                template_context=template_context,
            )
            llm_started = time.perf_counter()
            res = invoke_chat_ollama(
                llm_model,
                prompt,
                deadline=effective_deadline,
                orig_client=_ORIG_LLM_MODEL,
                orig_invoke=_ORIG_LLM_INVOKE,
            )
            record_attempt(
                attempt + 1, str(res.content or ""), (time.perf_counter() - llm_started) * 1000, retry_note=retry_note
            )
            reply = parse_draft_reply(res.content)
            raw_draft_content = reply.content
            if raw_draft_content is None or reply.truncated:
                record_verdict(
                    attempt + 1,
                    "truncated_json" if reply.truncated else "invalid_json",
                    "Draft was cut off" if reply.truncated else "Draft was not valid JSON",
                )
                if reply.truncated:
                    truncated_reply = raw_draft_content
                if draft_content is not None:
                    # An invalid redraft must not fail the request; the first draft keeps its flags.
                    logger.info("Redraft was not valid JSON; keeping the first draft")
                    break
                if attempt == 0:
                    # A malformed or cut-off first reply gets one more try instead of a 502.
                    logger.info("Draft was not valid JSON (truncated=%s); drafting again", reply.truncated)
                    retry_note = _TRUNCATED_JSON_NOTE if reply.truncated else _INVALID_JSON_NOTE
                    continue
                if truncated_reply is None:
                    # The model repeats itself at temperature 0: flag the draft rather than fail with 502.
                    logger.warning("Draft was not valid JSON after retrying; returning the snapshot only")
                    output_issue = _AI_DRAFT_UNAVAILABLE
                    break
                logger.info("Draft was cut off after retrying; keeping its complete fields")
                raw_draft_content = truncated_reply
                output_issue = _AI_DRAFT_TRUNCATED

            draft_content, tax_issues = _enrich_draft_content(
                draft_content=raw_draft_content,
                snapshot_data=raw_snapshot,
                template_schema=template_schema,
                has_legal_basis=has_legal_basis,
                derived_tax_info=derived_tax_info or None,
                citations=resolved_citations,
            )

            # Fields dropped as outside the template still count: an invented figure keeps the draft flagged.
            dropped = {
                k: v for k, v in raw_draft_content.items() if k not in draft_content and k not in raw_snapshot
            }
            unauthorized = find_unauthorized_draft_numbers(
                draft_content={**dropped, **draft_content},
                snapshot_data=snapshot_data,
                derived_tax_info=derived_tax_info or None,
                citations=resolved_citations,
                legal_context=legal_context,
                retrieved_hits=retrieved_hits,
            )
            # A "%" rate needs a source of its own: the bare number may come from "Điều 10".
            for rate in find_ungrounded_draft_rates(draft_content, snapshot_data, derived_tax_info or None, law_text):
                if rate not in unauthorized:
                    unauthorized.append(rate)
            off_topic = off_topic_expense(draft_content, snapshot_data)
            rate_issue = find_contradicted_tax_rate(draft_content, derived_tax_info or None)
            reversed_claim = deductibility_reversed(draft_content, template_schema)
            ungrounded_refs = find_ungrounded_article_refs(
                draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
            )
            for code, reason in (
                ("unauthorized_numbers", ", ".join(unauthorized) if unauthorized else None),
                ("off_topic_expense", off_topic),
                ("contradicted_tax_rate", rate_issue.description if rate_issue is not None else None),
                ("deductibility_reversed", "asks for a non-deductible expense to be deducted" if reversed_claim else None),
                ("ungrounded_article_refs", "; ".join(ungrounded_refs) if ungrounded_refs else None),
            ):
                record_verdict(attempt + 1, code, reason, passed=not reason)
            if (
                not unauthorized and not off_topic and rate_issue is None and not reversed_claim and not ungrounded_refs
            ) or attempt == 1:
                break
            notes: list[str] = []
            if unauthorized:
                # The model can copy a sample tax code or revenue from an example in the law text.
                logger.info("Draft has numbers outside the snapshot %s; drafting again", unauthorized)
                # Numbers from injected snapshot instructions never reach the prompt.
                raw_text = json.dumps(raw_snapshot, ensure_ascii=False)
                listed = [num for num in unauthorized if num not in raw_text]
                notes.append(
                    "bản nháp trước có số liệu không có trong Input Snapshot"
                    + (": " + ", ".join(listed) if listed else "")
                    + ". Bỏ các số này; tên, mã số thuế và số liệu của doanh nghiệp chỉ lấy từ Input Snapshot."
                )
            if off_topic:
                # A draft can drift to a different topic than the expense in the snapshot.
                logger.info("Draft does not explain the snapshot expense; drafting again")
                notes.append(
                    f"bản nháp trước không giải trình khoản chi trong Input Snapshot: '{off_topic}'. "
                    "Nội dung giải trình và căn cứ pháp lý phải nói đúng về khoản chi này, "
                    "chỉ dùng đoạn luật quy định về khoản chi đó."
                )
            if rate_issue is not None:
                logger.info("Draft states a tax rate that contradicts the derived rate; drafting again")
                notes.append(
                    "bản nháp trước nêu sai thuế suất của doanh nghiệp. Thuế suất áp dụng là "
                    f"{derived_tax_info.get('applicable_tax_rate_percent')}% theo doanh thu trong Input Snapshot; "
                    "chỉ nêu thuế suất này cho doanh nghiệp."
                )
            if reversed_claim:
                logger.info("Draft asks for a non-deductible expense to be deducted; drafting again")
                notes.append(
                    "bản nháp trước đề nghị hoặc kết luận khoản chi được trừ. Khoản chi trong Input Snapshot là "
                    "chi phí KHÔNG được trừ: công văn giải trình vì sao khoản này không được trừ, không xin được trừ."
                )
            if ungrounded_refs:
                logger.info("Draft cites articles no retrieved passage supports %s; drafting again", ungrounded_refs)
                notes.append(
                    "bản nháp trước dẫn điều, khoản không có trong Căn cứ pháp lý được cung cấp: "
                    + "; ".join(ungrounded_refs)
                    + ". Chỉ dẫn đúng điều, khoản, điểm của các đoạn luật được cung cấp."
                )
            retry_note = " ".join(notes)
        if draft_content is None:
            draft_content = {
                **snapshot_data,
                "noi_dung_giai_trinh": _synthesize_snapshot_narrative(snapshot_data, template_schema),
                "can_cu_phap_ly": NO_APPROVED_LEGAL_BASIS_NOTE,
            }
        # Checked before flagged sentences are removed, so a followed injection stays reported.
        injected_issue = find_injected_values_in_draft(
            draft_content, raw_snapshot, [law_text, derived_tax_info, resolved_citations]
        )
        if unauthorized:
            # Redrafting did not remove them: drop the sentences rather than show invented figures.
            # The numbers stay reported, so the draft remains blocked until a reviewer checks it.
            draft_content, removed = remove_sentences_with_numbers(draft_content, raw_snapshot, unauthorized)
            if removed:
                for key in _NARRATIVE_KEYS:
                    if key in draft_content and not str(draft_content[key] or "").strip():
                        draft_content[key] = (
                            _synthesize_snapshot_narrative(snapshot_data, template_schema)
                            if key == "noi_dung_giai_trinh"
                            else NO_APPROVED_LEGAL_BASIS_NOTE
                        )
        ungrounded_refs = find_ungrounded_article_refs(
            draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
        )
        if ungrounded_refs:
            # The citation stays reported, so the draft remains blocked until a reviewer checks it.
            draft_content, _ = remove_ungrounded_article_refs(
                draft_content, raw_snapshot, template_schema, resolved_citations, retrieved_hits
            )
            _refill_emptied_narrative(draft_content, snapshot_data, template_schema, resolved_citations)
        revenue_vnd = lookup_numeric_by_keys(figures, REVENUE_KEYS)
        calculation = build_calculation_note(
            snapshot_data,
            template_schema,
            derived_tax_info or None,
            _rate_clause(resolved_citations, retrieved_hits, derived_tax_info),
            revenue_vnd,
            law_text=law_text,
        )
        if calculation:
            narrative = str(draft_content.get("noi_dung_giai_trinh") or "").strip()
            draft_content["noi_dung_giai_trinh"] = calculation + (f"\n\n{narrative}" if narrative else "")
        check_issues = find_input_contradictions(
            draft_content,
            snapshot_data,
            revenue_vnd=revenue_vnd,
            expense_vnd=lookup_numeric_by_keys(figures, EXPENSE_AMOUNT_KEYS),
            law_text=law_text,
        )
        for extra in (
            find_missing_tax_rate(draft_content, derived_tax_info or None),
            rate_issue,
            instruction_in_snapshot_issue(raw_snapshot),
            injected_issue,
            output_issue,
            off_topic_expense_issue(off_topic) if off_topic else None,
            deductibility_reversed_issue() if deductibility_reversed(draft_content, template_schema) else None,
            ungrounded_article_refs_issue(ungrounded_refs) if ungrounded_refs else None,
        ):
            if extra is not None:
                check_issues.append(extra)
        issues = tax_issues + check_issues + evaluate_draft_issues(
            template_schema=template_schema,
            legal_context=legal_context,
            draft_content=draft_content,
            unauthorized_numbers=unauthorized,
            citations=resolved_citations,
            retrieved_hits=retrieved_hits,
        )
        content_hash = hashlib.sha256(
            json.dumps(draft_content, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        ).hexdigest()

        return {
            "content": draft_content,
            "content_hash": content_hash,
            "has_unauthorized_numbers": len(unauthorized) > 0,
            "unauthorized_numbers": unauthorized,
            "has_grounding_issues": any(i.type == "GROUNDING_ISSUE" for i in issues),
            "issues": issues,
        }


__all__ = [
    "DocumentDrafter",
    "MAX_DRAFT_RETRIEVAL_QUERY_CHARS",
    "build_draft_retrieval_query",
    "draft_rate_revenue",
    "drop_fields_outside_template",
    "llm_model",
    "normalize_document_number",
    "prioritize_draft_hits",
    "remove_sentences_with_numbers",
]
