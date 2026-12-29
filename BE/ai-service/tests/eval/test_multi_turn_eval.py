"""Offline Golden Evaluation Suite (R2) for multi-turn RAG, business_context, and suggested_actions."""

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.rag.retrieval.reranker import set_rerank_score  # noqa: E402
from app.schemas.statuses import AnswerStatus, ScopeResult  # noqa: E402

_RATE_HEADER = (
    "Văn bản: 67/2025/QH15 - Luật Thuế thu nhập doanh nghiệp số 67/2025/QH15\n"
    "Điều 10. Thuế suất -> Khoản {n}\n"
)
_K1_GENERAL = (
    _RATE_HEADER.format(n=1)
    + "Nội dung: 1. Thuế suất thuế thu nhập doanh nghiệp là 20%, trừ trường hợp quy định tại các khoản 2, 3 và 4 Điều này."
)
_K2_UNDER_3B = (
    _RATE_HEADER.format(n=2)
    + "Nội dung: 2. Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng."
)
_K3_3B_TO_50B = (
    _RATE_HEADER.format(n=3)
    + "Nội dung: 3. Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng đến không quá 50 tỷ đồng."
)


def _hit(
    hit_id: int,
    text: str,
    *,
    doc: str = "67/2025/QH15",
    article: str = "Điều 10",
    clause: str | None = None,
    effective_from: str = "2025-01-01T00:00:00Z",
    score: float = 0.9,
):
    hit = SimpleNamespace(
        id=hit_id,
        score=score,
        payload={
            "legal_source_id": f"src-{hit_id}",
            "document_number": doc,
            "document_title": f"Văn bản {doc}",
            "article": article,
            "clause": clause or f"Khoản {hit_id}",
            "point": None,
            "effective_from": effective_from,
            "effective_to": None,
            "text_content": text,
        },
    )
    set_rerank_score(hit, score)
    return hit


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    """Parse SSE frames (event + JSON data) into an ordered list of tuples."""
    events: list[tuple[str, dict]] = []
    event_name = "message"
    data_lines: list[str] = []
    for line in raw_text.splitlines():
        if line == "":
            if data_lines:
                events.append((event_name, json.loads("\n".join(data_lines))))
            event_name = "message"
            data_lines = []
        elif line.startswith("event:"):
            event_name = line[len("event:") :].strip()
        elif line.startswith("data:"):
            data_lines.append(line[len("data:") :].strip())
    if data_lines:
        events.append((event_name, json.loads("\n".join(data_lines))))
    return events


class MultiTurnGoldenEvalTests(unittest.TestCase):
    """Deterministic offline Golden Evaluation Suite covering /chat/query and /chat/query/stream."""

    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        self._orig_require = settings.REQUIRE_INTERNAL_API_KEY
        settings.INTERNAL_API_KEY = "eval-key"
        settings.REQUIRE_INTERNAL_API_KEY = False
        self._qdrant_patch = patch("app.main.init_qdrant")
        self._qdrant_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        settings.REQUIRE_INTERNAL_API_KEY = self._orig_require
        self._qdrant_patch.stop()

    def _post_both(self, payload: dict) -> tuple[dict, dict]:
        """Call both non-streaming and streaming endpoints and return (json_body, sse_result)."""
        headers = {"X-Internal-Key": "eval-key"}
        resp = self.client.post("/api/v1/chat/query", json=payload, headers=headers)
        self.assertEqual(resp.status_code, 200)
        stream_resp = self.client.post("/api/v1/chat/query/stream", json=payload, headers=headers)
        self.assertEqual(stream_resp.status_code, 200)
        events = _parse_sse(stream_resp.text)
        result_frames = [frame for name, frame in events if name == "result"]
        self.assertEqual(len(result_frames), 1)
        return resp.json(), result_frames[0]

    def test_employee_tax_switches_from_revenue_to_cost_without_carrying_article(self):
        question = "thuế TNCN của nhân viên có bao gồm trong revenue để tính thuế TNDN không"
        revenue = _hit(1, "Điều 8. Doanh thu\nNội dung: Doanh thu gồm tiền bán hàng, phụ thu, phụ trội.")
        expense = _hit(12, "Điều 10. Các khoản chi không được trừ\nNội dung: Thuế thu nhập cá nhân, "
                       "trừ trường hợp hợp đồng lao động quy định tiền lương không bao gồm thuế thu nhập cá nhân.",
                       article="Điều 10", doc="320/2025/NĐ-CP")
        with (
            patch("app.modules.rag.query.router.llm_model") as scope,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[revenue]) as retrieve,
            patch("app.modules.rag.generation.generator.llm_model") as model,
        ):
            scope.invoke.return_value = SimpleNamespace(content=json.dumps({
                "is_cit": True, "period_start": None, "period_end": None, "needs_clarification": True,
                "intent_question": "Thu nhập của nhân viên có tính vào doanh thu không?",
                "intent": {"goal": "rule", "missing": "none", "employee": True, "tax_item": "TNCN",
                           "treatment": "revenue", "tasks": ["case"]},
            }))
            for result in self._post_both({"question": question}):
                self.assertEqual(result["answer_status"], "NEED_CLARIFICATION")
                self.assertIn("kỳ", result["answer"])
                self.assertNotIn("Thu nhập của nhân viên", result["answer"])
            preflight = self.client.post("/api/v1/chat/scope", json={"question": question},
                                         headers={"X-Internal-Key": "eval-key"})
            self.assertEqual(preflight.json()["answer"]["answer_status"], "NEED_CLARIFICATION")
            self.assertIn("kỳ", preflight.json()["answer"]["answer"])
            retrieve.assert_not_called()
            for result in self._post_both({"question": question + "\nClarification: 2026"}):
                self.assertEqual(result["scope_result"], "IN_SCOPE")
                self.assertEqual(result["period_start"], "2026-01-01")
                self.assertEqual(result["answer_status"], "REJECTED")
                self.assertIn("TNCN", result["answer"])
                self.assertFalse(result["citations"])
            model.invoke.assert_not_called()

            # Replay eligible history independently, as workflow omits rejected threads.
            history = [
                {"role": "user", "content": question},
                {"role": "assistant", "content": "Doanh thu gồm phụ trội theo Điều 8, Khoản 1.",
                 "period_start": "2026-01-01", "period_end": "2026-12-31"},
                {"role": "user", "content": "phụ trội là gì"},
                {"role": "assistant", "content": "Phụ trội theo Điều 8, Khoản 1.",
                 "period_start": "2026-01-01", "period_end": "2026-12-31"},
            ]
            with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama") as rewrite:
                rewrite.return_value = SimpleNamespace(content=json.dumps({
                    "is_follow_up": True, "standalone_question": "Phụ trội là gì khi tính doanh thu TNDN?",
                }))
                scope.invoke.return_value = SimpleNamespace(content=json.dumps({
                    "is_cit": True, "needs_clarification": False, "period_start": None, "period_end": None,
                }))
                for result in self._post_both({"question": "phụ trội là gì", "history": history[:2]}):
                    self.assertEqual(result["scope_result"], "IN_SCOPE")
                    self.assertEqual(result["period_start"], "2026-01-01")
                    self.assertIn("liệt kê", result["answer"])
            retrieve.return_value = [revenue, expense]
            scope.invoke.return_value = SimpleNamespace(content=json.dumps({
                "is_cit": True, "period_start": None, "period_end": None, "needs_clarification": False,
                "intent": {"goal": "rule", "missing": "none", "employee": True, "tax_item": "TNCN",
                           "treatment": "expense", "tasks": ["deductibility"]},
            }))
            model.invoke.return_value = SimpleNamespace(content=json.dumps({
                "answerable": True, "used_sources": [2],
                "conclusion": "Không được trừ thuế TNCN, trừ trường hợp hợp đồng lao động quy định "
                              "tiền lương không bao gồm thuế TNCN [2].",
            }))
            for subject in ("thuế TNCN của nhân viên", "thuế nhân viên phải đóng"):
                followup = f"khi trừ cost ra để tính lợi nhuận chịu thuế thì có trừ {subject} ra không"
                with patch("app.modules.rag.query.query_rewriter.invoke_chat_ollama") as rewrite:
                    rewrite.return_value = SimpleNamespace(content=json.dumps({
                        "action": "continue", "sources": [1], "subject": "TNCN", "replaced": [],
                        "standalone_question": "Thuế TNCN của nhân viên có được trừ khi tính TNDN không?",
                    }))
                    results = list(self._post_both({"question": followup, "history": history}))
                for result in results:
                    self.assertEqual(result["answer_status"], "ANSWERED")
                    self.assertEqual(result["period_start"], "2026-01-01")
                    self.assertEqual(result["citations"][0]["clause"], "Khoản 12")
                    self.assertNotIn("Điều 8", retrieve.call_args.args[0])
                    self.assertIn("TNCN", retrieve.call_args.args[0])

    def test_scenario_1_followup_inherits_turn_1_period_and_suggests_transfer_to_draft(self):
        """Scenario 1: Turn 1 sets 2025; Turn 2 anaphoric follow-up omits year and inherits 2025."""
        history_2025 = [
            {
                "role": "user",
                "content": "Chi phí tiếp khách năm 2025 có được trừ khi tính thuế TNDN không?",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
            {
                "role": "assistant",
                "content": "Chi phí tiếp khách có hóa đơn hợp pháp được trừ khi tính thuế TNDN.",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
        ]
        expense_hit = _hit(
            1,
            "Chi phí tiếp khách phục vụ sản xuất kinh doanh có đầy đủ hóa đơn, chứng từ hợp pháp được trừ và không bị khống chế mức trần.",
            doc="96/2015/TT-BTC",
            article="Điều 4",
        )
        rewrite_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "is_follow_up": True,
                    "standalone_question": "Chi phí tiếp khách khi tính thuế TNDN có bị khống chế mức trần không?",
                },
                ensure_ascii=False,
            )
        )
        scope_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":"2025-01-01","period_end":"2025-12-31","needs_clarification":false,"clarification_msg":null}'
        )
        gen_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Chi phí tiếp khách có hóa đơn hợp pháp được trừ và không bị khống chế mức trần [1].",
                },
                ensure_ascii=False,
            )
        )

        payload = {
            "question": "Nó có bị khống chế mức trần không?",
            "history": history_2025,
        }

        with (
            patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_rewrite_llm,
            patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
            patch("app.modules.rag.generation.generator.llm_model") as mock_gen_llm,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[expense_hit]) as mock_retrieve,
        ):
            mock_rewrite_llm.invoke.return_value = rewrite_reply
            mock_router_llm.invoke.return_value = scope_reply
            mock_gen_llm.invoke.return_value = gen_reply

            body, sse_result = self._post_both(payload)

        for call in mock_retrieve.call_args_list:
            self.assertEqual(call[0][1], "2025-01-01")
            self.assertEqual(call[0][2], "2025-12-31")

        for result in (body, sse_result):
            self.assertEqual(result["scope_result"], ScopeResult.IN_SCOPE.value)
            self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED.value)
            self.assertEqual(result["period_start"], "2025-01-01")
            self.assertEqual(result["period_end"], "2025-12-31")
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["TRANSFER_TO_DRAFT"])
            self.assertEqual(
                result["suggested_actions"][0]["metadata"],
                {"period_start": "2025-01-01", "period_end": "2025-12-31"},
            )

    def test_scenario_2_mid_conversation_tax_year_change_checks_the_selected_period(self):
        """Distinguish a follow-up from a standalone question conflicting with the selected year."""
        history_2025 = [
            {
                "role": "user",
                "content": "Thuế suất TNDN năm 2025 là bao nhiêu?",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
            {
                "role": "assistant",
                "content": "Thuế suất TNDN phổ thông năm 2025 là 20%.",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
        ]
        hit_2026 = _hit(1, _K1_GENERAL, effective_from="2025-10-01T00:00:00Z")

        cases = [
            (
                "conflicting_explicit_year",
                {
                    "question": "Thuế suất thuế TNDN phổ thông năm 2026 là bao nhiêu?",
                    "user_tax_period": "2025",
                    "history": history_2025,
                },
                '{"is_follow_up":false,"standalone_question":null}',
            ),
            (
                "change_via_question",
                {
                    "question": "Còn quy định này trong năm 2026 thì sao?",
                    "user_tax_period": "2025",
                    "history": history_2025,
                },
                '{"is_follow_up":true,"standalone_question":"Thuế suất TNDN năm 2026 là bao nhiêu?"}',
            ),
            (
                "change_via_user_tax_period",
                {
                    "question": "Vậy mức thuế suất áp dụng thế nào?",
                    "user_tax_period": "2026",
                    "history": history_2025,
                },
                '{"is_follow_up":true,"standalone_question":"Mức thuế suất TNDN áp dụng như thế nào?"}',
            ),
        ]

        scope_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":"2026-01-01","period_end":"2026-12-31","needs_clarification":false,"clarification_msg":null}'
        )
        gen_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Thuế suất thuế TNDN phổ thông năm 2026 là 20% [1].",
                },
                ensure_ascii=False,
            )
        )

        for label, payload, rewrite_json in cases:
            with (
                self.subTest(case=label),
                patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_rewrite_llm,
                patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
                patch("app.modules.rag.generation.generator.llm_model") as mock_gen_llm,
                patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[hit_2026]) as mock_retrieve,
            ):
                mock_rewrite_llm.invoke.return_value = SimpleNamespace(content=rewrite_json)
                mock_router_llm.invoke.return_value = scope_reply
                mock_gen_llm.invoke.return_value = gen_reply

                body, sse_result = self._post_both(payload)

                if label == "conflicting_explicit_year":
                    mock_retrieve.assert_not_called()
                    mock_gen_llm.invoke.assert_not_called()
                    for result in (body, sse_result):
                        self.assertEqual(result["answer_status"], AnswerStatus.NEED_CLARIFICATION.value)
                    continue

                self.assertEqual(mock_retrieve.call_count, 2)
                for call in mock_retrieve.call_args_list:
                    self.assertEqual(call[0][1], "2026-01-01")
                    self.assertEqual(call[0][2], "2026-12-31")
                for result in (body, sse_result):
                    self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED.value)
                    self.assertEqual(result["period_start"], "2026-01-01")
                    self.assertEqual(result["period_end"], "2026-12-31")
                    self.assertEqual([a["type"] for a in result["suggested_actions"]], ["TRANSFER_TO_DRAFT"])

    def test_scenario_3_topic_switch_does_not_inherit_period_and_asks_for_clarification(self):
        """Scenario 3: Turn 1 uses 2025; Turn 2 switches topic with no period/profile -> NEED_CLARIFICATION."""
        history_2025 = [
            {
                "role": "user",
                "content": "Chi phí tiếp khách năm 2025 có được trừ không?",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
            {
                "role": "assistant",
                "content": "Chi phí tiếp khách được trừ nếu có đầy đủ hóa đơn hợp pháp.",
                "period_start": "2025-01-01",
                "period_end": "2025-12-31",
            },
        ]
        scope_clarify = SimpleNamespace(
            content=(
                '{"is_cit":true,"period_start":null,"period_end":null,'
                '"needs_clarification":true,"clarification_msg":"Vui lòng cho biết bạn muốn tra cứu cho kỳ tính thuế nào?"}'
            )
        )

        # Case A: LLM rewriter detects topic switch (is_follow_up=false); Case B: standalone CIT question (fast-path).
        topic_switches = [
            (
                "llm_topic_switch",
                {"question": "Hạn nộp hồ sơ quyết toán là khi nào?", "history": history_2025},
                '{"is_follow_up":false,"standalone_question":"Hạn nộp hồ sơ quyết toán là khi nào?"}',
            ),
            (
                "standalone_fast_path_topic_switch",
                {"question": "Mức khấu hao tài sản cố định được trừ như thế nào?", "history": history_2025},
                None,
            ),
        ]

        for label, payload, rewrite_json in topic_switches:
            with (
                self.subTest(case=label),
                patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as mock_rewrite_llm,
                patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
                patch("app.api.routes.TemporalRetriever.retrieve_for_chat") as mock_retrieve,
            ):
                if rewrite_json is not None:
                    mock_rewrite_llm.invoke.return_value = SimpleNamespace(content=rewrite_json)
                mock_router_llm.invoke.return_value = scope_clarify

                body, sse_result = self._post_both(payload)

                mock_retrieve.assert_not_called()
                for result in (body, sse_result):
                    self.assertEqual(result["scope_result"], ScopeResult.IN_SCOPE.value)
                    self.assertEqual(result["answer_status"], AnswerStatus.NEED_CLARIFICATION.value)
                    self.assertIsNone(result["period_start"])
                    self.assertIsNone(result["period_end"])
                    self.assertEqual(
                        [a["type"] for a in result["suggested_actions"]],
                        ["PROVIDE_TAX_PERIOD", "CONFIGURE_TAX_PROFILE"],
                    )

    def test_scenario_4_business_context_reduces_need_clarification(self):
        """Scenario 4: business_context resolves omitted period (Case A) and revenue_tier facts (Case B)."""
        # Case A: default_period_start/end resolves period when omitted in question.
        expense_hit = _hit(1, "Chi phí tiếp khách có hóa đơn hợp pháp được trừ khi tính thuế TNDN.")
        scope_missing_period = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":"Vui lòng chọn kỳ tính thuế?"}'
        )
        gen_expense_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Chi phí tiếp khách có hóa đơn hợp pháp được trừ khi tính thuế TNDN [1].",
                },
                ensure_ascii=False,
            )
        )
        with (
            patch("app.modules.rag.query.router.llm_model", return_value=scope_missing_period) as mock_router_llm,
            patch("app.modules.rag.generation.generator.llm_model") as mock_gen_llm,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[expense_hit]),
        ):
            mock_router_llm.invoke.return_value = scope_missing_period
            mock_gen_llm.invoke.return_value = gen_expense_reply

            body_a, sse_a = self._post_both(
                {
                    "question": "Chi phí tiếp khách có được trừ thuế TNDN không?",
                    "business_context": {
                        "default_period_start": "2026-01-01",
                        "default_period_end": "2026-12-31",
                    },
                }
            )
        for result in (body_a, sse_a):
            self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED.value)
            self.assertEqual(result["period_start"], "2026-01-01")
            self.assertEqual(result["period_end"], "2026-12-31")
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["TRANSFER_TO_DRAFT"])

        # Case B: revenue_tier/business_sector turns NEED_CLARIFICATION into ANSWERED.
        rate_chunks = [
            _hit(1, _K1_GENERAL, clause="Khoản 1", score=0.4),
            _hit(2, _K2_UNDER_3B, clause="Khoản 2", score=0.9),
            _hit(3, _K3_3B_TO_50B, clause="Khoản 3", score=0.4),
        ]
        scope_2026 = SimpleNamespace(
            content='{"is_cit":true,"period_start":"2026-01-01","period_end":"2026-12-31","needs_clarification":false,"clarification_msg":null}'
        )
        gen_rate_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [2],
                    "conclusion": "Doanh nghiệp áp dụng thuế suất 15% cho doanh thu không quá 3 tỷ đồng; số thuế TNDN phải nộp là 75 triệu đồng [2].",
                },
                ensure_ascii=False,
            )
        )
        question_case_b = "Thu nhập tính thuế là 500 triệu thì số thuế TNDN phải nộp là bao nhiêu?"

        with (
            patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
            patch("app.modules.rag.generation.generator.llm_model") as mock_gen_llm,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=rate_chunks),
        ):
            mock_router_llm.invoke.return_value = scope_2026
            mock_gen_llm.invoke.return_value = gen_rate_reply

            without_ctx, sse_without_ctx = self._post_both(
                {"question": question_case_b, "user_tax_period": "2026"}
            )
            with_ctx, sse_with_ctx = self._post_both(
                {
                    "question": question_case_b,
                    "user_tax_period": "2026",
                    "business_context": {
                        "revenue_tier": "UNDER_3B",
                        "business_sector": "Dịch vụ phần mềm",
                    },
                }
            )

        for result in (without_ctx, sse_without_ctx):
            self.assertEqual(result["answer_status"], AnswerStatus.NEED_CLARIFICATION.value)
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["CONFIGURE_TAX_PROFILE"])

        for result in (with_ctx, sse_with_ctx):
            self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED.value)
            self.assertIn("75 triệu", result["answer"])
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["TRANSFER_TO_DRAFT"])

    def test_scenario_5_deterministic_suggested_actions_across_all_outcomes_and_streams(self):
        """Scenario 5: Verify suggested_actions for ANSWERED, NEED_CLARIFICATION, OUT_OF_SCOPE, and REJECTED."""
        # 1. OUT_OF_SCOPE (investment incentive & non-CIT) -> CONTACT_EXPERT
        for oos_question in (
            "Dự án đầu tư tại khu công nghệ cao có được ưu đãi miễn thuế 4 năm không?",
            "Mức giảm trừ gia cảnh thuế TNCN năm 2026 là bao nhiêu?",
        ):
            with self.subTest(oos_question=oos_question), patch(
                "app.modules.rag.query.router.invoke_chat_ollama", return_value=SimpleNamespace(content='{"is_cit":false,"period_start":null,"period_end":null,"needs_clarification":false}'),
            ):
                body, sse_result = self._post_both({"question": oos_question})
                for result in (body, sse_result):
                    self.assertEqual(result["scope_result"], ScopeResult.OUT_OF_SCOPE.value)
                    self.assertEqual(result["answer_status"], AnswerStatus.REJECTED.value)
                    self.assertEqual([a["type"] for a in result["suggested_actions"]], ["CONTACT_EXPERT"])
                    self.assertEqual(result["suggested_actions"][0]["metadata"], {"reason": "out_of_scope"})

        # 2. REJECTED due to insufficient knowledge (empty retrieval) -> CONTACT_EXPERT
        scope_2026 = SimpleNamespace(
            content='{"is_cit":true,"period_start":"2026-01-01","period_end":"2026-12-31","needs_clarification":false,"clarification_msg":null}'
        )
        with (
            patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[]),
        ):
            mock_router_llm.invoke.return_value = scope_2026
            body, sse_result = self._post_both(
                {"question": "Quy định TNDN về tài sản số năm 2026?", "user_tax_period": "2026"}
            )
        for result in (body, sse_result):
            self.assertEqual(result["scope_result"], ScopeResult.IN_SCOPE.value)
            self.assertEqual(result["answer_status"], AnswerStatus.REJECTED.value)
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["CONTACT_EXPERT"])
            self.assertEqual(
                result["suggested_actions"][0]["metadata"],
                {"reason": "insufficient_or_rejected"},
            )

        # 3. REJECTED due to unavailable explicit document -> CONTACT_EXPERT
        other_hit = _hit(1, _K1_GENERAL, doc="67/2025/QH15")
        with (
            patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[other_hit]),
            patch("app.modules.rag.retrieval.retriever._lookup_doc_metadata_for_ref", return_value=[]),
        ):
            mock_router_llm.invoke.return_value = scope_2026
            body, sse_result = self._post_both(
                {"question": "Theo Thông tư 999/2026/TT-BTC năm 2026 quy định gì?", "user_tax_period": "2026"}
            )
        for result in (body, sse_result):
            self.assertEqual(result["answer_status"], AnswerStatus.REJECTED.value)
            self.assertEqual([a["type"] for a in result["suggested_actions"]], ["CONTACT_EXPERT"])
            self.assertEqual(
                result["suggested_actions"][0]["metadata"],
                {"reason": "insufficient_or_rejected"},
            )


if __name__ == "__main__":
    unittest.main()
