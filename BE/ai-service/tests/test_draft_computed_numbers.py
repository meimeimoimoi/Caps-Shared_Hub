"""Figures that workflow computes from template formulas arrive in the snapshot and count as the taxpayer's data."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.modules.drafting.validators import find_unauthorized_draft_numbers  # noqa: E402

# E3 of the drafting evaluation after workflow's TemplateFields.Compute: assessable and taxable income written in
SNAPSHOT = {
    "companyName": "Công ty TNHH Thử Nghiệm",
    "taxYear": 2026,
    "annualRevenue": 2800000000,
    "A1": 400000000,
    "nonDeductible": 20000000,
    "lossCarried": 50000000,
    "taxRate": "15",
    "assessableIncome": 420000000,
    "taxableIncome": 370000000,
    "taxAmount": 55500000,
}


class ComputedNumbersTests(unittest.TestCase):
    def _unauthorized(self, notes: str) -> list[str]:
        return find_unauthorized_draft_numbers({"notes": notes}, SNAPSHOT, None, [], "")

    def test_computed_figures_are_not_flagged(self):
        notes = (
            "Thu nhập chịu thuế 420.000.000 đồng, thu nhập tính thuế 370.000.000 đồng, "
            "thuế phải nộp 55.500.000 đồng."
        )
        self.assertEqual(self._unauthorized(notes), [])

    def test_a_figure_outside_the_snapshot_is_still_flagged(self):
        self.assertNotEqual(self._unauthorized("Thuế phải nộp 74.000.000 đồng."), [])


if __name__ == "__main__":
    unittest.main()
