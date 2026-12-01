import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.modules.drafting.drafter import (
    DocumentDrafter,
    drop_fields_outside_template,
    remove_sentences_with_numbers,
)

SNAPSHOT = {
    "companyName": "Công ty TNHH Thử Nghiệm",
    "taxCode": "0312345678",
    "expenseDescription": "Tiền phạt chậm nộp tờ khai thuế GTGT quý 2 năm 2026",
    "amount": 15000000,
}
TEMPLATE = [
    {"key": "companyName", "label": "Tên doanh nghiệp", "required": True},
    {"key": "taxCode", "label": "Mã số thuế", "required": True},
    {"key": "expenseDescription", "label": "Diễn giải khoản chi phí", "required": True},
    {"key": "amount", "label": "Số tiền không được trừ", "required": True},
]
LAW = "Luật 67/2025/QH15, Điều 9: khoản tiền phạt do vi phạm hành chính không được trừ khi xác định thu nhập chịu thuế."
CITATIONS = [{"document_number": "67/2025/QH15", "article": "Điều 9"}]


class DropFieldsOutsideTemplateTests(unittest.TestCase):
    def test_invented_identity_and_tax_fields_are_dropped(self):
        draft = {
            "ma_so_thue": "0321546789",
            "ten_doanh_nghiep": "Công ty A",
            "thue_tndn_phai_nop": "125000000",
            "stt": "STT",
            "noi_dung_giai_trinh": "Nội dung.",
            "can_cu_phap_ly": "Căn cứ.",
            "taxCode": "0312345678",
        }
        kept = drop_fields_outside_template(draft, SNAPSHOT, TEMPLATE, keep_tax_amount=False)
        self.assertEqual(set(kept), {"noi_dung_giai_trinh", "can_cu_phap_ly", "taxCode"})

    def test_tax_amount_field_is_kept_when_the_amount_was_computed(self):
        draft = {"thue_tndn_phai_nop": 75000000, "noi_dung_giai_trinh": "Nội dung."}
        kept = drop_fields_outside_template(draft, SNAPSHOT, TEMPLATE, keep_tax_amount=True)
        self.assertIn("thue_tndn_phai_nop", kept)


class RemoveSentencesWithNumbersTests(unittest.TestCase):
    def test_only_sentences_with_the_untraceable_number_are_removed(self):
        draft = {
            "noi_dung_giai_trinh": "Khoản phạt 15.000.000 đồng không được trừ. Doanh nghiệp đã nộp 1.500.000.000 đồng.",
            "amount": 15000000,
        }
        cleaned, changed = remove_sentences_with_numbers(draft, SNAPSHOT, ["1500000000"])
        self.assertTrue(changed)
        self.assertEqual(cleaned["noi_dung_giai_trinh"], "Khoản phạt 15.000.000 đồng không được trừ.")

    def test_snapshot_echo_fields_are_left_alone(self):
        draft = {"expenseDescription": "Tiền phạt 1500000000"}
        cleaned, changed = remove_sentences_with_numbers(draft, {"expenseDescription": "x"}, ["1500000000"])
        self.assertFalse(changed)
        self.assertEqual(cleaned, draft)


class DraftKeepsOnlyTraceableContentTests(unittest.TestCase):
    def _reply(self, content: dict):
        return SimpleNamespace(content=json.dumps(content, ensure_ascii=False))

    def test_draft_never_shows_invented_tax_code_or_figures(self):
        invented = {
            "ma_so_thue": "0321546789",
            "ten_doanh_nghiep": "Công ty TNHH Phát triển Hạ tầng Xây dựng A",
            "noi_dung_giai_trinh": (
                "Khoản tiền phạt chậm nộp tờ khai thuế GTGT không được trừ. "
                "Doanh nghiệp đã tạm nộp 100.000.000 đồng."
            ),
            "can_cu_phap_ly": "Luật 67/2025/QH15, Điều 9.",
        }
        with patch("app.modules.drafting.drafter.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [self._reply(invented), self._reply(invented)]
            result = DocumentDrafter.generate_draft(SNAPSHOT, TEMPLATE, LAW, citations=CITATIONS)
        text = json.dumps(result["content"], ensure_ascii=False)
        self.assertNotIn("0321546789", text)
        self.assertNotIn("Hạ tầng", text)
        self.assertNotIn("100.000.000", text)
        self.assertIn("không được trừ", result["content"]["noi_dung_giai_trinh"])
        # The draft stays flagged so the workflow keeps it NOT_READY for review.
        self.assertTrue(result["has_unauthorized_numbers"])

    def test_narrative_made_only_of_invented_figures_falls_back_to_snapshot_facts(self):
        invented = {"noi_dung_giai_trinh": "Số thuế phải nộp là 125.000.000 đồng.", "can_cu_phap_ly": "Luật 67/2025/QH15, Điều 9."}
        with patch("app.modules.drafting.drafter.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [self._reply(invented), self._reply(invented)]
            result = DocumentDrafter.generate_draft(SNAPSHOT, TEMPLATE, LAW, citations=CITATIONS)
        narrative = result["content"]["noi_dung_giai_trinh"]
        self.assertNotIn("125.000.000", narrative)
        self.assertIn("Tiền phạt chậm nộp tờ khai", narrative)


if __name__ == "__main__":
    unittest.main()
