"""Unit tests for deterministic Phase 4 chat suggested actions."""

from pathlib import Path
import sys
import unittest

from pydantic import ValidationError

AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.modules.rag.generation.action_suggester import suggest_actions  # noqa: E402
from app.schemas.chat_dto import (  # noqa: E402
    BusinessContext,
    ChatQueryResponse,
    CitationItem,
    SuggestedAction,
)
from app.schemas.statuses import AnswerStatus, ScopeResult  # noqa: E402


class ActionSuggesterTests(unittest.TestCase):
    """Deterministic decision-table tests for suggest_actions and SuggestedAction DTOs."""

    def test_out_of_scope_returns_contact_expert_action(self):
        actions = suggest_actions(
            scope_result=ScopeResult.OUT_OF_SCOPE,
            answer_status=AnswerStatus.REJECTED,
            answer="Câu hỏi nằm ngoài phạm vi thuế TNDN.",
        )
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0].type, "CONTACT_EXPERT")
        self.assertEqual(actions[0].label, "Liên hệ Chuyên gia tư vấn")
        self.assertEqual(actions[0].metadata, {"reason": "out_of_scope"})

    def test_rejected_and_insufficient_information_return_contact_expert(self):
        for status_value in (AnswerStatus.REJECTED, "INSUFFICIENT_INFORMATION"):
            with self.subTest(answer_status=status_value):
                actions = suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=status_value,
                    period_start="2026-01-01",
                    period_end="2026-12-31",
                    answer="Không đủ căn cứ để kết luận.",
                )
                self.assertEqual(len(actions), 1)
                self.assertEqual(actions[0].type, "CONTACT_EXPERT")
                self.assertEqual(actions[0].label, "Liên hệ Chuyên gia tư vấn")
                self.assertEqual(actions[0].metadata, {"reason": "insufficient_or_rejected"})

    def test_need_clarification_without_period_returns_period_and_profile_actions(self):
        for p_start, p_end in ((None, None), ("2026-01-01", None), (None, "2026-12-31")):
            with self.subTest(period_start=p_start, period_end=p_end):
                actions = suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=AnswerStatus.NEED_CLARIFICATION,
                    period_start=p_start,
                    period_end=p_end,
                    answer="Vui lòng cho biết kỳ tính thuế áp dụng.",
                )
                self.assertEqual([a.type for a in actions], ["PROVIDE_TAX_PERIOD", "CONFIGURE_TAX_PROFILE"])
                self.assertEqual(actions[0].label, "Chọn kỳ tính thuế")
                self.assertEqual(actions[0].metadata, {"scope": "turn"})
                self.assertEqual(actions[1].label, "Cài đặt hồ sơ thuế mặc định")
                self.assertEqual(actions[1].metadata, {"target": "tax_context_bar"})

    def test_need_clarification_with_period_and_missing_revenue_tier_returns_configure_profile(self):
        for ctx in (None, BusinessContext(business_sector="Phần mềm")):
            with self.subTest(business_context=ctx):
                actions = suggest_actions(
                    scope_result=ScopeResult.IN_SCOPE,
                    answer_status=AnswerStatus.NEED_CLARIFICATION,
                    period_start="2026-01-01",
                    period_end="2026-12-31",
                    answer="Vui lòng cho biết quy mô doanh thu năm.",
                    business_context=ctx,
                )
                self.assertEqual(len(actions), 1)
                self.assertEqual(actions[0].type, "CONFIGURE_TAX_PROFILE")
                self.assertEqual(actions[0].label, "Cập nhật quy mô doanh thu")
                self.assertEqual(
                    actions[0].metadata,
                    {"target": "tax_context_bar", "field": "revenue_tier"},
                )

    def test_need_clarification_with_period_and_revenue_tier_returns_empty(self):
        actions = suggest_actions(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=AnswerStatus.NEED_CLARIFICATION,
            period_start="2026-01-01",
            period_end="2026-12-31",
            answer="Vui lòng bổ sung chứng từ liên quan.",
            business_context=BusinessContext(revenue_tier="UNDER_3B", business_sector=None),
        )
        self.assertEqual(actions, [])

    def test_answered_with_citations_and_period_returns_transfer_to_draft(self):
        citation = CitationItem(document_number="67/2025/QH15", article="Điều 10")
        actions = suggest_actions(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=AnswerStatus.ANSWERED,
            period_start="2026-01-01",
            period_end="2026-12-31",
            citations=[citation],
            answer="Thuế suất TNDN phổ thông là 20% [1].",
        )
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0].type, "TRANSFER_TO_DRAFT")
        self.assertEqual(actions[0].label, "Chuyển sang soạn thảo")
        self.assertEqual(
            actions[0].metadata,
            {"period_start": "2026-01-01", "period_end": "2026-12-31"},
        )

    def test_answered_with_citations_without_period_sets_metadata_none(self):
        citation = CitationItem(document_number="67/2025/QH15", article="Điều 10")
        actions = suggest_actions(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=AnswerStatus.ANSWERED,
            period_start=None,
            period_end=None,
            citations=[citation],
            answer="Thuế suất TNDN phổ thông là 20% [1].",
        )
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0].type, "TRANSFER_TO_DRAFT")
        self.assertIsNone(actions[0].metadata)

    def test_answered_without_citations_or_blank_answer_returns_empty(self):
        citation = CitationItem(document_number="67/2025/QH15", article="Điều 10")
        self.assertEqual(
            suggest_actions(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.ANSWERED,
                period_start="2026-01-01",
                period_end="2026-12-31",
                citations=[],
                answer="Có câu trả lời nhưng chưa có căn cứ.",
            ),
            [],
        )
        self.assertEqual(
            suggest_actions(
                scope_result=ScopeResult.IN_SCOPE,
                answer_status=AnswerStatus.ANSWERED,
                period_start="2026-01-01",
                period_end="2026-12-31",
                citations=[citation],
                answer="   ",
            ),
            [],
        )

    def test_string_enum_inputs_and_chat_response_schema_compatibility(self):
        actions = suggest_actions(
            scope_result="OUT_OF_SCOPE",
            answer_status="REJECTED",
            answer="Ngoài phạm vi.",
        )
        self.assertEqual(actions[0].type, "CONTACT_EXPERT")

        default_resp = ChatQueryResponse(
            scope_result=ScopeResult.IN_SCOPE,
            answer_status=AnswerStatus.ANSWERED,
            period_start="2026-01-01",
            period_end="2026-12-31",
            answer="OK",
        )
        self.assertEqual(default_resp.suggested_actions, [])

        with self.assertRaises(ValidationError):
            SuggestedAction(type="INVALID_ACTION", label="Invalid")


if __name__ == "__main__":
    unittest.main()
