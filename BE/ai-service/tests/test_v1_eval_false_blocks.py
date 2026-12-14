"""Regression tests for answers blocked by mistake in the v1.0 eval run of 28/11 (TS-03, TS-04, CP-14, task 23)."""

from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.modules.rag.guardrails import (  # noqa: E402
    _same_lead_word,
    backfill_sources_for_figures,
    find_ungrounded_numbers,
    mismatched_bracket_rate,
)

PERIOD = "2026-01-01 đến 2026-12-31"
STANDARD = "Thuế suất thuế thu nhập doanh nghiệp là 20%, trừ trường hợp quy định tại khoản 2, khoản 3 Điều này."
SME_15 = "Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng."
SME_17 = "Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng đến không quá 50 tỷ đồng."
RATE_CHUNKS_TEXT = (STANDARD, SME_15, SME_17)


def _hit(text: str, doc: str = "67/2025/QH15"):
    return SimpleNamespace(id=0, score=0.8, payload={"text_content": text, "document_number": doc})


class SentenceEndPeriodBackfillTests(unittest.TestCase):
    """TS-04: "là 20%." cited the 17% clause; the trailing period stopped the 20% clause from being backfilled."""

    def test_figure_before_sentence_end_period_is_backfilled(self):
        sme_17, standard = _hit(SME_17), _hit(STANDARD)
        used = backfill_sources_for_figures(
            "Doanh nghiệp có doanh thu năm 60 tỷ đồng thì thuế suất TNDN là bao nhiêu?",
            "Thuế suất TNDN là 20%.",
            [sme_17],
            [sme_17, _hit(SME_15), standard],
            period_str=PERIOD,
        )
        self.assertIsNotNone(used)
        self.assertTrue(any(hit is standard for hit in used))

    def test_longer_decimal_number_is_still_not_matched(self):
        # "là 20.5%" must not be treated as the clause's "là 20%".
        self.assertFalse(_same_lead_word("Thuế suất là 20.5%.", _hit("Thuế suất là 20"), "20"))
        self.assertFalse(_same_lead_word("Thuế suất là 20,5%.", _hit("Thuế suất là 20"), "20"))


class RevenueRangeBracketTests(unittest.TestCase):
    """TS-03: a question naming the whole 3–50 billion bracket was read as revenue = 3 billion (15%)."""

    def test_question_with_revenue_range_is_not_forced_to_lower_bound(self):
        note = mismatched_bracket_rate(
            "Doanh nghiệp có tổng doanh thu năm từ trên 3 tỷ đến không quá 50 tỷ đồng "
            "áp dụng thuế suất TNDN bao nhiêu trong năm 2026?",
            "Doanh nghiệp có tổng doanh thu năm từ trên 3 tỷ đến không quá 50 tỷ đồng áp dụng thuế suất 17% [1, 2].",
            [_hit(text) for text in RATE_CHUNKS_TEXT],
        )
        self.assertIsNone(note)

    def test_single_revenue_figure_is_still_checked(self):
        note = mismatched_bracket_rate(
            "Doanh nghiệp có doanh thu năm 60 tỷ đồng thì thuế suất TNDN là bao nhiêu?",
            "Thuế suất TNDN là 17% [1].",
            [_hit(text) for text in RATE_CHUNKS_TEXT],
        )
        self.assertIsNotNone(note)
        self.assertIn("20%", note)


class QuestionFigureInWrongAnswerTests(unittest.TestCase):
    """CP-14: the blocked answer ("được trừ toàn bộ lãi suất 30%/năm") was wrong, so the block must stay."""

    def test_question_rate_repeated_in_affirmative_conclusion_is_still_flagged(self):
        flagged = find_ungrounded_numbers(
            "Công ty vay tiền của cá nhân (không phải ngân hàng), lãi suất 30%/năm. Có được trừ toàn bộ lãi không?",
            "Công ty có thể được trừ toàn bộ lãi suất 30%/năm khi xác định chi phí [1].",
            [_hit("Chi phí lãi vay được trừ khi có hợp đồng vay và chứng từ thanh toán.", doc="20/2026/TT-BTC")],
            PERIOD,
        )
        self.assertIn("30%", flagged)


class OllamaSeedTests(unittest.TestCase):
    """Task 23: TS-01 flipped between 17% and 20% on the same container because no seed was set."""

    def test_llm_calls_carry_a_fixed_seed(self):
        from app.core.models import llm_model

        self.assertEqual(llm_model.kwargs.get("seed"), settings.OLLAMA_SEED)


class Qwen3CompatibilityTests(unittest.TestCase):
    def test_apply_model_prompt_suffix_only_adds_no_think_for_qwen3(self):
        from unittest.mock import patch

        from app.core.models import apply_model_prompt_suffix

        with patch("app.core.models.settings.LLM_MODEL", "qwen2.5:7b"):
            self.assertEqual(apply_model_prompt_suffix("hello"), "hello")

        with patch("app.core.models.settings.LLM_MODEL", "qwen3:8b"):
            suffixed = apply_model_prompt_suffix("hello")
            self.assertEqual(suffixed, "hello\n/no_think")
            self.assertEqual(apply_model_prompt_suffix(suffixed), "hello\n/no_think")

    def test_configured_chat_ollama_sets_think_false_only_for_qwen3(self):
        from app.core.models import _ConfiguredChatOllama

        qwen3_client = _ConfiguredChatOllama(model="qwen3:8b", base_url="http://localhost:11434")
        self.assertIs(qwen3_client._default_params.get("think"), False)

        qwen25_client = _ConfiguredChatOllama(model="qwen2.5:7b", base_url="http://localhost:11434")
        self.assertNotIn("think", qwen25_client._default_params)

    def test_prompt_builders_append_no_think_for_qwen3(self):
        from unittest.mock import patch

        from app.modules.drafting.prompts import build_draft_prompt
        from app.modules.rag.generation.prompts import build_grounded_answer_prompt, build_scope_prompt

        with patch("app.core.models.settings.LLM_MODEL", "qwen3:8b"):
            self.assertTrue(build_scope_prompt("Thuế suất 2026?").endswith("\n/no_think"))
            self.assertTrue(
                build_grounded_answer_prompt("Q", "Context", "2026").endswith("\n/no_think")
            )
            self.assertTrue(build_draft_prompt({"a": 1}, {"b": 2}, "Căn cứ").endswith("\n/no_think"))
            self.assertTrue(build_draft_prompt({"a": 1}, {"b": 2}, "").endswith("\n/no_think"))

    def test_think_blocks_are_stripped_before_parsing(self):
        from pydantic import BaseModel

        from app.core.ai_response import parse_ai_response
        from app.modules.rag.generation.generator import _parse_model_answer

        class _Sample(BaseModel):
            ok: bool

        parsed = parse_ai_response('<think>\nreasoning\n</think>\n{"ok": true}', _Sample)
        self.assertTrue(parsed.ok)

        rag_parsed = _parse_model_answer(
            '<think>internal</think>\n{"answerable": true, "used_sources": [1], "conclusion": "Đúng [1]."}'
        )
        self.assertIsNotNone(rag_parsed)
        self.assertTrue(rag_parsed.answerable)
        self.assertEqual(rag_parsed.conclusion, "Đúng [1].")


class GeneralRetrievalAndGuardrailRulesTests(unittest.TestCase):
    """General rules tested with synthetic examples outside the 91-case eval set."""

    def test_tax_payable_with_prior_loss_does_not_ask_for_loss_year(self):
        from app.modules.rag.calculation.formula_calculator import detect_missing_formula_facts

        hits = [_hit("Doanh nghiệp được chuyển lỗ liên tục không quá 05 năm.", doc="67/2025/QH15")]
        q = "Doanh thu 4 tỷ, thu nhập chịu thuế 700 triệu, lỗ năm trước chuyển sang 150 triệu. Thuế TNDN phải nộp là bao nhiêu?"
        self.assertIsNone(detect_missing_formula_facts(q, hits))

    def test_non_deductible_exception_clause_is_not_flagged_as_prohibited(self):
        from app.modules.rag.guardrails import contradicts_non_deductible_rule

        hits = [
            _hit(
                "Chi khấu hao không được trừ: - Máy móc ngừng hoạt động. "
                "Trừ trường hợp máy móc tạm thời dừng để bảo trì dưới 06 tháng thì trong thời gian tạm dừng vẫn được tính vào chi phí được trừ.",
                doc="320/2025/NĐ-CP",
            )
        ]
        q = "Máy móc tạm thời dừng để bảo trì 03 tháng có được tính vào chi phí được trừ không?"
        self.assertIsNone(
            contradicts_non_deductible_rule(q, "Được tính vào chi phí được trừ theo quy định [1].", hits)
        )

    def test_missing_named_document_does_not_force_retry_when_not_answerable(self):
        from unittest.mock import MagicMock, patch

        from app.modules.rag.generation.generator import GroundedGenerator
        from app.schemas.statuses import AnswerStatus

        hits = [_hit("Chi phí quảng cáo hợp lý được trừ theo quy định.", doc="320/2025/NĐ-CP")]
        reply = MagicMock(content='{"answerable": false, "used_sources": [], "conclusion": ""}')
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.return_value = reply
            outcome = GroundedGenerator.generate_answer(
                "Công văn số 999/2030/TCT hướng dẫn về chi phí quảng cáo quy định thế nào?",
                hits,
                PERIOD,
            )
        self.assertEqual(outcome["answer_status"], AnswerStatus.REJECTED)
        self.assertEqual(mock_llm.invoke.call_count, 1)

    def test_form_code_clause_is_included_in_rerank_shortlist(self):
        from app.modules.rag.retrieval.reranker import _rerank_hits

        hits = [
            _hit(f"Nội dung chung số {i} về kê khai thuế TNDN.", doc="89/2026/TT-BTC")
            for i in range(15)
        ]
        target = _hit(
            "Thông tư 89/2026/TT-BTC — Phụ lục I — Mẫu số 09-4/TNDN — Bảng kê mẫu giả định.",
            doc="89/2026/TT-BTC",
        )
        target.payload["article"] = "Phụ lục I"
        target.payload["clause"] = "Mẫu số 09-4/TNDN"
        hits.append(target)

        ranked = _rerank_hits(
            "Khi nào lập phụ lục 09-4/TNDN?",
            hits,
            limit=5,
            use_cross_encoder=False,
        )
        self.assertIn("Mẫu số 09-4/TNDN", [h.payload.get("clause") for h in ranked])

    def test_chat_and_draft_llm_use_separate_token_budgets(self):
        from app.core.models import draft_llm_model, llm_model

        self.assertEqual(llm_model.bound.num_predict, settings.OLLAMA_NUM_PREDICT)
        self.assertEqual(draft_llm_model.bound.num_predict, settings.OLLAMA_DRAFT_NUM_PREDICT)
        self.assertGreater(settings.OLLAMA_DRAFT_NUM_PREDICT, settings.OLLAMA_NUM_PREDICT)
        self.assertGreater(settings.DRAFT_REQUEST_TIMEOUT_SECONDS, settings.REQUEST_TIMEOUT_SECONDS)


if __name__ == "__main__":
    unittest.main()
