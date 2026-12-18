"""Unit tests for ChatQueryRequest history schema, QueryRewriter hybrid fast-path, period rules, and fallbacks."""

from pathlib import Path
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.rag.query.query_rewriter import QueryRewriter  # noqa: E402
from app.schemas.ai_results import ScopeAnalysis  # noqa: E402
from app.schemas.chat_dto import ChatHistoryTurn, ChatQueryRequest  # noqa: E402


def _turn(
    role: str,
    content: str,
    period_start: str | None = "2025-01-01",
    period_end: str | None = "2025-12-31",
) -> ChatHistoryTurn:
    return ChatHistoryTurn(
        role=role,
        content=content,
        period_start=period_start,
        period_end=period_end,
    )


class ChatDtoHistoryTests(unittest.TestCase):
    def test_chat_query_request_backward_compatible_and_validates_history(self):
        req_default = ChatQueryRequest(question="Thuế suất TNDN năm 2026 là bao nhiêu?")
        self.assertEqual(req_default.history, [])

        req_empty = ChatQueryRequest(question="Thuế suất TNDN năm 2026 là bao nhiêu?", history=[])
        self.assertEqual(req_empty.history, [])

        req_null = ChatQueryRequest.model_validate(
            {"question": "Thuế suất TNDN năm 2026 là bao nhiêu?", "history": None}
        )
        self.assertEqual(req_null.history, [])

        ten_turns = [
            {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i}"}
            for i in range(10)
        ]
        req_ten = ChatQueryRequest.model_validate(
            {"question": "Thuế suất TNDN năm 2026 là bao nhiêu?", "history": ten_turns}
        )
        self.assertEqual(len(req_ten.history), 10)

        with self.assertRaises(ValidationError):
            ChatQueryRequest.model_validate(
                {
                    "question": "Thuế suất TNDN năm 2026 là bao nhiêu?",
                    "history": ten_turns + [{"role": "user", "content": "Turn 10"}],
                }
            )

        with self.assertRaises(ValidationError):
            ChatQueryRequest.model_validate(
                {
                    "question": "Thuế suất TNDN năm 2026 là bao nhiêu?",
                    "history": [{"role": "system", "content": "Invalid role"}],
                }
            )

        with self.assertRaises(ValidationError):
            ChatQueryRequest.model_validate(
                {
                    "question": "Thuế suất TNDN năm 2026 là bao nhiêu?",
                    "history": [{"role": "user", "content": "   "}],
                }
            )


class QueryRewriterTests(unittest.TestCase):
    def setUp(self):
        self.history = [
            _turn("user", "Chi phí tiếp khách năm 2025 có được trừ khi tính thuế TNDN không?"),
            _turn("assistant", "Chi phí tiếp khách được trừ nếu có đủ hóa đơn chứng từ hợp pháp."),
        ]

    def test_fast_path_skips_llm_when_history_is_empty(self):
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            res_none = QueryRewriter.rewrite("Chi phí này tính thế nào?", None, "2025")
            res_empty = QueryRewriter.rewrite("Chi phí này tính thế nào?", [], None)

        mock_llm.invoke.assert_not_called()
        self.assertEqual(res_none.effective_question, "Chi phí này tính thế nào?")
        self.assertEqual(res_none.effective_tax_period, "2025")
        self.assertFalse(res_none.was_rewritten)
        self.assertIsNone(res_empty.effective_tax_period)
        self.assertFalse(res_empty.was_rewritten)

    def test_fast_path_skips_llm_for_clarification_flow(self):
        question = "Chi phí tiếp khách có được trừ thuế TNDN?\nClarification: 2025"
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            res = QueryRewriter.rewrite(question, self.history, None)

        mock_llm.invoke.assert_not_called()
        self.assertEqual(res.effective_question, question)
        self.assertIsNone(res.effective_tax_period)
        self.assertFalse(res.was_rewritten)

    def test_fast_path_skips_llm_for_standalone_questions(self):
        standalone_questions = [
            "Thuế suất thuế TNDN phổ thông năm 2026 là bao nhiêu?",
            "Theo Nghị định 320/2025/NĐ-CP chi phí quảng cáo có bị khống chế không?",
            "Mức giảm trừ gia cảnh cho bản thân là bao nhiêu?",
            "Khoản nợ xấu khó đòi có được trừ khi tính thuế TNDN năm 2025 không?",
            "Chi phí khấu hao tài sản cố định năm 2025 tính như thế nào?",
        ]
        for question in standalone_questions:
            with self.subTest(question=question), patch(
                "app.modules.rag.query.query_rewriter.extractor_llm_model"
            ) as mock_llm:
                res = QueryRewriter.rewrite(question, self.history, None)
                mock_llm.invoke.assert_not_called()
                self.assertEqual(res.effective_question, question)
                self.assertIsNone(res.effective_tax_period)
                self.assertFalse(res.was_rewritten)

    def test_medium_length_question_lacking_subject_and_period_invokes_llm(self):
        questions = [
            "Hạn nộp hồ sơ quyết toán là khi nào?",
            "Mức thuế suất ưu đãi áp dụng trong bao lâu?",
        ]
        for question in questions:
            with self.subTest(question=question), patch(
                "app.modules.rag.query.query_rewriter.extractor_llm_model"
            ) as mock_llm:
                mock_llm.invoke.return_value = SimpleNamespace(
                    content=(
                        '{"is_follow_up": true, '
                        '"standalone_question": "Hạn nộp hồ sơ quyết toán thuế TNDN là khi nào?"}'
                    )
                )
                res = QueryRewriter.rewrite(question, self.history, None)
                mock_llm.invoke.assert_called_once()
                self.assertTrue(res.was_rewritten)
                self.assertEqual(res.effective_tax_period, "2025-01-01..2025-12-31")

    def test_context_dependent_followup_rewrites_and_inherits_last_history_period(self):
        rewritten = "Mức khống chế chi phí tiếp khách khi tính thuế TNDN là bao nhiêu?"
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    f"<think>internal reasoning</think>\n```json\n"
                    f'{{"is_follow_up": true, "standalone_question": "{rewritten}"}}\n```'
                )
            )
            res = QueryRewriter.rewrite("Nó có bị khống chế mức trần không?", self.history, None)

        mock_llm.invoke.assert_called_once()
        self.assertEqual(res.effective_question, rewritten)
        self.assertEqual(res.effective_tax_period, "2025-01-01..2025-12-31")
        self.assertTrue(res.was_rewritten)

    def test_bare_year_followup_uses_rewritten_period_instead_of_old_history_period(self):
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    '{"is_follow_up": true, '
                    '"standalone_question": "Chi phí tiếp khách năm 2026 có được trừ khi tính thuế TNDN không?"}'
                )
            )
            res = QueryRewriter.rewrite("Còn 2026?", self.history, None)

        self.assertTrue(res.was_rewritten)
        self.assertEqual(res.effective_tax_period, "2026-01-01..2026-12-31")

    def test_subperiod_inside_user_tax_period_preserves_user_tax_period(self):
        rewritten = "Tạm nộp thuế TNDN quý 1/2026 cho khoản thu nhập này hạn cuối ngày nào?"
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=f'{{"is_follow_up": true, "standalone_question": "{rewritten}"}}'
            )
            res = QueryRewriter.rewrite(
                "Vậy tạm nộp quý 1/2026 của khoản này hạn cuối ngày nào?",
                self.history,
                "2026",
            )

        self.assertEqual(res.effective_question, rewritten)
        self.assertEqual(res.effective_tax_period, "2026")
        self.assertTrue(res.was_rewritten)

    def test_topic_shift_returns_original_question_and_clears_or_preserves_period(self):
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    '{"is_follow_up": false, '
                    '"standalone_question": "LLM modified text that must be ignored"}'
                )
            )
            res_no_period = QueryRewriter.rewrite("Hạn nộp hồ sơ quyết toán là khi nào?", self.history, None)
            res_with_period = QueryRewriter.rewrite("Hạn nộp hồ sơ quyết toán là khi nào?", self.history, "2026")

        self.assertEqual(res_no_period.effective_question, "Hạn nộp hồ sơ quyết toán là khi nào?")
        self.assertIsNone(res_no_period.effective_tax_period)
        self.assertFalse(res_no_period.was_rewritten)

        self.assertEqual(res_with_period.effective_question, "Hạn nộp hồ sơ quyết toán là khi nào?")
        self.assertEqual(res_with_period.effective_tax_period, "2026")
        self.assertFalse(res_with_period.was_rewritten)

    def test_explicit_new_year_in_followup_overrides_user_tax_period_and_respects_guardrails(self):
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    '{"is_follow_up": true, '
                    '"standalone_question": "Chi phí tiếp khách năm 2026 có được trừ khi tính thuế TNDN không?"}'
                )
            )
            res_override = QueryRewriter.rewrite(
                "Còn chi phí này trong năm 2026 thì sao?",
                self.history,
                "2025",
            )
        self.assertEqual(res_override.effective_tax_period, "2026-01-01..2026-12-31")

        # Legal citation 320/2025/NĐ-CP and historical loss year 2024 must not override user_tax_period="2026".
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    '{"is_follow_up": true, '
                    '"standalone_question": "Theo Nghị định 320/2025/NĐ-CP lỗ năm 2024 chuyển sang có trừ cho khoản này không?"}'
                )
            )
            res_guardrail = QueryRewriter.rewrite(
                "Theo Nghị định 320/2025/NĐ-CP lỗ năm 2024 chuyển sang có trừ cho khoản này không?",
                self.history,
                "2026",
            )
        self.assertEqual(res_guardrail.effective_tax_period, "2026")

    def test_leaked_history_year_mismatching_user_tax_period_falls_back_safely(self):
        question = "Còn khoản chi này thì sao?"
        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(
                content=(
                    '{"is_follow_up": true, '
                    '"standalone_question": "Khoản chi tiếp khách năm 2024 có được trừ thuế TNDN không?"}'
                )
            )
            res = QueryRewriter.rewrite(question, self.history, "2026")

        self.assertEqual(res.effective_question, question)
        self.assertEqual(res.effective_tax_period, "2026")
        self.assertFalse(res.was_rewritten)

    def test_safe_fallback_on_llm_error_bad_json_non_bool_and_near_deadline(self):
        question = "Chi phí này tính thế nào?"
        bad_outputs = [
            SimpleNamespace(content="not json at all"),
            SimpleNamespace(content='{"is_follow_up": "false", "standalone_question": "Should not coerce"}'),
            SimpleNamespace(content='{"is_follow_up": 1, "standalone_question": "Should not coerce"}'),
            SimpleNamespace(content='{"is_follow_up": true, "standalone_question": "   "}'),
        ]
        for bad in bad_outputs:
            with self.subTest(bad=bad.content), patch(
                "app.modules.rag.query.query_rewriter.extractor_llm_model"
            ) as mock_llm:
                mock_llm.invoke.return_value = bad
                res = QueryRewriter.rewrite(question, self.history, "2025")
                self.assertEqual(res.effective_question, question)
                self.assertEqual(res.effective_tax_period, "2025")
                self.assertFalse(res.was_rewritten)

        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            mock_llm.invoke.side_effect = RuntimeError("ollama down")
            res_err = QueryRewriter.rewrite(question, self.history, "2025")
            self.assertEqual(res_err.effective_question, question)
            self.assertEqual(res_err.effective_tax_period, "2025")
            self.assertFalse(res_err.was_rewritten)

        with patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_llm:
            res_deadline = QueryRewriter.rewrite(
                question,
                self.history,
                "2025",
                deadline=time.monotonic() + 2.0,
            )
            mock_llm.invoke.assert_not_called()
            self.assertEqual(res_deadline.effective_question, question)
            self.assertEqual(res_deadline.effective_tax_period, "2025")
            self.assertFalse(res_deadline.was_rewritten)

    def test_routes_post_rewrite_deadline_check_returns_504(self):
        orig_key = settings.INTERNAL_API_KEY
        orig_timeout = settings.REQUEST_TIMEOUT_SECONDS
        settings.INTERNAL_API_KEY = ""
        settings.REQUEST_TIMEOUT_SECONDS = 0.15
        try:
            def _slow_rewrite(*args, **kwargs):
                time.sleep(0.25)
                return SimpleNamespace(
                    effective_question="Chi phí tiếp khách năm 2025",
                    effective_tax_period="2025",
                    was_rewritten=True,
                )

            with (
                patch("app.main.init_qdrant"),
                patch("app.api.routes.ScopeRouter.analyze", return_value=ScopeAnalysis(
                    is_cit=True, period_start="2025-01-01", period_end="2025-12-31",
                    needs_clarification=False,
                )),
                patch("app.api.routes.QueryRewriter.rewrite", side_effect=_slow_rewrite) as rewrite,
            ):
                client = TestClient(app)
                resp = client.post(
                    "/api/v1/chat/query",
                    json={
                        "question": "Chi phí tiếp khách này tính thế nào?",
                        "history": [{"role": "user", "content": "Chi phí tiếp khách năm 2025"}],
                    },
                )
                rewrite.assert_called_once()
        finally:
            settings.INTERNAL_API_KEY = orig_key
            settings.REQUEST_TIMEOUT_SECONDS = orig_timeout

        self.assertEqual(resp.status_code, 504)


if __name__ == "__main__":
    unittest.main()
