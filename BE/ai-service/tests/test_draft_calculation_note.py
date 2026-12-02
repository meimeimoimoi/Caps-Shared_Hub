"""The calculation section the code writes into form drafts, and article references no retrieved passage supports."""

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.drafting.calculation_note import build_calculation_note  # noqa: E402
from app.modules.drafting.tax_calculator import derive_cit_calculation  # noqa: E402
from app.modules.drafting.validators import (  # noqa: E402
    find_ungrounded_article_refs,
    remove_ungrounded_article_refs,
)

RATE_LAW = (
    "Thuế suất thuế thu nhập doanh nghiệp là 20%, trừ trường hợp quy định tại khoản 2, khoản 3 Điều này. "
    "Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng. "
    "Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng đến không quá 50 tỷ đồng."
)
FORM_LAW = "Mẫu số 03/TNDN: Tờ khai quyết toán thuế thu nhập doanh nghiệp."

# The 03/TNDN template as workflow sends it, and the snapshot with its computed fields written in.
RETURN_SCHEMA = [
    {"id": "companyName", "label": "Tên người nộp thuế", "type": "text", "required": True, "fillMode": "user_input"},
    {"id": "taxYear", "label": "Kỳ tính thuế", "type": "number", "required": True, "fillMode": "user_input"},
    {"id": "annualRevenue", "label": "Tổng doanh thu năm", "type": "money", "required": True,
     "fillMode": "user_input", "semanticRole": "revenue"},
    {"id": "A1", "label": "[A1] Lợi nhuận trước thuế", "type": "money", "required": True, "fillMode": "user_input",
     "semanticRole": "profit_before_tax"},
    {"id": "nonDeductible", "label": "[B4] Chi phí không được trừ", "type": "money", "required": True,
     "fillMode": "user_input", "semanticRole": "non_deductible_expense"},
    {"id": "decreases", "label": "[B8] Điều chỉnh giảm", "type": "money", "required": False, "fillMode": "user_input"},
    {"id": "exemptIncome", "label": "[C2] Thu nhập miễn thuế", "type": "money", "required": False,
     "fillMode": "user_input", "semanticRole": "exempt_income"},
    {"id": "lossCarried", "label": "[C3] Lỗ chuyển sang", "type": "money", "required": False, "fillMode": "user_input",
     "semanticRole": "loss_carryforward"},
    {"id": "taxRate", "label": "Thuế suất thuế TNDN (%)", "type": "select", "required": True,
     "fillMode": "user_input", "semanticRole": "tax_rate", "options": ["20", "17", "15"]},
    {"id": "assessableIncome", "label": "[B12] Thu nhập chịu thuế", "type": "money", "required": False,
     "fillMode": "computed", "semanticRole": "assessable_income", "formula": "A1 + nonDeductible - decreases"},
    {"id": "taxableIncome", "label": "[C4] Thu nhập tính thuế", "type": "money", "required": False,
     "fillMode": "computed", "semanticRole": "taxable_income", "formula": "assessableIncome - exemptIncome - lossCarried"},
    {"id": "taxAmount", "label": "Thuế TNDN theo thuế suất", "type": "money", "required": False,
     "fillMode": "computed", "semanticRole": "tax_amount", "formula": "taxableIncome * taxRate / 100"},
    {"id": "legalBasis", "label": "Căn cứ pháp lý", "type": "textarea", "required": False, "fillMode": "legal_basis"},
]
RETURN_SNAPSHOT = {
    "companyName": "Công ty TNHH Thử Nghiệm",
    "taxYear": 2026,
    "annualRevenue": 2_800_000_000,
    "A1": 400_000_000,
    "nonDeductible": 20_000_000,
    "lossCarried": 50_000_000,
    "assessableIncome": 420_000_000,
    "taxableIncome": 370_000_000,
}


def _hit(text: str, doc: str, article: str, clause: str | None = None, point: str | None = None):
    return SimpleNamespace(
        payload={
            "legal_source_id": f"src-{doc}-{article}-{clause}-{point}",
            "document_number": doc,
            "document_title": f"Văn bản {doc}",
            "article": article,
            "clause": clause,
            "point": point,
            "effective_from": "2025-10-01",
            "effective_to": None,
            "text_content": text,
        }
    )


RATE_HIT = _hit(RATE_LAW, "67/2025/QH15", "Điều 10", "Khoản 2")
FORM_HIT = _hit(FORM_LAW, "89/2026/TT-BTC", "Phụ lục I. Mẫu biểu khai TNDN")


class CalculationNoteEndpointTests(unittest.TestCase):
    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        settings.INTERNAL_API_KEY = ""
        self._qdrant_patch = patch("app.main.init_qdrant")
        self._qdrant_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        self._qdrant_patch.stop()

    def _draft(self, llm_content: dict, hits: list, snapshot: dict = RETURN_SNAPSHOT):
        reply = SimpleNamespace(content=json.dumps(llm_content, ensure_ascii=False))
        with (
            patch("app.api.routes.TemporalRetriever.retrieve", return_value=hits),
            patch("app.modules.drafting.drafter.llm_model") as mock_llm,
        ):
            mock_llm.invoke.return_value = reply
            resp = self.client.post(
                "/api/v1/drafting/generate",
                json={
                    "document_id": "doc-calc",
                    "snapshot_data": snapshot,
                    "template_schema": RETURN_SCHEMA,
                    "period_start": "2026-01-01",
                    "period_end": "2026-12-31",
                },
            )
        self.assertEqual(resp.status_code, 200)
        return resp.json(), mock_llm

    def test_off_topic_return_gets_formulas_tax_and_missing_inputs_from_code(self):
        invented = (
            "Theo Điều 10, Khoản 1 Thông tư số 89/2026/TT-BTC, các khoản chi không được trừ gồm thuế thu nhập doanh nghiệp."
        )
        body, mock_llm = self._draft(
            {**RETURN_SNAPSHOT, "noi_dung_giai_trinh": invented, "can_cu_phap_ly": invented},
            [RATE_HIT, FORM_HIT],
        )
        content = body["content"]
        narrative = content["noi_dung_giai_trinh"]
        self.assertIn("400.000.000 + 20.000.000 - 0 = 420.000.000 đồng", narrative)
        self.assertIn("420.000.000 - 0 - 50.000.000 = 370.000.000 đồng", narrative)
        self.assertIn("370.000.000 × 15% = 55.500.000 đồng", narrative)
        self.assertIn("Khoản 2, Điều 10", narrative)
        self.assertIn("Thuế suất thuế TNDN (%)", narrative)
        self.assertIn("doanh thu năm trước liền kề", narrative)
        self.assertIn("chưa phải tờ khai hoàn tất", narrative)

        # The invented article is redrafted once, then its sentence is removed and the draft stays blocked.
        self.assertEqual(mock_llm.invoke.call_count, 2)
        self.assertIn("Khoản 1, Điều 10 89/2026/TT-BTC", mock_llm.invoke.call_args[0][0])
        self.assertNotIn("Thông tư số 89/2026/TT-BTC, các khoản chi", json.dumps(content, ensure_ascii=False))
        self.assertIn("Khoản 2, Điều 10", content["can_cu_phap_ly"])
        codes = {i["code"]: i for i in body["issues"]}
        self.assertEqual(codes["UNGROUNDED_ARTICLE_REFERENCE"]["severity"], "BLOCKING")
        self.assertNotIn("MISSING_TAX_RATE_BASIS", codes)
        self.assertEqual(body["unauthorized_numbers"], [])

    def test_chosen_rate_keeps_the_form_formula_and_adds_no_estimate(self):
        snapshot = {**RETURN_SNAPSHOT, "taxRate": "15", "taxAmount": 55_500_000}
        body, _ = self._draft(
            {**snapshot, "noi_dung_giai_trinh": "Thu nhập tính thuế theo dữ liệu đầu vào."}, [RATE_HIT], snapshot
        )
        narrative = body["content"]["noi_dung_giai_trinh"]
        self.assertIn("370.000.000 × 15 : 100 = 55.500.000 đồng", narrative)
        self.assertNotIn("tạm tính:", narrative)
        self.assertNotIn("doanh thu năm trước liền kề", narrative)


class CalculationNoteUnitTests(unittest.TestCase):
    def test_taxable_income_is_not_reduced_by_the_loss_twice(self):
        derived = derive_cit_calculation(RETURN_SNAPSHOT, RATE_LAW, [RATE_HIT])
        self.assertEqual(derived["calculated_taxable_income"], 370_000_000)
        self.assertEqual(derived["calculated_tax_amount"], 55_500_000)

    def test_letter_without_figures_to_compute_gets_no_section(self):
        letter_schema = [
            {"id": "expenseDescription", "label": "Khoản chi", "type": "text", "fillMode": "user_input"},
            {"id": "amount", "label": "Số tiền", "type": "money", "fillMode": "user_input"},
        ]
        note = build_calculation_note(
            {"expenseDescription": "Tiền phạt chậm nộp tờ khai", "amount": 15_000_000}, letter_schema, None, None, None
        )
        self.assertIsNone(note)


class UngroundedArticleRefTests(unittest.TestCase):
    TEXT = "Theo Điều 9, Khoản 2, Điểm b của Luật Thuế thu nhập doanh nghiệp số 67/2025/QH15, tiền phạt không được trừ."

    def _refs(self, hits: list) -> list[str]:
        return find_ungrounded_article_refs({"can_cu_phap_ly": self.TEXT}, {}, [], [], hits)

    def test_point_among_the_retrieved_passages_is_grounded(self):
        hits = [_hit("Tiền phạt", "67/2025/QH15", "Điều 9", "Khoản 2", "Điểm b")]
        self.assertEqual(self._refs(hits), [])

    def test_clause_level_passage_grounds_its_points(self):
        self.assertEqual(self._refs([_hit("Các khoản chi", "67/2025/QH15", "Điều 9", "Khoản 2")]), [])

    def test_other_point_of_the_same_clause_is_not_grounded(self):
        hits = [_hit("Tiền phạt", "67/2025/QH15", "Điều 9", "Khoản 2", "Điểm l")]
        self.assertEqual(self._refs(hits), ["Điểm b, Khoản 2, Điều 9 67/2025/QH15"])

    def test_article_quoted_inside_a_retrieved_passage_is_grounded(self):
        hits = [_hit("Thực hiện theo điểm b khoản 2 Điều 9 Luật 67/2025/QH15.", "320/2025/NĐ-CP", "Điều 9", "Khoản 1")]
        self.assertEqual(self._refs(hits), [])

    def test_unretrieved_document_is_left_to_the_fabricated_basis_check(self):
        self.assertEqual(self._refs([_hit("Khác", "320/2025/NĐ-CP", "Điều 9")]), [])

    def test_article_written_after_the_document_number_is_checked(self):
        refs = find_ungrounded_article_refs(
            {"can_cu_phap_ly": "Căn cứ Thông tư số 89/2026/TT-BTC, Điều 12, Khoản 3 quy định về việc kê khai."},
            {},
            [],
            [],
            [FORM_HIT],
        )
        self.assertEqual(refs, ["Khoản 3, Điều 12 89/2026/TT-BTC"])

    def test_article_followed_by_of_the_next_law_belongs_to_that_law(self):
        text = "Theo Luật 67/2025/QH15, Điều 5, Khoản 2 của Luật Quản lý thuế số 108/2025/QH15, tiền phạt do cơ quan thuế quản lý."
        hits = [_hit("Phạm vi", "108/2025/QH15", "Điều 5", "Khoản 2"), _hit("Chi phí", "67/2025/QH15", "Điều 9")]
        self.assertEqual(find_ungrounded_article_refs({"can_cu_phap_ly": text}, {}, [], [], hits), [])

    def test_removal_drops_the_whole_sentence_across_semicolons(self):
        text = (
            "Theo Điều 10, Khoản 1 Thông tư số 89/2026/TT-BTC, các khoản chi không được trừ gồm: thuế A; thuế B; thuế C. "
            "Thuế suất áp dụng theo dữ liệu đầu vào."
        )
        cleaned, changed = remove_ungrounded_article_refs({"can_cu_phap_ly": text}, {}, [], [], [FORM_HIT])
        self.assertTrue(changed)
        self.assertEqual(cleaned["can_cu_phap_ly"], "Thuế suất áp dụng theo dữ liệu đầu vào.")

    def test_month_is_not_a_document_number(self):
        refs = find_ungrounded_article_refs(
            {"noi_dung_giai_trinh": "Theo Điều 3, tháng 8/2026 doanh nghiệp nộp tờ khai."},
            {},
            [],
            [],
            [_hit("Khác", "8/2026/TT-BTC", "Điều 1")],
        )
        self.assertEqual(refs, [])


if __name__ == "__main__":
    unittest.main()
