"""Draft replies that are cut off or wrapped are recovered instead of failing with 502.

Examples here are written for these rules and are not taken from the evaluation set.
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

from app.modules.drafting.draft_json import parse_draft_reply  # noqa: E402
from app.modules.drafting.drafter import DocumentDrafter  # noqa: E402


class DraftJsonTests(unittest.TestCase):
    def test_reply_cut_off_keeps_its_complete_fields(self):
        raw = '```json\n{\n  "noi_dung_giai_trinh": "Chi thuê kho được trừ.",\n  "dong_1": "0",\n  "dong_2": "Chi ph'
        reply = parse_draft_reply(raw)
        self.assertTrue(reply.truncated)
        self.assertEqual(reply.content, {"noi_dung_giai_trinh": "Chi thuê kho được trừ.", "dong_1": "0"})

    def test_text_around_the_object_and_raw_line_breaks_are_accepted(self):
        reply = parse_draft_reply('Đây là bản nháp:\n{"noi_dung_giai_trinh": "Dòng một\nDòng hai"}\nHết.')
        self.assertFalse(reply.truncated)
        self.assertEqual(reply.content, {"noi_dung_giai_trinh": "Dòng một\nDòng hai"})

    def test_braces_inside_strings_do_not_end_the_object(self):
        reply = parse_draft_reply('{"noi_dung_giai_trinh": "Công thức {A} = B, C", "x": "1"}')
        self.assertEqual(reply.content, {"noi_dung_giai_trinh": "Công thức {A} = B, C", "x": "1"})

    def test_no_object_is_not_repaired(self):
        self.assertIsNone(parse_draft_reply("không có JSON").content)
        self.assertIsNone(parse_draft_reply('{"noi_dung_giai_trinh": "cắt ngay trường đầu').content)


SNAPSHOT = {"companyName": "Công ty TNHH Kho Vận Gió", "taxCode": "0401234567", "amount": 45000000}
TEMPLATE = [{"id": "noi_dung_giai_trinh", "label": "Nội dung", "required": True}]
LAW = "Nghị định 80/2025/NĐ-CP, Điều 6: chi thuê kho bãi phục vụ sản xuất được trừ khi có hợp đồng thuê."
CITATIONS = [{"document_number": "80/2025/NĐ-CP", "article": "Điều 6"}]


class DraftTruncationTests(unittest.TestCase):
    def test_cut_off_draft_is_drafted_again_with_a_shorter_note(self):
        cut = SimpleNamespace(content='{"noi_dung_giai_trinh": "Chi thuê kho được trừ.", "dong_1": "Chi')
        good = SimpleNamespace(content=json.dumps({"noi_dung_giai_trinh": "Chi thuê kho có hợp đồng được trừ."}))
        with patch("app.modules.drafting.drafter.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [cut, good]
            result = DocumentDrafter.generate_draft(SNAPSHOT, TEMPLATE, LAW, citations=CITATIONS)
        self.assertIn("bị cắt giữa chừng", mock_llm.invoke.call_args_list[1].args[0])
        self.assertEqual(result["content"]["noi_dung_giai_trinh"], "Chi thuê kho có hợp đồng được trừ.")
        self.assertNotIn("AI_DRAFT_TRUNCATED", [i.code for i in result["issues"]])

    def test_cut_off_twice_keeps_complete_fields_with_a_warning(self):
        cut = SimpleNamespace(content='{"noi_dung_giai_trinh": "Chi thuê kho được trừ.", "dong_1": "Chi')
        with patch("app.modules.drafting.drafter.llm_model") as mock_llm:
            mock_llm.invoke.side_effect = [cut, cut]
            result = DocumentDrafter.generate_draft(SNAPSHOT, TEMPLATE, LAW, citations=CITATIONS)
        self.assertEqual(result["content"]["noi_dung_giai_trinh"], "Chi thuê kho được trừ.")
        self.assertIn("AI_DRAFT_TRUNCATED", [i.code for i in result["issues"]])


if __name__ == "__main__":
    unittest.main()
