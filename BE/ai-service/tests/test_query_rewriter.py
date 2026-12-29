"""Unit tests for ChatQueryRequest history schema, QueryRewriter hybrid fast-path, period rules, and fallbacks."""

from pathlib import Path
import sys
import json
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

        max_history = [
            {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i}"}
            for i in range(24)
        ]
        req_full = ChatQueryRequest.model_validate(
            {"question": "Thuế suất TNDN năm 2026 là bao nhiêu?", "history": max_history}
        )
        self.assertEqual(len(req_full.history), 24)

        with self.assertRaises(ValidationError):
            ChatQueryRequest.model_validate(
                {
                    "question": "Thuế suất TNDN năm 2026 là bao nhiêu?",
                    "history": max_history + [{"role": "user", "content": "Turn 24"}],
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

    def test_period_only_reply_keeps_original_tax_not_the_assistants_paraphrase(self):
        original = "Thuế TNCN của nhân viên có thuộc doanh thu tính TNDN không?"
        history = [_turn("user", original, None, None), _turn("assistant", "Năm nào?", None, None)]
        with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama") as model:
            result = QueryRewriter.rewrite("2026", history, None)
            self.assertEqual(result.effective_question, original + "\nClarification: 2026")
            model.assert_not_called()

    def test_employee_tax_followup_does_not_import_article_or_override_new_year(self):
        from app.modules.rag.query.chat_privacy import relevant_history
        history = [_turn("user", "PIT có tính vào revenue để tính CIT không?"),
                   _turn("assistant", "Theo Điều 8, khoản 1, phụ trội thuộc doanh thu.")]
        question = "Thuế TNCN có được trừ khi tính lợi nhuận chịu thuế không?"
        with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama") as model:
            model.return_value = SimpleNamespace(content=json.dumps({
                "action": "continue", "sources": [1], "subject": "PIT", "replaced": [],
                "standalone_question": question,
            }))
            self.assertEqual(QueryRewriter.rewrite(question, history, None).effective_tax_period,
                             "2025-01-01..2025-12-31")
            self.assertEqual(QueryRewriter.rewrite(question, history, "2026").effective_tax_period, "2026")
            model.return_value = SimpleNamespace(content=json.dumps({
                "action": "new", "sources": [], "subject": "", "replaced": [],
                "standalone_question": question + " năm 2026",
            }))
            self.assertIsNone(QueryRewriter.rewrite(question + " năm 2026", history, None).effective_tax_period)
            reset = "Đổi công ty, " + question
            self.assertIsNone(QueryRewriter.rewrite(reset, relevant_history(reset, history), None).effective_tax_period)
            self.assertEqual(model.call_count, 3)

    def test_rewrite_cannot_replace_a_tax_with_salary_or_change_the_amount(self):
        with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama") as model:
            for question, rewrite in (
                ("Còn thuế TNCN?", "Lương nhân viên có tính vào doanh thu không?"),
                ("Còn 25 triệu?", "Khoản chi 15 triệu được trừ không?"),
                ("Còn khoản này?", "Chi phí 99 triệu theo Nghị định 999/2026/NĐ-CP?"),
            ):
                model.return_value = SimpleNamespace(
                    content='{"is_follow_up":true,"standalone_question":"' + rewrite + '"}')
                self.assertEqual(QueryRewriter.rewrite(question, self.history, None).effective_question, question)


    def _context(self, question, history, **fields):
        import json
        decision = dict(action="resume", sources=[1], subject="chi phí tiếp khách", replaced=[],
                        standalone_question="Chi phí tiếp khách cần chứng từ nào?")
        decision.update(fields)
        with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama",
                   return_value=SimpleNamespace(content=json.dumps(decision))) as model:
            result = QueryRewriter.rewrite(question, history, None)
            model.assert_called_once()
            return result

    def test_resume_uses_only_the_selected_topic_and_its_period(self):
        history = self.history + [_turn("user", "Chuyển lỗ 50 triệu?", "2026-01-01", "2026-12-31")]
        result = self._context("Quay lại khoản đầu, cần chứng từ gì?", history)
        self.assertEqual(result.effective_tax_period, "2025-01-01..2025-12-31")
        self.assertIn("tiếp khách", result.effective_question)
        for invalid in (dict(sources=[0]), dict(sources=[3]), dict(subject="chuyển lỗ"),
                        dict(standalone_question="Chi phí tiếp khách 50 triệu cần chứng từ nào?"),
                        dict(action="ambiguous")):
            with self.subTest(invalid=invalid):
                self.assertTrue(self._context("Cần giấy tờ gì?", history, **invalid).clarification)

    def test_rewrite_rejects_assistant_figures_and_changed_units(self):
        history = [_turn("user", "Chi phí tiếp khách 20 triệu?"),
                   _turn("assistant", "Ví dụ minh họa là 90 triệu.")]
        for value in ("20 tỷ", "90 triệu"):
            result = self._context("Cần chứng từ nào?", history,
                                   standalone_question=f"Chi phí tiếp khách {value} cần chứng từ gì?")
            self.assertTrue(result.clarification)

    def test_correction_excludes_the_superseded_value(self):
        history = [_turn("user", "Chi phí tiếp khách 20 triệu?")]
        fields = dict(action="correct", replaced=["20 triệu"])
        question = "Sửa thành 35 triệu thì sao?"
        result = self._context(question, history, **fields,
                               standalone_question="Chi phí tiếp khách 35 triệu có được trừ?")
        self.assertIn("35 triệu", result.effective_question)
        invalid = self._context(question, history, **fields,
                                standalone_question="Chi phí tiếp khách 20 triệu và 35 triệu có được trừ?")
        self.assertTrue(invalid.clarification)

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
        with (
            patch.object(settings, "INTERNAL_API_KEY", "test-key"),
            patch("app.api.chat_routes.time") as clock,
            patch("app.api.routes.QueryRewriter.rewrite") as rewrite,
            patch("app.api.routes.ScopeRouter.analyze") as scope,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat") as retrieve,
        ):
            clock.monotonic.return_value = 0.0

            def expire_during_rewrite(*args, deadline, **kwargs):
                clock.monotonic.return_value = deadline
                return SimpleNamespace(
                    effective_question="Chi phí tiếp khách năm 2025",
                    effective_tax_period="2025",
                    was_rewritten=True,
                )

            rewrite.side_effect = expire_during_rewrite
            resp = TestClient(app).post(
                "/api/v1/chat/query",
                headers={"X-Internal-Key": "test-key"},
                json={
                    "question": "Chi phí tiếp khách này tính thế nào?",
                    "history": [{"role": "user", "content": "Chi phí tiếp khách năm 2025"}],
                },
            )

        rewrite.assert_called_once()
        scope.assert_not_called()
        retrieve.assert_not_called()
        self.assertEqual(resp.status_code, 504)


if __name__ == "__main__":
    unittest.main()
