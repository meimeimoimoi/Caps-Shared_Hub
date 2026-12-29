"""General answer and retrieval rules from the 29/11 task list (items 2, 4, 5), tested outside the 91-question set.

The e2a483dd run motivated them (premise questions refused, a named law not cited, one point of a clause
retrieved without its neighbour, one revenue bracket alone, PIT articles in a CIT answer); every example below
uses other figures, documents and topics so the rules are not fitted to the evaluation set.
"""

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.modules.rag.query.tax_intent import query_intent
from app.schemas.ai_results import QueryIntent
from app.modules.rag.generation.generator import GroundedGenerator  # noqa: E402
from app.modules.rag.guardrails import backfill_sources_for_documents, premise_figure_hint  # noqa: E402
from app.modules.rag.generation.prompts import build_grounded_answer_prompt  # noqa: E402
from app.modules.rag.retrieval.retriever import (  # noqa: E402
    _fetch_neighbour_points,
    _point_order,
    _select_diverse_rate_clauses,
    drop_personal_tax_articles,
)
from app.schemas.statuses import AnswerStatus  # noqa: E402


def _hit(text, doc="320/2025/NĐ-CP", article="", clause="", point="", hit_id=None, score=0.7):
    return SimpleNamespace(
        id=hit_id,
        score=score,
        payload={"text_content": text, "document_number": doc, "article": article, "clause": clause, "point": point},
    )


class PremiseFigureHintTests(unittest.TestCase):
    FUND = "Doanh nghiệp được trích tối đa 10% thu nhập tính thuế để lập Quỹ phát triển khoa học và công nghệ."

    def test_yes_no_question_points_at_sources_with_the_same_kind_of_figure(self):
        question = "Doanh nghiệp được trích quỹ phát triển khoa học công nghệ tối đa 15% thu nhập tính thuế đúng không?"
        hint = premise_figure_hint(question, [_hit("Quy định về hồ sơ khai thuế."), _hit(self.FUND)])
        self.assertIn("15%", hint)
        self.assertIn("[2] nêu 10%", hint)
        self.assertNotIn("[1]", hint)

    def test_no_hint_without_a_premise_or_a_matching_figure(self):
        self.assertIsNone(premise_figure_hint("Doanh nghiệp được trích quỹ tối đa bao nhiêu?", [_hit(self.FUND)]))
        question = "Hồ sơ quỹ khoa học công nghệ nộp trong 30 ngày đúng không?"
        self.assertIsNone(premise_figure_hint(question, [_hit(self.FUND)]))

    def test_hint_is_added_when_the_model_refuses_with_relevant_sources(self):
        refuse = SimpleNamespace(content=json.dumps({"answerable": False, "used_sources": [], "conclusion": ""}))
        answer = SimpleNamespace(
            content=json.dumps(
                {"answerable": True, "used_sources": [1], "conclusion": "Sai. Doanh nghiệp được trích tối đa 10% [1]."},
                ensure_ascii=False,
            )
        )
        question = "Doanh nghiệp được trích quỹ khoa học công nghệ tối đa 15% đúng không?"
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [refuse, answer]
            result = GroundedGenerator.generate_answer(question, [_hit(self.FUND)], "2026-01-01 đến 2026-12-31")
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn("[1] nêu 10%", mock_llm.invoke.call_args_list[1].args[0])


class AnswerCoverageTests(unittest.TestCase):
    question = "Thuế TNCN của nhân viên có được tính vào chi phí được trừ khi tính thuế TNDN không?"
    period = "2026-01-01 đến 2026-12-31"

    def setUp(self):
        treatment = QueryIntent(goal="rule", missing="none", employee=True, tax_item="TNCN", treatment="expense")
        self.enterContext(query_intent(self.question, treatment))

    def test_listed_term_requires_a_definition(self):
        listed = _hit("Doanh thu bao gồm trợ giá, phụ thu, phụ trội mà doanh nghiệp được hưởng.")
        defined = _hit("Phụ trội là khoản bổ sung theo thỏa thuận.")
        with patch("app.modules.rag.generation.generator.llm_model") as model:
            result = GroundedGenerator.generate_answer("Phụ trội là gì?", [listed], self.period)
            self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
            self.assertIn("liệt kê", result["answer"])
            model.invoke.assert_not_called()
            model.invoke.return_value = SimpleNamespace(content=json.dumps({
                "answerable": True, "used_sources": [2],
                "conclusion": "Phụ trội là khoản bổ sung theo thỏa thuận [2].",
            }))
            result = GroundedGenerator.generate_answer("Phụ trội là gì?", [listed, defined], self.period)
            self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)

    def test_payroll_exception_comes_from_the_cited_clause_before_validation(self):
        exception = "doanh nghiệp ký hợp đồng lao động quy định tiền lương không bao gồm thuế thu nhập cá nhân"
        provision = _hit("Các khoản chi không được trừ\nNội dung: Thuế thu nhập cá nhân, trừ trường hợp "
                         + exception + "; tiền chậm nộp.")
        with patch("app.modules.rag.generation.generator.llm_model") as model:
            model.invoke.return_value = SimpleNamespace(content=json.dumps({
                "answerable": True, "used_sources": [2], "conclusion": "Không trừ thuế TNCN của nhân viên [2].",
            }))
            result = GroundedGenerator.generate_answer(
                self.question, [_hit("Công tác phí."), provision], self.period,
            )
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn(exception + " [1]", result["answer"])
        self.assertNotIn("tiền chậm nộp", result["answer"])
        self.assertEqual(model.invoke.call_count, 1)

    def test_multiple_questions_name_only_the_missing_topic(self):
        hit = _hit("Thuế thu nhập cá nhân không được trừ khi tính thuế thu nhập doanh nghiệp.")
        household = _hit("Hộ kinh doanh kê khai doanh thu để tính thuế thu nhập cá nhân.")
        question = "Thuế TNCN có tính vào doanh thu và có được trừ vào chi phí khi tính TNDN không?"
        intent = QueryIntent(goal="rule", missing="none", employee=False, tax_item="TNCN", treatment="both")
        with query_intent(question, intent):
            result = GroundedGenerator.generate_answer(question, [hit, household], self.period)
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
        self.assertIn("doanh thu", result["answer"])
        self.assertNotIn("chi phí", result["answer"])

    def test_combined_rate_and_deadline_cannot_pass_with_just_a_rate(self):
        hit = _hit("Thuế suất thuế thu nhập doanh nghiệp là 20%.")
        with patch("app.modules.rag.generation.generator.llm_model") as model:
            model.invoke.return_value = SimpleNamespace(content=json.dumps({
                "answerable": True, "used_sources": [1], "conclusion": "Thuế suất TNDN là 20% [1].",
            }))
            result = GroundedGenerator.generate_answer(
                "Thuế suất TNDN là bao nhiêu và hạn nộp là khi nào?", [hit], self.period,
            )
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
        self.assertIn("hạn nộp", result["answer"])
        self.assertFalse(result["citations"])

    def test_targeted_search_keeps_direct_provision_and_temporal_filter(self):
        from app.modules.rag.retrieval import retriever
        travel = _hit("Tiền đi công tác của nhân viên.", hit_id=1)
        direct = _hit("Các khoản chi không được trừ: thuế thu nhập cá nhân.", hit_id=2)
        with (
            patch.object(retriever.TemporalRetriever, "_search", return_value=[travel]),
            patch.object(retriever.TemporalRetriever, "_query", return_value=[direct, travel]) as query,
            patch.object(retriever, "_embed_query_cached", return_value=[0.1]),
            patch.object(retriever, "_fetch_split_part_siblings", return_value=[]),
        ):
            selected = retriever.TemporalRetriever.retrieve_for_chat(self.question, "2026-01-01", "2026-12-31")
        self.assertEqual(selected[0].id, direct.id)
        self.assertEqual(sum(hit.id == direct.id for hit in selected), 1)
        query.assert_called_once()
        filters = str(query.call_args.args[1])
        for term in ("status", "effective_from", "effective_to", "thuế thu nhập cá nhân"):
            self.assertIn(term, filters)

    def test_travel_allowance_cannot_answer_employee_tax_even_with_high_vector_score(self):
        hit = _hit("Chi phí công tác của nhân viên được trừ khi có chứng từ.", score=0.96)
        with patch("app.modules.rag.generation.generator.llm_model") as model:
            result = GroundedGenerator.generate_answer(self.question, [hit], self.period)
            model.invoke.assert_not_called()
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
        self.assertIn("chi phí", result["answer"])

    def test_definition_or_missing_exception_cannot_pass_or_fall_back_to_quote(self):
        from app.modules.rag.retrieval.reranker import set_rerank_score
        hit = _hit("Các khoản chi không được trừ: thuế thu nhập cá nhân, trừ trường hợp hợp đồng "
                   "lao động quy định tiền lương không bao gồm thuế thu nhập cá nhân.")
        set_rerank_score(hit, 0.95)
        for reply in ("Chi phí là khoản chi của doanh nghiệp [1].", "Không được trừ thuế TNCN [1]."):
            with self.subTest(reply=reply), patch("app.modules.rag.generation.generator.llm_model") as model:
                model.invoke.return_value = SimpleNamespace(content=json.dumps(
                    {"answerable": True, "used_sources": [1], "conclusion": reply}))
                result = GroundedGenerator.generate_answer(self.question, [hit], self.period)
                self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
                self.assertFalse(result["citations"])
                self.assertLessEqual(model.invoke.call_count, 2)

    def test_low_rerank_does_not_retry_on_vector_similarity_alone(self):
        from app.modules.rag.retrieval.reranker import set_rerank_score
        hit = _hit("Doanh nghiệp phải kê khai đầy đủ.", score=0.95)
        set_rerank_score(hit, 0.01)
        with patch("app.modules.rag.generation.generator.llm_model") as model:
            model.invoke.return_value = SimpleNamespace(content='{"answerable":false,"used_sources":[],"conclusion":""}')
            result = GroundedGenerator.generate_answer("Hồ sơ chuyển lỗ gồm những gì?", [hit], self.period)
            self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
            self.assertEqual(model.invoke.call_count, 1)


class DocumentBackfillTests(unittest.TestCase):
    DECREE = _hit("Mức tính tiền chậm nộp và thời gian tính được thực hiện theo Luật Quản lý thuế.", doc="252/2026/NĐ-CP")
    LAW = _hit("Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp.", doc="108/2025/QH15")
    OTHER_LAW_CHUNK = _hit("Người nộp thuế có trách nhiệm nộp tiền chậm nộp vào ngân sách.", doc="108/2025/QH15")

    def test_named_document_chunk_with_the_answer_figure_is_added(self):
        conclusion = "Mức tính tiền chậm nộp là 0,03%/ngày theo Luật 108/2025/QH15 [1]."
        result = backfill_sources_for_documents(["108/2025"], conclusion, [self.DECREE], [self.DECREE, self.LAW])
        self.assertEqual(result, [self.DECREE, self.LAW])

    def test_naming_a_document_is_not_enough_without_its_figure(self):
        conclusion = "Mức tính tiền chậm nộp là 0,03%/ngày theo Luật 108/2025/QH15 [1]."
        self.assertIsNone(
            backfill_sources_for_documents(["108/2025"], conclusion, [self.DECREE], [self.DECREE, self.OTHER_LAW_CHUNK])
        )
        self.assertIsNone(
            backfill_sources_for_documents(["99/2024"], conclusion, [self.DECREE], [self.DECREE, self.LAW])
        )

    def test_generator_accepts_the_answer_with_the_added_source(self):
        answer = SimpleNamespace(
            content=json.dumps(
                {
                    "answerable": True,
                    "used_sources": [1],
                    "conclusion": "Mức tính tiền chậm nộp là 0,03%/ngày theo Luật 108/2025/QH15 [1].",
                },
                ensure_ascii=False,
            )
        )
        with patch("app.modules.rag.generation.generator.llm_model") as mock_llm:
            mock_llm.invoke.return_value = answer
            result = GroundedGenerator.generate_answer(
                "Mức tính tiền chậm nộp thuế là bao nhiêu?", [self.DECREE, self.LAW], "2026-01-01 đến 2026-12-31"
            )
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertEqual([c["document_number"] for c in result["citations"]], ["252/2026/NĐ-CP", "108/2025/QH15"])
        self.assertEqual(mock_llm.invoke.call_count, 1)


class NeighbourPointTests(unittest.TestCase):
    def test_point_order_follows_the_vietnamese_alphabet(self):
        labels = ["Điểm đ", "Điểm c2", "Điểm a", "Điểm d", "Điểm c1"]
        self.assertEqual(sorted(labels, key=_point_order), ["Điểm a", "Điểm c1", "Điểm c2", "Điểm d", "Điểm đ"])

    def test_points_before_and_after_the_anchor_are_added(self):
        def point(label, hit_id):
            return _hit(f"Nội dung {label}.", doc="12/2030/NĐ-CP", article="Điều 5", clause="Khoản 2", point=label, hit_id=hit_id)

        anchor = point("Điểm b", 2)
        fake_qdrant = MagicMock()
        fake_qdrant.scroll.return_value = ([point("Điểm a", 1), anchor, point("Điểm c", 3), point("Điểm d", 4)], None)
        with patch("app.modules.rag.retrieval.retriever.qdrant_client", fake_qdrant):
            added = _fetch_neighbour_points([anchor], "2026-01-01", "2026-12-31")
        self.assertEqual([h.id for h in added], [1, 3])

    def test_clause_without_points_adds_nothing(self):
        fake_qdrant = MagicMock()
        with patch("app.modules.rag.retrieval.retriever.qdrant_client", fake_qdrant):
            added = _fetch_neighbour_points([_hit("Khoản 1.", article="Điều 5", clause="Khoản 1")], "2026-01-01", "2026-12-31")
        self.assertEqual(added, [])
        fake_qdrant.scroll.assert_not_called()


class RateBracketSetTests(unittest.TestCase):
    def test_other_brackets_of_the_same_article_are_added(self):
        def clause(text, label, hit_id):
            return _hit(text, doc="88/2030/QH16", article="Điều 8. Thuế suất", clause=label, hit_id=hit_id)

        middle = clause("Thuế suất 18% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 5 tỷ đồng.", "Khoản 3", 3)
        small = clause("Thuế suất 12% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 5 tỷ đồng.", "Khoản 2", 2)
        general = clause("Thuế suất thuế thu nhập doanh nghiệp là 22%.", "Khoản 1", 1)
        picked = _select_diverse_rate_clauses([middle, small, general], [middle], max_extra=1)
        self.assertEqual(sorted(h.id for h in picked), [1, 2])


class PersonalTaxArticleTests(unittest.TestCase):
    PIT = _hit("Văn bản: 7/2030/NĐ-CP Điều 4. Giảm thuế thu nhập cá nhân cho người làm việc tại khu kinh tế -> Khoản 1 Nội dung: ...")
    CIT = _hit("Văn bản: 7/2030/NĐ-CP Điều 5. Giảm thuế thu nhập doanh nghiệp tại khu kinh tế -> Khoản 1 Nội dung: ...")
    BOTH = _hit("Điều 1. Giảm thuế thu nhập cá nhân, thuế thu nhập doanh nghiệp -> Khoản 2 Nội dung: ...")

    def test_pit_only_articles_leave_a_company_question(self):
        kept = drop_personal_tax_articles("Doanh nghiệp tại khu kinh tế kê khai giảm thuế thế nào?", [self.PIT, self.CIT, self.BOTH])
        self.assertEqual(kept, [self.CIT, self.BOTH])

    def test_question_about_individuals_keeps_them(self):
        hits = [self.PIT, self.CIT]
        self.assertEqual(drop_personal_tax_articles("Cá nhân làm việc tại khu kinh tế được giảm gì?", hits), hits)
        # Never empties the context.
        self.assertEqual(drop_personal_tax_articles("Doanh nghiệp được giảm gì?", [self.PIT]), [self.PIT])


class PromptRuleTests(unittest.TestCase):
    def test_prompt_separates_thresholds_and_tax_types(self):
        prompt = build_grounded_answer_prompt("Câu hỏi?", "[1] Đoạn", "2026-01-01 đến 2026-12-31")
        self.assertIn("Mỗi ngưỡng (doanh thu, số tiền, thời hạn) chỉ dùng cho đúng quy định chứa nó", prompt)
        self.assertIn("Phân biệt thuế thu nhập doanh nghiệp với thuế thu nhập cá nhân", prompt)
        self.assertIn("tình huống đặc thù", prompt)


class AppendixAndExplicitDocTests(unittest.TestCase):
    def test_non_form_query_demotes_appendix_chunks(self):
        from app.modules.rag.retrieval.retriever import _rerank_hits

        appendix_hit = _hit(
            "Thông tư 77/2030/TT-BTC — Phụ lục I — Mẫu số 09/TNDN — Thuế suất chung kỳ tính thuế",
            doc="77/2030/TT-BTC",
            article="Phụ lục I",
            clause="Mẫu số 09/TNDN",
            hit_id=10,
        )
        appendix_hit.score = 0.80
        law_hit = _hit(
            "Luật 88/2030/QH16 Điều 8 Thuế suất thuế thu nhập doanh nghiệp phổ thông là 22%.",
            doc="88/2030/QH16",
            article="Điều 8",
            clause="Khoản 1",
            hit_id=11,
        )
        law_hit.score = 0.72
        ranked = _rerank_hits("Thuế suất phổ thông năm 2030 là bao nhiêu?", [appendix_hit, law_hit], limit=2, use_cross_encoder=False)
        self.assertEqual(ranked[0].id, 11)

    def test_form_code_query_boosts_matching_appendix(self):
        from app.modules.rag.retrieval.retriever import _rerank_hits

        other_form = _hit("Mẫu số 09/TNDN tờ khai chung", doc="77/2030/TT-BTC", article="Phụ lục I", clause="Mẫu số 09/TNDN", hit_id=20)
        other_form.score = 0.75
        target_form = _hit("Mẫu số 09-4/TNDN bảng kê ưu đãi", doc="77/2030/TT-BTC", article="Phụ lục I", clause="Mẫu số 09-4/TNDN", hit_id=21)
        target_form.score = 0.65
        ranked = _rerank_hits("Phụ lục 09-4/TNDN dùng cho trường hợp nào?", [other_form, target_form], limit=2, use_cross_encoder=False)
        self.assertEqual(ranked[0].id, 21)

    def test_explicit_missing_or_expired_doc_is_rejected(self):
        from unittest import mock
        from app.modules.rag.retrieval import retriever as retriever_mod

        fake_index = {
            "11/2010": [("EXPIRED", "2010-01-01", "2014-01-01")],
            "25/2026": [("APPROVED", "2026-01-01", "")],
        }
        with mock.patch.object(
            retriever_mod,
            "_lookup_doc_metadata_for_ref",
            side_effect=lambda ref: fake_index.get(ref, []),
        ):
            self.assertTrue(
                retriever_mod.TemporalRetriever.has_unavailable_explicit_document(
                    "Thông tư 888/2027/TT-BTC quy định gì?", [], "2026-01-01", "2026-12-31"
                )
            )
            self.assertTrue(
                retriever_mod.TemporalRetriever.has_unavailable_explicit_document(
                    "Thông tư 11/2010/TT-BTC áp dụng năm 2026 thế nào?", [], "2026-01-01", "2026-12-31"
                )
            )
            self.assertFalse(
                retriever_mod.TemporalRetriever.has_unavailable_explicit_document(
                    "Tiền chậm nộp theo Nghị định 25/2026/NĐ-CP là bao nhiêu?", [], "2026-01-01", "2026-12-31"
                )
            )


class ReductionAndDraftOutlineTests(unittest.TestCase):
    def test_cit_calc_hint_includes_three_parts_when_reduction_applies(self):
        from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint

        chunks = [
            _hit("Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 3 tỷ đồng.", doc="67/2025/QH15"),
            # The reduction period is part of the rule; a clause without it is not applied.
            _hit(
                "Giảm 30% số thuế TNDN phải nộp của kỳ tính thuế năm 2026 và năm 2027 đối với doanh nghiệp có "
                "doanh thu năm không quá 10 tỷ đồng.",
                doc="398/2026/NĐ-CP",
            ),
        ]
        hint = compute_chat_cit_hint("Công ty doanh thu 2,5 tỷ, thu nhập tính thuế 400 triệu phải nộp bao nhiêu?", chunks)
        self.assertIsNotNone(hint)
        self.assertIn("60 triệu", hint.prompt_block)
        self.assertIn("42 triệu", hint.prompt_block)
        self.assertIn("không quá 10 tỷ", hint.prompt_block)

    def test_draft_outline_numbers_and_zero_are_not_flagged(self):
        from app.modules.drafting.validators import _extract_draft_output_numbers

        draft = {"muc_1": "1.1 Doanh thu bán hàng\n1.2 Chi phí quản lý", "chi_tieu": "0", "gia_tri": "75000000"}
        tokens, _ = _extract_draft_output_numbers(draft, set())
        self.assertNotIn("1.1", tokens)
        self.assertNotIn("1.2", tokens)
        self.assertNotIn("0", tokens)
        self.assertIn("75000000", tokens)

    def test_global_minimum_tax_chunk_not_treated_as_standard_rate(self):
        from app.modules.rag.retrieval.retriever import _is_rate_definition_chunk

        gmt_hit = _hit(
            "Nghị định về thuế thu nhập doanh nghiệp bổ sung theo quy định chống xói mòn cơ sở thuế toàn cầu: thuế suất tối thiểu toàn cầu là 15%.",
            doc="236/2025/NĐ-CP",
            article="Điều 5",
            clause="Khoản 1",
        )
        self.assertEqual(_is_rate_definition_chunk(gmt_hit), (False, False))

    def test_explicit_doc_cited_in_implementing_decree_is_not_rejected(self):
        from unittest import mock
        from app.modules.rag.retrieval import retriever as retriever_mod

        fake_index = {"99/2028": [("APPROVED", "2028-01-01", "")]}
        decree_hit = _hit(
            "Nghị định hướng dẫn thi hành Nghị quyết số 55/2028/QH16 về miễn thuế.",
            doc="99/2028/NĐ-CP",
        )
        with mock.patch.object(
            retriever_mod,
            "_lookup_doc_metadata_for_ref",
            side_effect=lambda ref: fake_index.get(ref, []),
        ):
            self.assertFalse(
                retriever_mod.TemporalRetriever.has_unavailable_explicit_document(
                    "Theo Nghị quyết 55/2028/QH16 doanh nghiệp được giảm bao nhiêu?",
                    [decree_hit],
                    "2028-01-01",
                    "2028-12-31",
                )
            )

    def test_question_rate_in_non_yes_no_query_and_leading_zero_backfill(self):
        from app.modules.rag.calculation.cap_calculator import compute_cap_excess_hint
        from app.modules.rag.guardrails import backfill_sources_for_figures, find_ungrounded_numbers

        loan_law = _hit("Phần chi lãi vay vượt quá 150% mức lãi suất cơ bản không được trừ.", doc="10/2028/NĐ-CP", hit_id=1)
        self.assertEqual(
            find_ungrounded_numbers(
                "Công ty vay lãi suất 28%/năm thì phần vượt được trừ thế nào?",
                "Khoản vay lãi suất 28%/năm vượt quá 150% mức lãi suất cơ bản sẽ không được trừ [1].",
                [loan_law],
            ),
            [],
        )

        other_hit = _hit("Chi phí không vượt quá 10 triệu đồng.", doc="10/2028/NĐ-CP", hit_id=2)
        cap_hit = _hit("Tổng chi không quá 02 tháng lương bình quân thực tế.", doc="10/2028/NĐ-CP", hit_id=3)
        backfilled = backfill_sources_for_figures(
            "Chi vượt mức bao nhiêu?",
            "Tổng chi không quá 2 tháng lương bình quân [1].",
            [other_hit],
            [other_hit, cap_hit],
        )
        self.assertEqual([h.id for h in (backfilled or [])], [2, 3])

        welfare_law = _hit("Chi phúc lợi trực tiếp không quá 01 tháng lương bình quân thực tế.", doc="10/2028/NĐ-CP")
        cap_hint = compute_cap_excess_hint("Lương bình quân tháng 80 triệu, chi phúc lợi 110 triệu vượt mức bao nhiêu?", [welfare_law])
        self.assertIsNotNone(cap_hint)
        self.assertIn("1", cap_hint.authorized_numbers)


if __name__ == "__main__":
    unittest.main()
