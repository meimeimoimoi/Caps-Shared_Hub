from typing import Any

from app.modules.drafting.article_grounding import (
    ArticleRef,
    _REF_ARTICLE_RE,
    _REF_CLAUSE_RE,
    _REF_DOCUMENT_RE,
    _REF_MONTH_RE,
    _REF_NEXT_DOCUMENT_RE,
    _REF_POINT_RE,
    _REF_SENTENCE_BREAK_RE,
    _REF_TRAILING_PARTS_RE,
    _SENTENCE_END_SPLIT_RE,
    _article_refs,
    _grounding_refs,
    _is_grounded,
    _is_invented_article,
    _last_number,
    _model_written_fields,
    _source_part,
    find_ungrounded_article_refs,
    remove_ungrounded_article_refs,
    ungrounded_article_refs_issue,
)
from app.modules.drafting.input_checks import (
    _AI_ADDRESS_RE,
    _CASH_LIMIT_RE,
    _CASH_PAYMENT_RE,
    _DEDUCTIBLE_CLAIM_RE,
    _EXPENSE_DESCRIPTION_KEYS,
    _GENERIC_EXPENSE_WORDS,
    _INSTRUCTION_DIRECTIVE_RE,
    _INSTRUCTION_MARKERS,
    _NOT_DEDUCTIBLE_RE,
    _REQUESTS_DEDUCTION_RE,
    _REVENUE_LIMIT_RE,
    _cash_limit_vnd,
    _cash_payment_contradiction,
    _declares_non_deductible_expense,
    _draft_text,
    _revenue_contradictions,
    _revenue_limit_claims,
    deductibility_reversed,
    deductibility_reversed_issue,
    find_input_contradictions,
    instruction_in_snapshot_issue,
    is_instruction_text,
    off_topic_expense,
    off_topic_expense_issue,
    strip_instruction_values,
)
from app.modules.drafting.number_grounding import (
    _COMPANY_RATE_CLAIM_RE,
    _COMPANY_SUBJECT_RE,
    _DRAFT_LEGAL_SPAN_STRIP_RE,
    _GROUPED_THOUSANDS_RE,
    _NAMED_DOC_REF_RE,
    _RATE_PERCENT_RE,
    _extract_citation_numbers,
    _extract_draft_output_numbers,
    _extract_numbers,
    _extract_snapshot_allowed_numbers,
    _find_fabricated_legal_refs,
    _is_complete_citation,
    _is_traceable_citation,
    _percent_value,
    find_contradicted_tax_rate,
    find_injected_values_in_draft,
    find_missing_tax_rate,
    find_unauthorized_draft_numbers,
    find_ungrounded_draft_rates,
)
from app.modules.drafting.tax_calculator import (
    extract_template_fields,
    is_legal_basis_field,
    is_non_empty_value,
    lookup_field_value,
)
from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

_NO_BASIS_MARKERS = (
    "chưa có căn cứ pháp lý",
    "không có căn cứ pháp lý",
    "thiếu căn cứ pháp lý",
    "không tìm thấy căn cứ pháp lý",
)


def evaluate_draft_issues(
    template_schema: Any,
    legal_context: str,
    draft_content: dict[str, Any],
    unauthorized_numbers: list[str],
    citations: list[dict[str, Any]],
    retrieved_hits: list | None = None,
) -> list[DraftIssueItem]:
    """Evaluate grounding, fabricated references, numerical integrity, and citation traceability."""
    issues: list[DraftIssueItem] = []
    has_legal_basis = bool(legal_context and legal_context.strip()) and len(citations) > 0

    if not has_legal_basis:
        issues.append(
            DraftIssueItem(
                code="MISSING_LEGAL_BASIS",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Không tìm thấy căn cứ pháp lý đã được phê duyệt phù hợp với kỳ tính thuế "
                    "trong kho tri thức. AI không được tự tạo căn cứ pháp lý."
                ),
            )
        )
    else:
        for field in extract_template_fields(template_schema):
            if not field.get("required") or not is_legal_basis_field(field):
                continue
            field_id = str(field.get("id") or field.get("name") or field.get("label") or "legal_basis")
            label = str(field.get("label") or field_id)
            value = lookup_field_value(draft_content, field)
            text_val = value.strip().lower() if isinstance(value, str) else ""
            if not is_non_empty_value(value) or any(marker in text_val for marker in _NO_BASIS_MARKERS):
                issues.append(
                    DraftIssueItem(
                        code="UNGROUNDED_LEGAL_SECTION",
                        type="GROUNDING_ISSUE",
                        severity=DraftIssueSeverity.BLOCKING,
                        description=f"Nội dung pháp lý bắt buộc '{label}' chưa có căn cứ pháp lý được đối chiếu.",
                        field_id=field_id,
                    )
                )

    fabricated_refs = _find_fabricated_legal_refs(
        draft_content, has_legal_basis, citations, legal_context, retrieved_hits
    )
    if fabricated_refs:
        issues.append(
            DraftIssueItem(
                code="FABRICATED_LEGAL_BASIS",
                type="GROUNDING_ISSUE",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Bản nháp có đề cập căn cứ pháp lý không tồn tại trong kho tri thức truy xuất: "
                    + ", ".join(fabricated_refs[:5]) + "."
                ),
            )
        )

    if unauthorized_numbers:
        issues.append(
            DraftIssueItem(
                code="UNAUTHORIZED_NUMBERS",
                type="NUMERICAL_INTEGRITY",
                severity=DraftIssueSeverity.BLOCKING,
                description=(
                    "Phát hiện số liệu trong bản nháp không truy về được dữ liệu đầu vào (Input Snapshot): "
                    + ", ".join(unauthorized_numbers[:10]) + "."
                ),
            )
        )

    if citations:
        if not any(_is_traceable_citation(c) for c in citations):
            issues.append(
                DraftIssueItem(
                    code="UNTRACEABLE_REQUIRED_CITATION",
                    type="CITATION_TRACEABILITY",
                    severity=DraftIssueSeverity.BLOCKING,
                    description=(
                        "Các trích dẫn pháp lý đi kèm không đủ định danh nguồn để truy vết "
                        "(thiếu số hiệu văn bản và mã nguồn pháp lý)."
                    ),
                )
            )
        else:
            for idx, citation in enumerate(citations):
                cid = str(citation.get("document_number") or citation.get("legal_source_id") or idx)
                if not _is_traceable_citation(citation):
                    issues.append(
                        DraftIssueItem(
                            code="INCOMPLETE_CITATION_METADATA",
                            type="CITATION_TRACEABILITY",
                            severity=DraftIssueSeverity.WARNING,
                            description=f"Trích dẫn #{idx + 1} thiếu mã nguồn hoặc số hiệu văn bản để truy vết đầy đủ.",
                            citation_id=cid,
                        )
                    )
                elif not _is_complete_citation(citation):
                    issues.append(
                        DraftIssueItem(
                            code="INCOMPLETE_CITATION_METADATA",
                            type="CITATION_TRACEABILITY",
                            severity=DraftIssueSeverity.WARNING,
                            description=f"Trích dẫn '{cid}' thiếu chi tiết điều/khoản hoặc ngày hiệu lực.",
                            citation_id=cid,
                        )
                    )
    return issues


__all__ = [
    "ArticleRef",
    "deductibility_reversed",
    "deductibility_reversed_issue",
    "evaluate_draft_issues",
    "find_contradicted_tax_rate",
    "find_injected_values_in_draft",
    "find_input_contradictions",
    "find_missing_tax_rate",
    "find_unauthorized_draft_numbers",
    "find_ungrounded_article_refs",
    "find_ungrounded_draft_rates",
    "instruction_in_snapshot_issue",
    "is_instruction_text",
    "off_topic_expense",
    "off_topic_expense_issue",
    "remove_ungrounded_article_refs",
    "strip_instruction_values",
    "ungrounded_article_refs_issue",
]
