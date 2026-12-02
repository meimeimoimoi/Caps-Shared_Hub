"""A letter explaining a non-deductible expense must not ask for it to be deducted (SH-01)."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.modules.drafting.validators import deductibility_reversed  # noqa: E402

LETTER_SCHEMA = [
    {"id": "amount", "label": "Số tiền không được trừ", "type": "money", "semanticRole": "expense_amount"},
    {"id": "explanation", "label": "Nội dung giải trình", "type": "textarea", "fillMode": "ai_narrative"},
]
RETURN_SCHEMA = [
    {"id": "nonDeductible", "label": "Chi phí không được trừ", "type": "money", "semanticRole": "non_deductible_expense"},
    {"id": "notes", "label": "Thuyết minh", "type": "textarea", "fillMode": "ai_narrative"},
]


class DeductibilityReversedTests(unittest.TestCase):
    def test_asking_to_deduct_a_penalty_is_reversed(self):
        draft = {"explanation": "Công ty kính đề nghị cơ quan thuế cho khoản tiền phạt 15.000.000 đồng được trừ [1]."}
        self.assertTrue(deductibility_reversed(draft, LETTER_SCHEMA))

    def test_calling_it_deductible_without_any_denial_is_reversed(self):
        draft = {"explanation": "Khoản tiền phạt là chi phí được trừ khi xác định thu nhập chịu thuế."}
        self.assertTrue(deductibility_reversed(draft, LETTER_SCHEMA))

    def test_explaining_why_it_is_not_deductible_passes(self):
        draft = {
            "explanation": (
                "Công ty xin giải trình khoản tiền phạt không được trừ. Theo quy định, chỉ các khoản chi có hóa đơn "
                "được trừ; tiền phạt vi phạm hành chính không được tính vào chi phí được trừ."
            )
        }
        self.assertFalse(deductibility_reversed(draft, LETTER_SCHEMA))

    def test_other_templates_are_not_checked(self):
        draft = {"notes": "Chi phí được trừ gồm tiền lương và khấu hao."}
        self.assertFalse(deductibility_reversed(draft, RETURN_SCHEMA))


if __name__ == "__main__":
    unittest.main()
