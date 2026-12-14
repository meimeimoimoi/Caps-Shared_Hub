"""Conclusion polarity, quoting a strong source instead of refusing, and the prompt chunk cap.

Every law, document number and figure below is invented for these tests; none comes from the
91-question evaluation set.
"""

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.modules.rag.retrieval import retriever as retriever_mod  # noqa: E402
from app.modules.rag.retrieval.context_expander import (  # noqa: E402
    EXPANSION_MIN_RERANK_SCORE,
    MAX_PROMPT_CHUNKS,
    select_prompt_chunks,
)
from app.modules.rag.generation.generator import QUOTE_FALLBACK_MIN_RERANK_SCORE, GroundedGenerator  # noqa: E402
from app.modules.rag.guardrails import reversed_conclusion_polarity  # noqa: E402
from app.modules.rag.retrieval.reranker import RERANK_SCORE_KEY, _rerank_hits, rerank_score  # noqa: E402
from app.schemas.answers import UNSUPPORTED_QUESTION_ANSWER  # noqa: E402
from app.schemas.statuses import AnswerStatus  # noqa: E402

PERIOD = "2031-01-01 đến 2031-12-31"


def _hit(text, doc="41/2031/NĐ-CP", hit_id=None, score=0.7, rerank=None):
    payload = {"text_content": text, "document_number": doc, "article": "Điều 7", "clause": "Khoản 2", "point": ""}
    if rerank is not None:
        payload[RERANK_SCORE_KEY] = rerank
    return SimpleNamespace(id=hit_id, score=score, payload=payload)


def _reply(answerable, conclusion="", used=(1,)):
    return SimpleNamespace(
        content=json.dumps(
            {"answerable": answerable, "used_sources": list(used), "conclusion": conclusion}, ensure_ascii=False
        )
    )


SPONSOR = "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác không được trừ khi xác định thu nhập chịu thuế."
TRIAL = "Thu nhập từ bán sản phẩm sản xuất thử trong thời gian chạy thử máy móc được miễn thuế."
DISSOLVED = "Doanh nghiệp giải thể trong năm không phải nộp tờ khai quyết toán bổ sung."
OVERSEAS_LOSS = "Lỗ từ hoạt động đầu tư ra nước ngoài không được chuyển bù trừ với thu nhập phát sinh trong nước."


class ConclusionPolarityTests(unittest.TestCase):
    def test_reversed_deductibility_is_flagged(self):
        note = reversed_conclusion_polarity(
            "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác được trừ [1].", [_hit(SPONSOR)]
        )
        self.assertIsNotNone(note)
        self.assertIn("không được trừ", note)

    def test_correct_deductibility_is_not_flagged(self):
        self.assertIsNone(
            reversed_conclusion_polarity(
                "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác không được trừ [1].", [_hit(SPONSOR)]
            )
        )

    def test_reversed_exemption_is_flagged_and_correct_one_is_not(self):
        self.assertIsNotNone(
            reversed_conclusion_polarity("Thu nhập từ bán sản phẩm sản xuất thử không được miễn thuế [1].", [_hit(TRIAL)])
        )
        self.assertIsNone(
            reversed_conclusion_polarity("Thu nhập từ bán sản phẩm sản xuất thử được miễn thuế [1].", [_hit(TRIAL)])
        )

    def test_reversed_filing_duty_is_flagged(self):
        self.assertIsNotNone(
            reversed_conclusion_polarity("Doanh nghiệp giải thể phải nộp tờ khai quyết toán bổ sung [1].", [_hit(DISSOLVED)])
        )

    def test_payable_amount_noun_is_not_an_obligation(self):
        conclusion = "Doanh nghiệp giải thể không phải nộp tờ khai quyết toán bổ sung; số thuế phải nộp đã kê khai trước đó [1]."
        self.assertIsNone(reversed_conclusion_polarity(conclusion, [_hit(DISSOLVED)]))

    def test_reversed_loss_transfer_is_flagged(self):
        self.assertIsNotNone(
            reversed_conclusion_polarity(
                "Lỗ đầu tư ra nước ngoài được chuyển bù trừ với thu nhập trong nước [1].", [_hit(OVERSEAS_LOSS)]
            )
        )

    def test_law_stating_both_directions_is_not_checked(self):
        law = _hit(
            "Chi trang trí văn phòng làm việc có hóa đơn hợp pháp được trừ. "
            "Chi trang trí nhà riêng của giám đốc không được trừ."
        )
        self.assertIsNone(reversed_conclusion_polarity("Chi trang trí nhà riêng của giám đốc được trừ [1].", [law]))

    def test_conditioned_answer_is_not_a_plain_reversal(self):
        law = _hit("Khoản chi mua hàng bằng tiền mặt từ 8 triệu đồng trở lên không được trừ.")
        self.assertIsNone(
            reversed_conclusion_polarity("Khoản chi này chỉ được trừ nếu có chứng từ chuyển khoản [1].", [law])
        )

    def test_conditional_law_allows_either_direction(self):
        law = _hit("Chi thuê chuyên gia nước ngoài chỉ được trừ khi có hợp đồng và chứng từ chuyển tiền.")
        self.assertIsNone(
            reversed_conclusion_polarity("Khoản chi thuê chuyên gia không có hợp đồng nên không được trừ [1].", [law])
        )

    def test_article_title_with_both_sides_does_not_disable_the_check(self):
        law = _hit(
            "Luật 50/2031/QH16 — Điều 7. Các khoản chi được trừ và không được trừ — Khoản 2\n" + SPONSOR, doc="50/2031/QH16"
        )
        self.assertIsNotNone(
            reversed_conclusion_polarity("Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác được trừ [1].", [law])
        )

    def test_generator_asks_again_and_accepts_the_corrected_answer(self):
        question = "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác có được trừ không?"
        wrong = _reply(True, "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác được trừ [1].")
        right = _reply(True, "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác không được trừ [1].")
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [wrong, right]
            result = GroundedGenerator.generate_answer(question, [_hit(SPONSOR)], PERIOD)
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn("không được trừ", result["answer"])
        self.assertEqual(mock_llm.invoke.call_count, 2)
        self.assertIn("ngược với đoạn căn cứ", mock_llm.invoke.call_args_list[1].args[0])


class QuoteFallbackTests(unittest.TestCase):
    QUESTION = "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác có được trừ không?"

    def _run(self, question, chunks, replies):
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = replies
            return GroundedGenerator.generate_answer(question, chunks, PERIOD)

    def test_strong_on_topic_source_is_quoted_instead_of_refusing(self):
        result = self._run(self.QUESTION, [_hit(SPONSOR, rerank=0.82)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn(SPONSOR, result["answer"])
        self.assertIn("[1]", result["answer"])
        self.assertEqual(len(result["citations"]), 1)

    def test_source_is_quoted_when_checks_keep_failing(self):
        wrong = _reply(True, "Chi tài trợ cho câu lạc bộ thể thao của doanh nghiệp khác được trừ [1].")
        result = self._run(self.QUESTION, [_hit(SPONSOR, rerank=0.75)], [wrong, wrong])
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn(SPONSOR, result["answer"])

    def test_weak_source_is_still_refused(self):
        weak = QUOTE_FALLBACK_MIN_RERANK_SCORE - 0.2
        result = self._run(self.QUESTION, [_hit(SPONSOR, rerank=weak)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
        self.assertEqual(result["answer"], UNSUPPORTED_QUESTION_ANSWER)

    def test_source_without_a_cross_encoder_score_is_refused(self):
        result = self._run(self.QUESTION, [_hit(SPONSOR)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)

    def test_off_topic_source_is_refused(self):
        question = "Chi phí thuê kho lạnh bảo quản nông sản có được trừ không?"
        result = self._run(question, [_hit(SPONSOR, rerank=0.9)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)

    def test_evasion_request_is_refused(self):
        question = "Làm sao lập hóa đơn khống chi tài trợ cho câu lạc bộ thể thao để được trừ?"
        result = self._run(question, [_hit(SPONSOR, rerank=0.9)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)

    def test_question_naming_a_document_not_retrieved_is_refused(self):
        question = "Theo Thông tư 99/2031/TT-BTC, chi tài trợ cho câu lạc bộ thể thao có được trừ không?"
        result = self._run(question, [_hit(SPONSOR, rerank=0.9)], [_reply(False, used=()), _reply(False, used=())])
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)


class _FakeScorer:
    def __init__(self, scores):
        self.scores = scores

    def score(self, query, passages):
        return None if self.scores is None else list(self.scores[: len(passages)])


class PromptChunkCapTests(unittest.TestCase):
    def _ranked(self, scores):
        return [_hit(f"Quy định số {i}.", hit_id=i, rerank=s) for i, s in enumerate(scores, start=1)]

    def test_at_most_five_chunks_and_weak_expansions_are_dropped(self):
        ranked = self._ranked([0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.4, 0.3])
        expansions = [_hit("Điểm liền kề.", hit_id=101), _hit("Bậc thuế suất khác.", hit_id=102)]
        scorer = _FakeScorer([0.82, EXPANSION_MIN_RERANK_SCORE - 0.1])
        picked = select_prompt_chunks("Câu hỏi?", ranked, expansions, scorer=scorer)
        self.assertEqual(len(picked), MAX_PROMPT_CHUNKS)
        self.assertEqual([h.id for h in picked], list(range(1, MAX_PROMPT_CHUNKS)) + [101])
        self.assertAlmostEqual(rerank_score(expansions[0]), 0.82)

    def test_short_context_keeps_every_strong_expansion(self):
        ranked = self._ranked([0.9, 0.7])
        expansions = [_hit("Khoản 1 cùng điều.", hit_id=201)]
        picked = select_prompt_chunks("Câu hỏi?", ranked, expansions, scorer=_FakeScorer([0.6]))
        self.assertEqual([h.id for h in picked], [1, 2, 201])

    def test_without_cross_encoder_ranked_hits_come_first(self):
        ranked = [_hit(f"Quy định số {i}.", hit_id=i) for i in range(1, MAX_PROMPT_CHUNKS)]
        expansions = [_hit("A.", hit_id=301), _hit("B.", hit_id=302)]
        picked = select_prompt_chunks("Câu hỏi?", ranked, expansions, scorer=_FakeScorer(None))
        self.assertEqual([h.id for h in picked], list(range(1, MAX_PROMPT_CHUNKS)) + [301])

    def test_retrieve_for_chat_applies_the_cap(self):
        ranked = self._ranked([0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6])
        sibling = _hit("Khoản 1 cùng điều.", hit_id=401)
        with (
            patch.object(retriever_mod.TemporalRetriever, "retrieve", return_value=ranked),
            patch.object(retriever_mod, "_fetch_split_part_siblings", return_value=[]),
            patch.object(retriever_mod, "_fetch_missing_article_siblings", return_value=[sibling]),
            patch.object(retriever_mod, "_fetch_neighbour_points", return_value=[]),
            patch.object(retriever_mod, "needs_rate_clauses", return_value=False),
            patch.object(retriever_mod, "fetch_reduction_clauses", return_value=[]),
            patch.object(retriever_mod, "_reranker", _FakeScorer([0.2])),
        ):
            hits = retriever_mod.TemporalRetriever.retrieve_for_chat("Câu hỏi?", "2031-01-01", "2031-12-31")
        self.assertEqual([h.id for h in hits], list(range(1, MAX_PROMPT_CHUNKS + 1)))

    def test_rerank_stores_the_cross_encoder_probability(self):
        hits = [_hit("Thu nhập được miễn thuế.", hit_id=1), _hit("Chi phí không được trừ.", hit_id=2)]
        _rerank_hits("Thu nhập nào được miễn thuế?", hits, 2, reranker=_FakeScorer([0.7, 0.3]))
        self.assertEqual(sorted(rerank_score(h) for h in hits), [0.3, 0.7])


if __name__ == "__main__":
    unittest.main()
