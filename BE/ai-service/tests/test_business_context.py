from datetime import date
import json
from pathlib import Path
import sys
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
from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint  # noqa: E402
from app.modules.rag.query.tax_intent import query_intent
from app.schemas.ai_results import QueryIntent
from app.modules.rag.query.clarification import (  # noqa: E402
    detect_missing_case_clarification,
)
from app.modules.rag.retrieval.context_expander import (  # noqa: E402
    MAX_PROMPT_CHUNKS,
    ensure_applicable_rate_clause,
)
from app.modules.rag.generation.fallback import (  # noqa: E402
    QUOTE_FALLBACK_MIN_RERANK_SCORE,
    _quote_top_source,
)
from app.modules.rag.generation.generator import GroundedGenerator  # noqa: E402
from app.modules.rag.retrieval.reranker import set_rerank_score  # noqa: E402
from app.modules.rag.query.router import ScopeRouter  # noqa: E402
from app.schemas.chat_dto import BusinessContext, ChatQueryRequest  # noqa: E402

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
_REDUCTION_TEXT = (
    "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp đối với doanh nghiệp có tổng doanh thu năm không quá 10 tỷ đồng."
)


def _hit(
    hit_id: int,
    text: str,
    *,
    doc: str = "67/2025/QH15",
    article: str = "Điều 10",
    clause: str | None = None,
    score: float = 0.85,
):
    hit = SimpleNamespace(
        id=hit_id,
        score=score,
        payload={
            "legal_source_id": f"src-{hit_id}",
            "document_number": doc,
            "document_title": "Luật Thuế thu nhập doanh nghiệp",
            "article": article,
            "clause": clause or f"Khoản {hit_id}",
            "point": None,
            "effective_from": "2025-10-01T00:00:00Z",
            "effective_to": None,
            "text_content": text,
        },
    )
    set_rerank_score(hit, score)
    return hit


class BusinessContextSchemaTests(unittest.TestCase):
    """Schema backward compatibility, normalization, and validation for BusinessContext."""

    def test_chat_query_request_is_backward_compatible_when_business_context_omitted_or_null(self):
        omitted = ChatQueryRequest(question="Thuế suất TNDN phổ thông?")
        self.assertIsNone(omitted.business_context)

        explicit_null = ChatQueryRequest(
            question="Thuế suất TNDN phổ thông?",
            business_context=None,
        )
        self.assertIsNone(explicit_null.business_context)

    def test_business_context_accepts_partial_fields_and_normalizes_whitespace_and_tier_case(self):
        ctx = BusinessContext(
            default_period_start=" 2025-01-01 ",
            default_period_end="   ",
            revenue_tier=" under_3b ",
            business_sector="  Software services  ",
        )
        self.assertEqual(ctx.default_period_start, "2025-01-01")
        self.assertIsNone(ctx.default_period_end)
        self.assertEqual(ctx.revenue_tier, "UNDER_3B")
        self.assertEqual(ctx.business_sector, "Software services")

        only_tier = BusinessContext(revenue_tier="from_3b_to_50b")
        self.assertEqual(only_tier.revenue_tier, "FROM_3B_TO_50B")
        self.assertIsNone(only_tier.default_period_start)

        blank_tier = BusinessContext(revenue_tier="  ", business_sector="  ")
        self.assertIsNone(blank_tier.revenue_tier)
        self.assertIsNone(blank_tier.business_sector)

    def test_business_context_rejects_inverted_period_invalid_date_and_invalid_tier(self):
        with self.assertRaises(ValidationError):
            BusinessContext(
                default_period_start="2025-12-31",
                default_period_end="2025-01-01",
            )

        with self.assertRaises(ValidationError):
            BusinessContext(
                default_period_start="01/01/2025",
                default_period_end="2025-12-31",
            )

        with self.assertRaises(ValidationError):
            BusinessContext(revenue_tier="MICRO")


class BusinessContextPeriodPrecedenceTests(unittest.TestCase):
    """Default period fallback and precedence in ScopeRouter and chat routes."""

    def test_default_period_fallback_resolves_when_question_and_user_period_are_absent(self):
        llm_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":null}'
        )
        with patch("app.modules.rag.query.router.llm_model") as mock_llm:
            mock_llm.invoke.return_value = llm_reply
            result = ScopeRouter.analyze(
                "Chi phí tiếp khách có được trừ thuế TNDN không?",
                user_tax_period=None,
                default_tax_period="2025-01-01..2025-12-31",
            )

        self.assertTrue(result.is_cit)
        self.assertFalse(result.needs_clarification)
        self.assertTrue(result.used_default_period)
        self.assertEqual(result.period_start, date(2025, 1, 1))
        self.assertEqual(result.period_end, date(2025, 12, 31))

    def test_explicit_question_period_beats_default_without_conflict_and_user_period_beats_default(self):
        llm_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":null}'
        )
        with patch("app.modules.rag.query.router.llm_model") as mock_llm:
            mock_llm.invoke.return_value = llm_reply
            question_wins = ScopeRouter.analyze(
                "Thuế suất thuế TNDN năm 2024 là bao nhiêu?",
                user_tax_period=None,
                default_tax_period="2025-01-01..2025-12-31",
            )
            explicit_wins = ScopeRouter.analyze(
                "Chi phí tiếp khách có được trừ thuế TNDN không?",
                user_tax_period="2026-01-01..2026-12-31",
                default_tax_period="2025-01-01..2025-12-31",
            )
            clarify_wins = ScopeRouter.analyze(
                "Chi phí tiếp khách có được trừ thuế TNDN?\nClarification: 2024",
                user_tax_period="2026-01-01..2026-12-31",
                default_tax_period="2025-01-01..2025-12-31",
            )

        self.assertFalse(question_wins.needs_clarification)
        self.assertFalse(question_wins.used_default_period)
        self.assertEqual(question_wins.period_start, date(2024, 1, 1))
        self.assertEqual(question_wins.period_end, date(2024, 12, 31))

        self.assertFalse(explicit_wins.needs_clarification)
        self.assertFalse(explicit_wins.used_default_period)
        self.assertEqual(explicit_wins.period_start, date(2026, 1, 1))
        self.assertEqual(explicit_wins.period_end, date(2026, 12, 31))

        self.assertFalse(clarify_wins.needs_clarification)
        self.assertFalse(clarify_wins.used_default_period)
        self.assertEqual(clarify_wins.period_start, date(2024, 1, 1))
        self.assertEqual(clarify_wins.period_end, date(2024, 12, 31))

    def test_out_of_scope_question_still_rejected_with_business_context(self):
        with patch("app.modules.rag.query.router.llm_model") as mock_llm:
            mock_llm.invoke.return_value = SimpleNamespace(content='{"is_cit":false,"period_start":null,"period_end":null,"needs_clarification":false}')
            result = ScopeRouter.analyze(
                "Thuế TNCN năm 2025 tính thế nào?",
                user_tax_period=None,
                default_tax_period="2025-01-01..2025-12-31",
            )

        self.assertFalse(result.is_cit)
        mock_llm.invoke.assert_called_once()


class BusinessContextClarificationAndRateTests(unittest.TestCase):
    def test_unqualified_income_requires_a_label_before_calculation(self):
        question = "doanh nghiệp tôi thu nhập 11ty thì phải nộp bao nhiêu tiền thuế"
        from app.modules.rag.query.cit_conversation import Turn, replay
        from app.modules.rag.generation.cit_answer import answer_cit_case
        first = Turn(action="new", labels=["unknown"])
        self.assertIn("11 tỷ đồng", replay([question], [first]).missing())
        for answer, action, labels, expected in (
            ("đó là thu nhập tính thuế, thuế suất áp dụng 17%", "taxable", [], "1,87 tỷ đồng"),
            ("doanh thu, chi phí được trừ 6 tỷ, thuế suất là 17%", "revenue", ["expenses"], "850 triệu đồng"),
            ("thu nhập tính thuế 10 tỷ, thuế suất 17%", "taxable", ["taxable"], "1,7 tỷ đồng"),
        ):
            case = replay([question, answer], [first, Turn(action=action, labels=labels)])
            self.assertIsNone(case.missing())
            self.assertIn(expected, answer_cit_case(case, [], "2026")["answer"])

    def test_explicit_rate_with_no_other_income(self):
        question = (
            "Năm 2026, doanh nghiệp có doanh thu 10 tỷ đồng, chi phí được trừ 6 tỷ đồng, "
            "thuế suất áp dụng 17%, không có thu nhập khác và lỗ kết chuyển. "
            "Tính thuế TNDN phải nộp và giải thích từng bước."
        )
        hint = compute_chat_cit_hint(question, [])
        self.assertEqual(hint.expected_tax_label, "680 triệu đồng")
        self.assertIn("4 tỷ đồng", hint.prompt_block)
        self.assertIn("680", hint.authorized_numbers)
        with (
            patch.object(settings, "CALC_TOOL_CALLING_ENABLED", True),
            patch("app.modules.rag.generation.generator.dispatch_tax_tools") as dispatch,
            patch("app.modules.rag.generation.generator.llm_model") as llm,
        ):
            llm.invoke.return_value = SimpleNamespace(content=json.dumps({
                "answerable": True,
                "used_sources": [1],
                "conclusion": "Với thuế suất 17%, thuế TNDN phải nộp là 680 triệu đồng [1].",
            }))
            result = GroundedGenerator.generate_answer(
                question, [_hit(3, _K3_3B_TO_50B, clause="Khoản 3")], "2026-01-01 đến 2026-12-31",
            )
        dispatch.assert_not_called()
        self.assertEqual(result["answer_status"], "ANSWERED")
        self.assertIn("680 triệu đồng", result["answer"])
        self.assertIn("10 tỷ đồng - 6 tỷ đồng = 4 tỷ đồng", result["answer"])
        self.assertIn("4 tỷ đồng × 17% = 680 triệu đồng", result["answer"])
        self.assertTrue(compute_chat_cit_hint(
            question.replace("không có thu nhập khác", "có thu nhập khác 1 tỷ"), []
        ).formula_only)

    """NEED_CLARIFICATION reduction, rate clause fallback, calculator, and assumption surfacing."""

    def setUp(self):
        self.k1 = _hit(1, _K1_GENERAL, score=0.2)
        self.k2 = _hit(2, _K2_UNDER_3B, score=0.2)
        self.k3 = _hit(3, _K3_3B_TO_50B, score=0.2)
        self.rate_chunks = [self.k1, self.k2, self.k3]

    def test_revenue_tier_reduces_unnecessary_clarification_for_income_and_own_case_rate_questions(self):
        q_income = "Thu nhập tính thuế là 500 triệu thì số thuế TNDN phải nộp là bao nhiêu?"
        self.assertIsNotNone(detect_missing_case_clarification(q_income, self.rate_chunks))
        self.assertIsNone(
            detect_missing_case_clarification(
                q_income,
                self.rate_chunks,
                business_context=BusinessContext(revenue_tier="UNDER_3B"),
            )
        )

        q_own_rate = "Công ty tôi áp dụng thuế suất TNDN bao nhiêu?"
        intent = QueryIntent(goal="rate", missing="revenue", tax_item="none", treatment="none", employee=False)
        with query_intent(q_own_rate, intent):
            self.assertIsNotNone(detect_missing_case_clarification(q_own_rate, self.rate_chunks))
            self.assertIsNotNone(
                detect_missing_case_clarification(
                    q_own_rate,
                    self.rate_chunks,
                    business_context=BusinessContext(revenue_tier="FROM_3B_TO_50B"),
                )
            )

    def test_business_sector_reduces_missing_sector_and_short_incentive_clarification(self):
        q_deemed = (
            "Doanh thu 2 tỷ nhưng không xác định được chi phí thì số thuế TNDN phải nộp là bao nhiêu?"
        )
        self.assertIsNotNone(detect_missing_case_clarification(q_deemed, self.rate_chunks))
        self.assertIsNone(
            detect_missing_case_clarification(
                q_deemed,
                self.rate_chunks,
                business_context=BusinessContext(business_sector="Dịch vụ phần mềm"),
            )
        )

        q_incentive = "Công ty tôi có được giảm thuế TNDN không?"
        intent = QueryIntent(goal="other", missing="incentive", tax_item="none", treatment="none", employee=False)
        with query_intent(q_incentive, intent):
            self.assertIn("ngành nghề", detect_missing_case_clarification(q_incentive, self.rate_chunks))
            note = detect_missing_case_clarification(
                q_incentive, self.rate_chunks, business_context=BusinessContext(business_sector="Sản xuất")
            )
            self.assertNotIn("ngành nghề", note)
            self.assertIn("doanh thu", note)

    def test_transaction_specific_missing_facts_still_trigger_clarification(self):
        rich_ctx = BusinessContext(
            default_period_start="2026-01-01",
            default_period_end="2026-12-31",
            revenue_tier="UNDER_3B",
            business_sector="Dịch vụ",
        )
        for missing, question in (
            ("expense", "Khoản chi này của công ty tôi có được trừ không?"),
            ("loss", "Công ty tôi bị lỗ năm trước có được chuyển sang năm nay không?"),
            ("base", "Công ty tôi năm nay tính thuế TNDN phải nộp bao nhiêu?"),
        ):
            intent = QueryIntent(goal="other", missing=missing, tax_item="none", treatment="none", employee=False)
            with self.subTest(question=question), query_intent(question, intent):
                self.assertIsNotNone(detect_missing_case_clarification(question, self.rate_chunks, rich_ctx))

    def test_ensure_applicable_rate_clause_uses_revenue_tier_unless_general_rate_asked(self):
        others = [
            _hit(10 + i, _REDUCTION_TEXT, doc="398/2026/NĐ-CP", article="Điều 3", score=0.9 - i / 10)
            for i in range(MAX_PROMPT_CHUNKS)
        ]
        pool = others + self.rate_chunks

        q_payable = "Thu nhập tính thuế 300 triệu thì phải nộp bao nhiêu thuế TNDN?"
        selected_under_3b = ensure_applicable_rate_clause(
            q_payable, others, pool, revenue_tier="UNDER_3B"
        )
        self.assertIn(2, [h.id for h in selected_under_3b])

        selected_3b_50b = ensure_applicable_rate_clause(
            q_payable, others, pool, revenue_tier="FROM_3B_TO_50B"
        )
        # The UI includes the lower endpoint, so no single rate can be promoted.
        self.assertEqual(others, selected_3b_50b)

        q_general = "Thuế suất TNDN phổ thông là bao nhiêu?"
        selected_general = ensure_applicable_rate_clause(
            q_general, others, pool, revenue_tier="UNDER_3B"
        )
        self.assertIn(1, [h.id for h in selected_general])
        self.assertNotIn(2, [h.id for h in selected_general])

    def test_compute_chat_cit_hint_uses_verified_band_without_fabricating_revenue(self):
        hint = compute_chat_cit_hint(
            "Thu nhập tính thuế 500 triệu thì số thuế TNDN phải nộp là bao nhiêu?",
            self.rate_chunks,
            revenue_tier="UNDER_3B",
        )
        self.assertIsNotNone(hint)
        self.assertFalse(hint.formula_only)
        self.assertIn("15%", hint.prompt_block)
        self.assertIn("75 triệu", hint.prompt_block)

    def test_generator_surfaces_applied_assumptions_and_does_not_override_general_rate(self):
        ctx = BusinessContext(
            default_period_start="2026-01-01",
            default_period_end="2026-12-31",
            revenue_tier="UNDER_3B",
            business_sector="Dịch vụ phần mềm",
        )

        # Case-specific question: applies default period, revenue_tier, and business_sector.
        case_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [2],
                    "conclusion": "Doanh nghiệp áp dụng thuế suất 15% cho doanh thu không quá 3 tỷ đồng; số thuế TNDN phải nộp là 75 triệu đồng [2].",
                },
                ensure_ascii=False,
            )
        )
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.return_value = case_reply
            res = GroundedGenerator.generate_answer(
                "Thu nhập tính thuế 500 triệu thì số thuế TNDN phải nộp là bao nhiêu?",
                self.rate_chunks,
                "2026-01-01 đến 2026-12-31",
                business_context=ctx,
                used_default_period=True,
            )

        self.assertEqual(res["answer_status"], "ANSWERED")
        facts_section = res["answer"].split("Căn cứ:", 1)[0]
        self.assertIn("Giả định áp dụng từ hồ sơ doanh nghiệp:", facts_section)
        self.assertIn("kỳ tính thuế mặc định 2026-01-01 đến 2026-12-31", facts_section)
        self.assertIn("quy mô doanh thu dưới 3 tỷ đồng/năm", facts_section)
        self.assertIn("ngành nghề Dịch vụ phần mềm", facts_section)

        # General statutory rate question: must NOT surface revenue_tier as an applied assumption.
        general_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Thuế suất thuế TNDN phổ thông là 20% [1].",
                },
                ensure_ascii=False,
            )
        )
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.return_value = general_reply
            general_res = GroundedGenerator.generate_answer(
                "Thuế suất TNDN phổ thông là bao nhiêu?",
                self.rate_chunks,
                "2026-01-01 đến 2026-12-31",
                business_context=ctx,
                used_default_period=False,
            )

        self.assertEqual(general_res["answer_status"], "ANSWERED")
        general_facts = general_res["answer"].split("Căn cứ:", 1)[0]
        self.assertNotIn("quy mô doanh thu", general_facts)
        self.assertIn("20% [1]", general_res["answer"])

    def test_quote_top_source_fallback_surfaces_applied_assumptions(self):
        high_score_hit = _hit(
            2,
            _K2_UNDER_3B,
            score=QUOTE_FALLBACK_MIN_RERANK_SCORE + 0.2,
        )
        quoted = _quote_top_source(
            "Thuế suất áp dụng cho doanh nghiệp của tôi là bao nhiêu?",
            [high_score_hit],
            "2026-01-01 đến 2026-12-31",
            "not_answerable",
            applied_assumptions=["quy mô doanh thu dưới 3 tỷ đồng/năm (không quá 3 tỷ đồng)"],
        )

        self.assertIsNotNone(quoted)
        self.assertEqual(quoted["answer_status"], "ANSWERED")
        facts_section = quoted["answer"].split("Căn cứ:", 1)[0]
        self.assertIn("Giả định áp dụng từ hồ sơ doanh nghiệp:", facts_section)
        self.assertIn("quy mô doanh thu dưới 3 tỷ đồng/năm", facts_section)


class BusinessContextEndpointTests(unittest.TestCase):
    """End-to-end /chat/query and /chat/query/stream wiring with business_context."""

    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        settings.INTERNAL_API_KEY = ""
        self._qdrant_patch = patch("app.main.init_qdrant")
        self._qdrant_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        self._qdrant_patch.stop()

    def test_chat_query_and_stream_apply_default_period_and_revenue_tier(self):
        scope_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":null}'
        )
        gen_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Thuế suất áp dụng là 15% đối với doanh thu không quá 3 tỷ đồng; số thuế TNDN phải nộp là 75 triệu đồng [1].",
                },
                ensure_ascii=False,
            )
        )
        k2 = _hit(1, _K2_UNDER_3B, clause="Khoản 2", score=0.9)

        payload = {
            "question": "Thu nhập tính thuế 500 triệu thì số thuế TNDN phải nộp là bao nhiêu?",
            "business_context": {
                "default_period_start": "2026-01-01",
                "default_period_end": "2026-12-31",
                "revenue_tier": "UNDER_3B",
                "business_sector": "Dịch vụ phần mềm",
            },
        }

        with (
            patch.object(GroundedGenerator, "generate_answer", wraps=GroundedGenerator.generate_answer) as generate,
            patch("app.modules.rag.query.router.llm_model") as mock_router_llm,
            patch("app.modules.rag.generation.generator.llm_model") as mock_gen_llm,
            patch(
                "app.api.routes.TemporalRetriever.retrieve_for_chat",
                return_value=[k2],
            ) as mock_retrieve,
        ):
            mock_router_llm.invoke.return_value = scope_reply
            mock_gen_llm.invoke.return_value = gen_reply

            resp = self.client.post("/api/v1/chat/query", json=payload)
            self.assertEqual(resp.status_code, 200)
            body = resp.json()
            self.assertEqual(body["scope_result"], "IN_SCOPE")
            self.assertEqual(body["answer_status"], "ANSWERED")
            self.assertEqual(body["period_start"], "2026-01-01")
            self.assertEqual(body["period_end"], "2026-12-31")
            self.assertIn("Giả định áp dụng từ hồ sơ doanh nghiệp:", body["answer"])
            self.assertEqual(mock_retrieve.call_args.kwargs["revenue_tier"], "UNDER_3B")

            stream_resp = self.client.post("/api/v1/chat/query/stream", json=payload)
            self.assertEqual(stream_resp.status_code, 200)
            self.assertIn("event: result", stream_resp.text)
            self.assertIn("2026-01-01", stream_resp.text)
            self.assertIn("Giả định áp dụng từ hồ sơ doanh nghiệp:", stream_resp.text)

            self.assertEqual(generate.call_count, 2)
            for call in generate.call_args_list:
                context = call.kwargs["business_context"]
                self.assertIsNone(context.business_sector)
                self.assertEqual(context.revenue_tier, "UNDER_3B")
                self.assertEqual(context.default_period_start, "2026-01-01")
                self.assertEqual(context.default_period_end, "2026-12-31")


if __name__ == "__main__":
    unittest.main()
