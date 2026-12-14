"""Statutory figures come from the retrieved law, not from constants in code.

Every rule below is a made-up law with figures that differ from the current law (rates 12/18/22%, a 25%
reduction up to 12 tỷ for 2031-2032, a 4th-month filing deadline, a 30-day decision deadline, 7-year loss
carry-forward, 0,05%/ngày late interest). If any calculator used a hidden constant, these tests would fail.
"""

from datetime import date
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.core.cit_math import resolve_statutory_cit_rate  # noqa: E402
from app.core.legal_params import (  # noqa: E402
    parse_filing_periods,
    parse_late_payment_daily_rate,
    parse_loss_carry_years,
    parse_rate_schedule,
    parse_revenue_reduction,
)
from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint  # noqa: E402
from app.modules.rag.calculation.fact_extractor import (  # noqa: E402
    FilingDeadlineFacts,
    FormulaExtraction,
    LatePaymentFacts,
    LossCarryFacts,
    MoneyValue,
    RevenueReductionFacts,
)
from app.modules.rag.calculation.formula_calculator import (  # noqa: E402
    compute_formula_hint,
    evaluate_formula,
    filing_deadline,
)
from app.modules.rag.guardrails import mismatched_bracket_rate, mismatched_reduction_eligibility  # noqa: E402


def _hit(text: str, doc: str = "99/2030/NĐ-CP"):
    return SimpleNamespace(score=0.8, payload={"text_content": text, "document_number": doc})


OTHER_RATES = (
    "1. Thuế suất thuế thu nhập doanh nghiệp là 22%, trừ trường hợp quy định tại khoản 2, 3 Điều này. "
    "2. Thuế suất 12% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 05 tỷ đồng. "
    "3. Thuế suất 18% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 05 tỷ đồng đến không quá 60 tỷ đồng."
)
OTHER_REDUCTION = (
    "Điều 4. Giảm 25% số thuế thu nhập doanh nghiệp phải nộp của kỳ tính thuế năm 2031 và năm 2032 đối với "
    "doanh nghiệp có mức doanh thu hằng năm của năm 2031, năm 2032 không quá 12 tỷ đồng"
)
OTHER_FILING = (
    "a) Chậm nhất là ngày cuối cùng của tháng thứ 04 kể từ ngày kết thúc kỳ quyết toán thuế; "
    "b) Chậm nhất là ngày thứ 30 kể từ ngày người nộp thuế có quyết định về việc giải thể, chia, tách."
)
OTHER_LOSS = "Thời gian chuyển lỗ tính liên tục không quá 07 năm, kể từ năm tiếp theo năm phát sinh lỗ."
OTHER_LATE = "Mức tính tiền chậm nộp bằng 0,05%/ngày tính trên số tiền thuế chậm nộp."


class ParserTests(unittest.TestCase):
    def test_rate_schedule(self):
        schedule = parse_rate_schedule(OTHER_RATES)
        self.assertEqual(schedule.general_rate, 22)
        self.assertEqual(schedule.rates, {12, 18, 22})

    def test_reduction(self):
        rule = parse_revenue_reduction(OTHER_REDUCTION)
        self.assertEqual((rule.rate_pct, rule.revenue_limit, rule.tax_years), (25, 12e9, frozenset({2031, 2032})))

    def test_filing_loss_and_late_rate(self):
        periods = parse_filing_periods(OTHER_FILING)
        self.assertEqual((periods.months_after_year_end, periods.days_after_decision), (4, 30))
        self.assertEqual(parse_loss_carry_years(OTHER_LOSS), 7)
        self.assertAlmostEqual(parse_late_payment_daily_rate(OTHER_LATE), 0.0005)

    def test_nothing_is_assumed_without_the_rule(self):
        unrelated = "Doanh nghiệp phải lưu giữ hóa đơn, chứng từ theo quy định."
        self.assertEqual(parse_rate_schedule(unrelated).rates, set())
        self.assertIsNone(parse_revenue_reduction(unrelated))
        self.assertEqual((parse_filing_periods(unrelated).months_after_year_end, parse_filing_periods(unrelated).days_after_decision), (None, None))
        self.assertIsNone(parse_loss_carry_years(unrelated))
        self.assertIsNone(parse_late_payment_daily_rate(unrelated))
        self.assertIsNone(resolve_statutory_cit_rate(2e9, unrelated))

    def test_personal_income_tax_reduction_is_not_read_as_cit(self):
        pit = (
            "Giảm 30% số thuế thu nhập cá nhân phải nộp của kỳ tính thuế năm 2031 đối với cá nhân có doanh thu "
            "không quá 12 tỷ đồng"
        )
        self.assertIsNone(parse_revenue_reduction(pit))


class CalculatorsFollowTheLawTests(unittest.TestCase):
    def test_rate_brackets(self):
        self.assertEqual(resolve_statutory_cit_rate(4e9, OTHER_RATES), 12)
        self.assertEqual(resolve_statutory_cit_rate(5e9, OTHER_RATES), 12)
        self.assertEqual(resolve_statutory_cit_rate(40e9, OTHER_RATES), 18)
        self.assertEqual(resolve_statutory_cit_rate(70e9, OTHER_RATES), 22)

    def test_tax_with_other_rates_and_reduction(self):
        q = "Doanh thu 9 tỷ, thu nhập tính thuế 400 triệu, được giảm 25% thì thuế TNDN phải nộp bao nhiêu?"
        hint = compute_chat_cit_hint(q, [_hit(OTHER_RATES), _hit(OTHER_REDUCTION)])
        # 400 triệu × 18% = 72 triệu; reduced by 25% = 54 triệu.
        self.assertIn("72 triệu", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "54 triệu đồng")

    def test_revenue_above_the_other_limit(self):
        q = "Doanh thu 13 tỷ, thu nhập tính thuế 400 triệu, được giảm 25% thì thuế TNDN phải nộp bao nhiêu?"
        hint = compute_chat_cit_hint(q, [_hit(OTHER_RATES), _hit(OTHER_REDUCTION)])
        self.assertIn("vượt 12 tỷ đồng", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "72 triệu đồng")

    def test_stated_tax_reduction_for_a_covered_and_an_uncovered_year(self):
        covered = "Doanh thu năm 2032 là 11 tỷ, số thuế TNDN phải nộp 80 triệu, được giảm 25% thì còn nộp bao nhiêu?"
        ext_covered = FormulaExtraction(
            formula="revenue_reduction",
            asks_concrete_calculation=True,
            revenue_reduction=RevenueReductionFacts(
                revenue=MoneyValue(value=11, unit="tỷ"),
                tax_before_reduction=MoneyValue(value=80, unit="triệu"),
                tax_year=2032,
            ),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext_covered):
            self.assertEqual(compute_formula_hint(covered, [_hit(OTHER_REDUCTION)]).expected_tax_label, "60 triệu đồng")

        uncovered = "Doanh thu năm 2033 là 11 tỷ, số thuế TNDN phải nộp 80 triệu, được giảm 25% thì còn nộp bao nhiêu?"
        ext_uncovered = FormulaExtraction(
            formula="revenue_reduction",
            asks_concrete_calculation=True,
            revenue_reduction=RevenueReductionFacts(
                revenue=MoneyValue(value=11, unit="tỷ"),
                tax_before_reduction=MoneyValue(value=80, unit="triệu"),
                tax_year=2033,
            ),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext_uncovered):
            hint = compute_formula_hint(uncovered, [_hit(OTHER_REDUCTION)])
        self.assertIn("KHÔNG đủ điều kiện", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "80 triệu đồng")

    def test_filing_deadlines(self):
        self.assertEqual(filing_deadline(date(2030, 12, 31), months_after_year_end=4), date(2031, 4, 30))
        q1 = "Năm tài chính kết thúc ngày 31/12/2030, hạn nộp hồ sơ quyết toán chậm nhất là ngày nào?"
        ext1 = FormulaExtraction(
            formula="filing_deadline",
            asks_concrete_calculation=True,
            filing_deadline=FilingDeadlineFacts(fiscal_year_end="2030-12-31"),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext1):
            self.assertIn("30/04/2031", compute_formula_hint(q1, [_hit(OTHER_FILING)]).prompt_block)

        q2 = "Công ty có quyết định giải thể ngày 01/03/2031 thì hạn nộp hồ sơ quyết toán thuế là ngày nào?"
        ext2 = FormulaExtraction(
            formula="filing_deadline",
            asks_concrete_calculation=True,
            filing_deadline=FilingDeadlineFacts(event_type="decision", decision_date="2031-03-01"),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext2):
            hint = compute_formula_hint(q2, [_hit(OTHER_FILING)])
        self.assertIn("31/03/2031", hint.prompt_block)
        self.assertIn("ngày thứ 30", hint.prompt_block)

    def test_loss_carry_years(self):
        q = "Khoản lỗ năm 2025 của công ty được chuyển đến năm nào?"
        ext = FormulaExtraction(
            formula="loss_carry",
            asks_concrete_calculation=True,
            loss_carry=LossCarryFacts(loss_year=2025),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext):
            hint = compute_formula_hint(q, [_hit(OTHER_LOSS)])
        self.assertIn("2032", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "2032")

    def test_late_payment_rate(self):
        q = "Công ty nộp chậm 100 triệu tiền thuế TNDN 10 ngày, tiền chậm nộp là bao nhiêu?"
        ext = FormulaExtraction(
            formula="late_payment",
            asks_concrete_calculation=True,
            late_payment=LatePaymentFacts(tax_amount=MoneyValue(value=100, unit="triệu"), late_days=10),
        )
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext):
            hint = compute_formula_hint(q, [_hit(OTHER_LATE)])
        self.assertIn("500.000 đồng", hint.prompt_block)

    def test_no_rule_no_calculation(self):
        unrelated = [_hit("Doanh nghiệp phải lưu giữ hóa đơn, chứng từ theo quy định.")]
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts") as mock_ext:
            self.assertIsNone(evaluate_formula("Nộp chậm 100 triệu 10 ngày, tiền chậm nộp bao nhiêu?", unrelated))
            self.assertIsNone(evaluate_formula("Khoản lỗ năm 2025 được chuyển đến năm nào?", unrelated))
            mock_ext.assert_not_called()


class GuardrailsFollowTheLawTests(unittest.TestCase):
    def test_bracket_check_uses_the_law_rates(self):
        q = "Doanh thu 40 tỷ thì thuế suất TNDN là bao nhiêu?"
        self.assertIsNotNone(mismatched_bracket_rate(q, "Thuế suất là 12% [1].", [_hit(OTHER_RATES)]))
        self.assertIsNone(mismatched_bracket_rate(q, "Thuế suất là 18% [1].", [_hit(OTHER_RATES)]))

    def test_reduction_check_uses_the_law_limit(self):
        q = "Doanh thu 13 tỷ thì có được giảm thuế TNDN không?"
        note = mismatched_reduction_eligibility(q, "Doanh nghiệp được giảm 25% [1].", [_hit(OTHER_REDUCTION)])
        self.assertIn("12 tỷ đồng", note)
        self.assertIsNone(
            mismatched_reduction_eligibility(
                "Doanh thu 11 tỷ thì có được giảm thuế TNDN không?",
                "Doanh nghiệp được giảm 25% [1].",
                [_hit(OTHER_REDUCTION)],
            )
        )


if __name__ == "__main__":
    unittest.main()
