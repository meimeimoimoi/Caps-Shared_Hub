"""Deterministic next-step action suggester for chat query responses."""

from collections.abc import Sequence
from typing import Any

from app.schemas.chat_dto import BusinessContext, SuggestedAction
from app.schemas.statuses import AnswerStatus, ScopeResult


def suggest_actions(
    *,
    scope_result: ScopeResult | str,
    answer_status: AnswerStatus | str,
    period_start: str | None = None,
    period_end: str | None = None,
    citations: Sequence[Any] | None = None,
    answer: str | None = None,
    business_context: BusinessContext | None = None,
) -> list[SuggestedAction]:
    """Return deterministic UI next-step actions based on scope, status, and context."""
    scope_val = str(scope_result)
    status_val = str(answer_status)

    if scope_val == ScopeResult.OUT_OF_SCOPE or status_val in (
        AnswerStatus.REJECTED,
        "INSUFFICIENT_INFORMATION",
    ):
        reason = (
            "out_of_scope"
            if scope_val == ScopeResult.OUT_OF_SCOPE
            else "insufficient_or_rejected"
        )
        return [
            SuggestedAction(
                type="CONTACT_EXPERT",
                label="Liên hệ Chuyên gia tư vấn",
                metadata={"reason": reason},
            )
        ]

    if status_val == AnswerStatus.NEED_CLARIFICATION:
        if not period_start or not period_end:
            return [
                SuggestedAction(
                    type="PROVIDE_TAX_PERIOD",
                    label="Chọn kỳ tính thuế",
                    metadata={"scope": "turn"},
                ),
                SuggestedAction(
                    type="CONFIGURE_TAX_PROFILE",
                    label="Cài đặt hồ sơ thuế mặc định",
                    metadata={"target": "tax_context_bar"},
                ),
            ]
        if business_context is None or not business_context.revenue_tier:
            return [
                SuggestedAction(
                    type="CONFIGURE_TAX_PROFILE",
                    label="Cập nhật quy mô doanh thu",
                    metadata={"target": "tax_context_bar", "field": "revenue_tier"},
                )
            ]
        return []

    if (
        status_val == AnswerStatus.ANSWERED
        and bool(citations)
        and bool((answer or "").strip())
    ):
        return [
            SuggestedAction(
                type="TRANSFER_TO_DRAFT",
                label="Chuyển sang soạn thảo",
                metadata=(
                    {"period_start": period_start, "period_end": period_end}
                    if period_start and period_end
                    else None
                ),
            )
        ]

    return []
