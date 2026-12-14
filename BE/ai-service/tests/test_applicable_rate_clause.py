import unittest
from types import SimpleNamespace

from app.modules.rag.retrieval.context_expander import MAX_PROMPT_CHUNKS, ensure_applicable_rate_clause
from app.modules.rag.retrieval.reranker import set_rerank_score

_HEADER = "Văn bản: 67/2025/QH15 - Luật Thuế thu nhập doanh nghiệp số 67/2025/QH15\nĐiều 10. Thuế suất -> Khoản {n}\n"
K1 = _HEADER.format(n=1) + (
    "Nội dung: 1. Thuế suất thuế thu nhập doanh nghiệp là 20%, trừ trường hợp quy định tại các khoản 2, 3 và 4 "
    "Điều này và đối tượng được ưu đãi về thuế suất quy định tại Điều 13 của Luật này."
)
K2 = _HEADER.format(n=2) + "Nội dung: 2. Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng."
K3 = _HEADER.format(n=3) + (
    "Nội dung: 3. Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng "
    "đến không quá 50 tỷ đồng."
)
REDUCTION = "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp đối với doanh nghiệp có tổng doanh thu năm không quá 10 tỷ đồng."


def _hit(hit_id: int, text: str, doc: str = "67/2025/QH15", article: str = "Điều 10", score: float = 0.8):
    hit = SimpleNamespace(
        id=hit_id,
        score=score,
        payload={"document_number": doc, "article": article, "clause": f"Khoản {hit_id}", "text_content": text},
    )
    set_rerank_score(hit, score)
    return hit


class EnsureApplicableRateClauseTests(unittest.TestCase):
    def setUp(self):
        self.k1, self.k2, self.k3 = _hit(1, K1, score=0.1), _hit(2, K2, score=0.1), _hit(3, K3, score=0.1)
        self.others = [
            _hit(10 + i, REDUCTION, doc="398/2026/NĐ-CP", article="Điều 3", score=0.9 - i / 10)
            for i in range(MAX_PROMPT_CHUNKS)
        ]
        self.pool = self.others + [self.k1, self.k2, self.k3]

    def _ids(self, hits):
        return [h.id for h in hits]

    def test_small_revenue_keeps_the_15_percent_clause(self):
        q = "Công ty doanh thu 2 tỷ, thu nhập tính thuế năm 2026 là 300 triệu. Phải nộp bao nhiêu thuế TNDN?"
        result = ensure_applicable_rate_clause(q, self.others, self.pool)
        self.assertIn(2, self._ids(result))
        self.assertEqual(len(result), MAX_PROMPT_CHUNKS)
        # The weakest chunk gave way.
        self.assertNotIn(10 + MAX_PROMPT_CHUNKS - 1, self._ids(result))

    def test_large_revenue_keeps_the_general_20_percent_clause(self):
        q = "Doanh nghiệp doanh thu năm 100 tỷ, thu nhập tính thuế 5 tỷ thì thuế TNDN phải nộp là bao nhiêu?"
        result = ensure_applicable_rate_clause(q, self.others, self.pool)
        self.assertIn(1, self._ids(result))
        self.assertNotIn(3, self._ids(result))

    def test_middle_revenue_keeps_the_17_percent_clause(self):
        q = "Doanh thu năm 20 tỷ, thu nhập tính thuế 1 tỷ thì số thuế phải nộp là bao nhiêu?"
        self.assertIn(3, self._ids(ensure_applicable_rate_clause(q, self.others, self.pool)))

    def test_previous_year_revenue_wording_is_read(self):
        q = "Doanh thu năm trước 2 tỷ, thu nhập tính thuế năm 2026 là 400 triệu. Số thuế phải nộp là bao nhiêu?"
        self.assertIn(2, self._ids(ensure_applicable_rate_clause(q, self.others, self.pool)))

    def test_selection_with_the_applicable_clause_is_unchanged(self):
        q = "Công ty doanh thu 2 tỷ, thu nhập tính thuế 300 triệu. Phải nộp bao nhiêu thuế TNDN?"
        selected = self.others[:4] + [self.k2]
        self.assertIs(ensure_applicable_rate_clause(q, selected, self.pool), selected)

    def test_questions_without_calculation_or_revenue_are_unchanged(self):
        # General tax-rate question without revenue keeps the general 20% clause.
        self.assertIn(
            1,
            self._ids(
                ensure_applicable_rate_clause(
                    "Thuế suất thuế TNDN năm 2026 là bao nhiêu?", self.others, self.pool
                )
            ),
        )
        # Payable-tax question without revenue leaves selection unchanged.
        self.assertIs(
            ensure_applicable_rate_clause(
                "Thu nhập tính thuế 300 triệu thì phải nộp bao nhiêu thuế TNDN?",
                self.others,
                self.pool,
            ),
            self.others,
        )

    def test_no_rate_clause_retrieved_leaves_selection_unchanged(self):
        q = "Công ty doanh thu 2 tỷ, thu nhập tính thuế 300 triệu. Phải nộp bao nhiêu thuế TNDN?"
        self.assertIs(ensure_applicable_rate_clause(q, self.others, self.others), self.others)

    def test_explicitly_stated_rate_without_revenue_keeps_matching_clause(self):
        q = "Doanh nghiệp vừa được thuế suất 15% vừa được giảm 30% thì kê khai trên tờ khai quyết toán thế nào?"
        result = ensure_applicable_rate_clause(q, self.others, self.pool)
        self.assertIn(2, self._ids(result))
        self.assertNotIn(1, self._ids(result))


class DraftRateClauseTests(unittest.TestCase):
    RETURN_SCHEMA = [
        {"key": "annualRevenue", "label": "Tổng doanh thu năm", "required": True},
        {"key": "A1", "label": "Tổng lợi nhuận kế toán trước thuế TNDN", "required": True},
    ]
    LETTER_SCHEMA = [{"key": "expenseDescription", "label": "Diễn giải", "required": True}]

    def test_revenue_is_read_only_for_drafts_with_tax_figures(self):
        from app.modules.drafting.drafter import draft_rate_revenue

        snap = {"annualRevenue": 2_800_000_000, "A1": 400_000_000}
        self.assertEqual(draft_rate_revenue(snap, self.RETURN_SCHEMA), 2_800_000_000)
        self.assertIsNone(draft_rate_revenue({"expenseDescription": "x", "amount": 1}, self.LETTER_SCHEMA))

    def test_missing_rate_clause_is_fetched_for_the_return(self):
        from unittest.mock import patch

        from app.modules.rag.retrieval.retriever import TemporalRetriever

        forms = [_hit(20 + i, "Mẫu số 03/TNDN chỉ tiêu A1", doc="89/2026/TT-BTC", article="Phụ lục I") for i in range(3)]
        rates = [_hit(1, K1), _hit(2, K2), _hit(3, K3)]
        with (
            patch.object(TemporalRetriever, "_search", return_value=rates),
            patch("app.modules.rag.retrieval.retriever._rerank_hits", side_effect=lambda q, hits, n, **kw: hits[:n]),
        ):
            result = TemporalRetriever.add_applicable_rate_clause(forms, 2_800_000_000, "2026-01-01", "2026-12-31")
        self.assertEqual([h.id for h in result], [20, 21, 22, 2])

    def test_hits_with_the_rate_clause_are_unchanged(self):
        from app.modules.rag.retrieval.retriever import TemporalRetriever

        hits = [_hit(2, K2)]
        self.assertIs(TemporalRetriever.add_applicable_rate_clause(hits, 2_000_000_000, "2026-01-01", "2026-12-31"), hits)
        self.assertIs(TemporalRetriever.add_applicable_rate_clause(hits, None, "2026-01-01", "2026-12-31"), hits)


if __name__ == "__main__":
    unittest.main()
