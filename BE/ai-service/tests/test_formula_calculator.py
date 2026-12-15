"""Formulas the code computes so the model only phrases the result (filing deadline, loss carry-forward,
late-payment interest, loan interest on unpaid charter capital, the 2026 30% reduction).

Every amount, date and question below is made up for these tests; none comes from the evaluation
set. Edge cases: fiscal years that do not follow the calendar year, February of a leap year,
and revenue exactly at the 10 tỷ limit.
"""

from datetime import date
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.core.legal_params import FilingPeriods, RevenueReduction  # noqa: E402
from app.modules.rag.calculation.cit_calculator import compute_chat_cit_hint  # noqa: E402
from app.modules.rag.calculation.fact_extractor import (  # noqa: E402
    CharterInterestFacts,
    FilingDeadlineFacts,
    FormulaExtraction,
    LatePaymentFacts,
    LoanItem,
    LossCarryFacts,
    MoneyValue,
    RevenueReductionFacts,
    YearAmount,
)
from app.modules.rag.calculation.formula_calculator import (  # noqa: E402
    MISSING_FACTS,
    MissingFacts,
    _eval_charter_interest,
    _eval_filing_deadline,
    _eval_late_payment,
    _eval_loss_carry,
    _eval_revenue_reduction,
    carry_forward_loss,
    compute_formula_hint,
    detect_missing_formula_facts,
    evaluate_formula,
    filing_deadline,
    late_payment_days,
    late_payment_interest,
    non_deductible_loan_interest,
)
from app.modules.rag.generation.generator import GroundedGenerator  # noqa: E402
from app.modules.rag.guardrails import (  # noqa: E402
    affirms_unsupported_premise,
    find_ungrounded_numbers,
    missing_verified_tax_note,
)
from app.schemas.statuses import AnswerStatus  # noqa: E402


def _hit(text: str, doc: str = "320/2025/NĐ-CP"):
    return SimpleNamespace(score=0.8, payload={"text_content": text, "document_number": doc})


FILING_RULE = (
    "a) Hồ sơ quyết toán thuế năm nộp chậm nhất là ngày cuối cùng của tháng thứ 03 kể từ ngày kết thúc "
    "năm dương lịch hoặc năm tài chính. b) Trường hợp có quyết định giải thể, chia, tách, chấm dứt hoạt động "
    "thì nộp chậm nhất là ngày thứ 45 kể từ ngày có quyết định."
)
LOSS_RULE = "Số lỗ được chuyển liên tục, thời gian chuyển lỗ không quá 05 năm kể từ năm tiếp theo năm phát sinh lỗ."
LATE_RULE = "Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp."
LATE_RULE_WITH_DAYS = (
    LATE_RULE + " Thời gian tính tiền chậm nộp kể từ ngày tiếp theo ngày hết thời hạn nộp đến ngày liền kề trước "
    "ngày số tiền thuế đã nộp vào ngân sách nhà nước."
)
INTEREST_RULE = (
    "Chi trả lãi tiền vay tương ứng với phần vốn điều lệ còn thiếu theo tiến độ góp vốn không được trừ; "
    "trường hợp có nhiều khoản vay thì tính theo tỷ lệ vốn điều lệ còn thiếu trên tổng số tiền vay nhân tổng lãi vay."
)
REDUCTION_RULE = (
    "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp của kỳ tính thuế năm 2026 đối với doanh nghiệp có tổng "
    "doanh thu năm 2026 không quá 10 tỷ đồng."
)
RATES = (
    "Thuế suất thuế thu nhập doanh nghiệp là 20%. Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu "
    "năm không quá 03 tỷ đồng. Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ "
    "đồng đến không quá 50 tỷ đồng."
)

MONTHS, DAYS, LOSS_YEARS, DAILY = 3, 45, 5, 0.0003
PERIODS = FilingPeriods(months_after_year_end=MONTHS, days_after_decision=DAYS)
REDUCTION = RevenueReduction(30, 10e9, frozenset({2026}))


class FilingDeadlineRuleTests(unittest.TestCase):
    def test_calendar_year_end(self):
        self.assertEqual(filing_deadline(date(2027, 12, 31), months_after_year_end=MONTHS), date(2028, 3, 31))

    def test_fiscal_year_not_following_calendar_year(self):
        self.assertEqual(filing_deadline(date(2027, 6, 30), months_after_year_end=MONTHS), date(2027, 9, 30))
        self.assertEqual(filing_deadline(date(2025, 10, 31), months_after_year_end=MONTHS), date(2026, 1, 31))

    def test_deadline_in_february_of_leap_and_common_years(self):
        self.assertEqual(filing_deadline(date(2027, 11, 30), months_after_year_end=MONTHS), date(2028, 2, 29))
        self.assertEqual(filing_deadline(date(2026, 11, 30), months_after_year_end=MONTHS), date(2027, 2, 28))

    def test_45th_day_after_a_decision(self):
        self.assertEqual(filing_deadline(decision_date=date(2027, 1, 20), days_after_decision=DAYS), date(2027, 3, 6))
        self.assertEqual(filing_deadline(decision_date=date(2028, 1, 25), days_after_decision=DAYS), date(2028, 3, 10))

    def test_needs_a_date(self):
        with self.assertRaises(ValueError):
            filing_deadline()


class FilingDeadlineHintTests(unittest.TestCase):
    CHUNKS = [_hit(FILING_RULE, "252/2026/NĐ-CP")]

    def test_fiscal_year_range(self):
        hint = _eval_filing_deadline(FilingDeadlineFacts(fiscal_year_end="2027-09-30"), PERIODS)
        self.assertIn("31/12/2027", hint.prompt_block)
        self.assertIn((31, 12), hint.authorized_dates)

    def test_leap_february_deadline(self):
        q = "Năm tài chính kết thúc ngày 30/11/2027, hạn nộp hồ sơ quyết toán chậm nhất là ngày nào?"
        hint = _eval_filing_deadline(FilingDeadlineFacts(fiscal_year_end="2027-11-30"), PERIODS)
        self.assertIn("29/02/2028", hint.prompt_block)
        answer = "Hạn nộp hồ sơ quyết toán chậm nhất là ngày 29/02/2028 [1]."
        self.assertEqual(find_ungrounded_numbers(q, answer, self.CHUNKS, period_str="2027", calc_hint=hint), [])
        self.assertIsNone(missing_verified_tax_note(answer, hint))

    def test_tax_year_without_explicit_end_date_uses_31_december(self):
        hint = _eval_filing_deadline(FilingDeadlineFacts(fiscal_year=2028), PERIODS)
        self.assertIn("31/03/2029", hint.prompt_block)

    def test_non_calendar_year_without_end_date_asks_back(self):
        result = _eval_filing_deadline(
            FilingDeadlineFacts(fiscal_year=2027, non_calendar_fiscal_year=True), PERIODS
        )
        self.assertIsInstance(result, MissingFacts)

    def test_dissolution_decision(self):
        hint = _eval_filing_deadline(
            FilingDeadlineFacts(event_type="decision", decision_date="2028-01-25"), PERIODS
        )
        self.assertIn("10/03/2028", hint.prompt_block)
        self.assertIn("ngày thứ 45", hint.prompt_block)

    def test_quarterly_payment_is_not_this_rule(self):
        self.assertIsNone(_eval_filing_deadline(FilingDeadlineFacts(is_quarterly=True, fiscal_year=2027), PERIODS))

    def test_correct_and_wrong_premise_dates(self):
        q_ok = "Hạn nộp hồ sơ quyết toán năm tài chính 2027 là ngày 31/3/2028 đúng không?"
        hint_ok = _eval_filing_deadline(
            FilingDeadlineFacts(fiscal_year=2027, proposed_deadline="2028-03-31"), PERIODS
        )
        self.assertIn("KHỚP", hint_ok.prompt_block)
        self.assertIsNotNone(affirms_unsupported_premise(q_ok, "Đúng [1].", self.CHUNKS))
        self.assertIsNone(affirms_unsupported_premise(q_ok, "Đúng [1].", self.CHUNKS, calc_hint=hint_ok))

        q_bad = "Hạn nộp hồ sơ quyết toán năm tài chính 2027 là ngày 15/4/2028 đúng không?"
        hint_bad = _eval_filing_deadline(
            FilingDeadlineFacts(fiscal_year=2027, proposed_deadline="2028-04-15"), PERIODS
        )
        self.assertIn("KHÔNG khớp", hint_bad.prompt_block)
        self.assertIsNotNone(affirms_unsupported_premise(q_bad, "Đúng [1].", self.CHUNKS, calc_hint=hint_bad))


class LossCarryRuleTests(unittest.TestCase):
    def test_used_part_and_current_year(self):
        result = carry_forward_loss(2023, 700e6, already_used=250e6, current_year=2025, current_income=300e6, max_years=LOSS_YEARS)
        self.assertEqual((result.first_year, result.last_year), (2024, 2028))
        self.assertEqual(result.deductible_now, 300e6)
        self.assertEqual(result.remaining_after, 150e6)
        self.assertFalse(result.expired)

    def test_window_closed(self):
        result = carry_forward_loss(2020, 500e6, current_year=2026, current_income=900e6, max_years=LOSS_YEARS)
        self.assertTrue(result.expired)
        self.assertEqual((result.deductible_now, result.forfeited), (0.0, 500e6))

    def test_last_year_forfeits_the_rest(self):
        result = carry_forward_loss(2021, 400e6, current_year=2026, current_income=100e6, max_years=LOSS_YEARS)
        self.assertEqual((result.deductible_now, result.forfeited), (100e6, 300e6))

    def test_invalid_inputs(self):
        with self.assertRaises(ValueError):
            carry_forward_loss(2024, 0, max_years=LOSS_YEARS)
        with self.assertRaises(ValueError):
            carry_forward_loss(2024, 100e6, current_year=2024, max_years=LOSS_YEARS)


class LossCarryHintTests(unittest.TestCase):
    def test_amount_used_this_year(self):
        facts = LossCarryFacts(
            loss_year=2024,
            loss_amount=MoneyValue(value=600, unit="triệu"),
            already_used=MoneyValue(value=220, unit="triệu"),
            incomes=[YearAmount(year=2026, amount=MoneyValue(value=500, unit="triệu"))],
            asks_amount=True,
        )
        hint = _eval_loss_carry(facts, LOSS_YEARS)
        self.assertIn("380 triệu", hint.prompt_block)
        self.assertIn("2029", hint.prompt_block)
        self.assertIn("380", hint.expected_tax_numbers)

    def test_expired_loss_without_amount(self):
        hint = _eval_loss_carry(LossCarryFacts(loss_year=2019, target_year=2026), LOSS_YEARS)
        self.assertIn("2024", hint.prompt_block)
        self.assertIn("KHÔNG còn được chuyển", hint.prompt_block)

    def test_missing_loss_year_asks_back(self):
        missing = _eval_loss_carry(
            LossCarryFacts(
                loss_amount=MoneyValue(value=450, unit="triệu"),
                incomes=[YearAmount(year=2026, amount=MoneyValue(value=200, unit="triệu"))],
                asks_amount=True,
            ),
            LOSS_YEARS,
        )
        self.assertEqual(missing.status, MISSING_FACTS)
        self.assertIn("năm phát sinh lỗ", missing.message)


class LatePaymentTests(unittest.TestCase):
    def test_rule(self):
        self.assertEqual(late_payment_interest(180e6, 17, DAILY), 918_000)
        self.assertEqual(late_payment_interest(50e6, 0, DAILY), 0)

    def test_days_between_dates(self):
        self.assertEqual(late_payment_days(date(2027, 3, 31), date(2027, 4, 12)), 11)
        self.assertEqual(late_payment_days(date(2028, 2, 20), date(2028, 3, 3)), 11)
        self.assertEqual(late_payment_days(date(2027, 3, 31), date(2027, 3, 31)), 0)

    def test_hint_from_day_count(self):
        q = "Công ty nộp chậm 240 triệu tiền thuế TNDN 15 ngày, tiền chậm nộp là bao nhiêu?"
        hint = _eval_late_payment(
            LatePaymentFacts(tax_amount=MoneyValue(value=240, unit="triệu"), late_days=15),
            DAILY,
            LATE_RULE.lower(),
        )
        self.assertIn("1,08 triệu đồng", hint.prompt_block)
        answer = "Tiền chậm nộp = 240 triệu × 0,03%/ngày × 15 ngày = 1.080.000 đồng [1]."
        self.assertEqual(find_ungrounded_numbers(q, answer, [_hit(LATE_RULE)], calc_hint=hint), [])
        self.assertIsNone(missing_verified_tax_note(answer, hint))

    def test_hint_from_two_dates_when_law_gives_the_count(self):
        hint = _eval_late_payment(
            LatePaymentFacts(
                tax_amount=MoneyValue(value=90, unit="triệu"),
                due_date="2027-03-31",
                paid_date="2027-04-12",
            ),
            DAILY,
            LATE_RULE_WITH_DAYS.lower(),
        )
        self.assertIn("11 ngày", hint.prompt_block)
        self.assertIn("297.000 đồng", hint.prompt_block)

    def test_dates_without_the_counting_rule_are_not_guessed(self):
        res = _eval_late_payment(
            LatePaymentFacts(
                tax_amount=MoneyValue(value=90, unit="triệu"),
                due_date="2027-03-31",
                paid_date="2027-04-12",
            ),
            DAILY,
            LATE_RULE.lower(),
        )
        self.assertIsNone(res)

    def test_missing_days_asks_back(self):
        missing = _eval_late_payment(
            LatePaymentFacts(tax_amount=MoneyValue(value=120, unit="triệu")),
            DAILY,
            LATE_RULE.lower(),
        )
        self.assertIsInstance(missing, MissingFacts)
        self.assertIn("số ngày chậm nộp", missing.message)

    def test_rule_question_without_digits_skips_extractor(self):
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts") as mock_ext:
            self.assertIsNone(detect_missing_formula_facts("Tiền chậm nộp được tính thế nào?", [_hit(LATE_RULE)]))
            mock_ext.assert_not_called()


class CharterInterestTests(unittest.TestCase):
    CHUNKS = [_hit(INTEREST_RULE)]

    def test_rule_single_and_several_loans(self):
        self.assertEqual(non_deductible_loan_interest(1.5e9, [4e9], 320e6).non_deductible, 120e6)
        self.assertEqual(non_deductible_loan_interest(3e9, [2e9], 150e6).non_deductible, 150e6)
        several = non_deductible_loan_interest(2e9, [3e9, 5e9], 640e6)
        self.assertEqual((several.ratio, several.non_deductible), (0.25, 160e6))
        self.assertEqual(non_deductible_loan_interest(0, [3e9], 90e6).non_deductible, 0)

    def test_single_loan_hint(self):
        facts = CharterInterestFacts(
            charter_capital=MoneyValue(value=10, unit="tỷ"),
            contributed_capital=MoneyValue(value=7, unit="tỷ"),
            loans=[LoanItem(principal=MoneyValue(value=6, unit="tỷ"), interest=MoneyValue(value=540, unit="triệu"))],
        )
        hint = _eval_charter_interest(facts)
        self.assertIn("270 triệu", hint.prompt_block)
        self.assertIn("270", hint.expected_tax_numbers)

    def test_several_loans_hint_and_null_principal_safe(self):
        q = (
            "Công ty còn thiếu 2 tỷ vốn điều lệ phải góp. Trong năm có khoản vay 3 tỷ và khoản vay 5 tỷ, "
            "tổng lãi vay 640 triệu. Lãi vay không được trừ bao nhiêu?"
        )
        facts = CharterInterestFacts(
            capital_shortfall=MoneyValue(value=2, unit="tỷ"),
            loans=[
                LoanItem(principal=MoneyValue(value=3, unit="tỷ")),
                LoanItem(principal=MoneyValue(value=5, unit="tỷ")),
                LoanItem(principal=None),
            ],
            total_interest=MoneyValue(value=640, unit="triệu"),
        )
        hint = _eval_charter_interest(facts)
        self.assertIn("25%", hint.prompt_block)
        self.assertIn("160 triệu", hint.prompt_block)
        answer = "Lãi vay không được trừ = 2 tỷ / 8 tỷ × 640 triệu = 160 triệu đồng (25%) [1]."
        self.assertEqual(find_ungrounded_numbers(q, answer, self.CHUNKS, calc_hint=hint), [])

    def test_interest_from_rate_and_term(self):
        facts = CharterInterestFacts(
            charter_capital=MoneyValue(value=5, unit="tỷ"),
            contributed_capital=MoneyValue(value=4, unit="tỷ"),
            loans=[LoanItem(principal=MoneyValue(value=2, unit="tỷ"), annual_rate_pct=9.0, months=8)],
        )
        self.assertIn("60 triệu", _eval_charter_interest(facts).prompt_block)

    def test_missing_interest_asks_back(self):
        facts = CharterInterestFacts(
            charter_capital=MoneyValue(value=8, unit="tỷ"),
            contributed_capital=MoneyValue(value=5, unit="tỷ"),
            loans=[LoanItem(principal=MoneyValue(value=4, unit="tỷ"))],
        )
        res = _eval_charter_interest(facts)
        self.assertIsInstance(res, MissingFacts)
        self.assertIn("lãi vay", res.message)


class RevenueReductionTests(unittest.TestCase):
    CHUNKS = [_hit(REDUCTION_RULE, "398/2026/NĐ-CP")]

    def test_rule_with_revenue_exactly_at_the_limit(self):
        at_limit = REDUCTION.reduce(96e6, 10e9)
        self.assertTrue(at_limit.eligible)
        self.assertEqual((at_limit.reduction, at_limit.tax_after), (28.8e6, 67.2e6))
        self.assertFalse(REDUCTION.reduce(96e6, 10_000_000_001).eligible)
        self.assertFalse(REDUCTION.reduce(96e6, 6e9, tax_year=2027).eligible)

    def test_stated_tax_hint_gives_before_and_after(self):
        facts = RevenueReductionFacts(
            revenue=MoneyValue(value=10, unit="tỷ"),
            tax_before_reduction=MoneyValue(value=96, unit="triệu"),
            tax_year=2026,
        )
        hint = _eval_revenue_reduction(facts, REDUCTION)
        self.assertIn("trước giảm = 96 triệu", hint.prompt_block)
        self.assertIn("sau giảm = 67,2 triệu", hint.prompt_block)
        ext = FormulaExtraction(
            formula="revenue_reduction",
            asks_concrete_calculation=True,
            revenue_reduction=facts,
        )
        q = "Doanh thu năm 2026 là 10 tỷ, số thuế TNDN phải nộp 96 triệu, được giảm 30% thì còn nộp bao nhiêu?"
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext):
            self.assertEqual(compute_formula_hint(q, self.CHUNKS).expected_tax_label, hint.expected_tax_label)

    def test_revenue_confused_as_tax_before_reduction_is_ignored(self):
        # Guard against extractor copying revenue (6 tỷ) into tax_before_reduction.
        facts = RevenueReductionFacts(
            revenue=MoneyValue(value=6, unit="tỷ"),
            tax_before_reduction=MoneyValue(value=6, unit="tỷ"),
            tax_year=2026,
        )
        hint = _eval_revenue_reduction(facts, REDUCTION)
        self.assertIn("ĐỦ điều kiện", hint.prompt_block)
        self.assertNotIn("4,2 tỷ", hint.prompt_block)

    def test_revenue_above_limit_keeps_the_tax(self):
        hint = _eval_revenue_reduction(
            RevenueReductionFacts(
                revenue=MoneyValue(value=10.5, unit="tỷ"),
                tax_before_reduction=MoneyValue(value=96, unit="triệu"),
                tax_year=2026,
            ),
            REDUCTION,
        )
        self.assertIn("KHÔNG đủ điều kiện", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "96 triệu đồng")

    def test_missing_revenue_asks_back(self):
        res = _eval_revenue_reduction(
            RevenueReductionFacts(tax_before_reduction=MoneyValue(value=80, unit="triệu"), tax_year=2026),
            REDUCTION,
        )
        self.assertIsInstance(res, MissingFacts)
        self.assertIn("doanh thu", res.message)

    def test_taxable_income_above_limit_is_not_reduced(self):
        q = "Doanh thu 12 tỷ, thu nhập tính thuế 500 triệu, được giảm 30% thì thuế TNDN phải nộp bao nhiêu?"
        hint = compute_chat_cit_hint(q, [_hit(RATES), self.CHUNKS[0]])
        self.assertIn("KHÔNG được giảm 30%", hint.prompt_block)
        self.assertEqual(hint.expected_tax_label, "85 triệu đồng")

    def test_taxable_income_without_revenue_keeps_reduction_conditional(self):
        q = "Thu nhập tính thuế 400 triệu, thuế suất 20%, được giảm 30% thì thuế TNDN phải nộp bao nhiêu?"
        hint = compute_chat_cit_hint(q, [_hit(RATES), self.CHUNKS[0]])
        self.assertIn("80 triệu", hint.prompt_block)
        self.assertIn("56 triệu", hint.prompt_block)
        self.assertIn("Nếu doanh thu", hint.prompt_block)


class GeneratorWiringTests(unittest.TestCase):
    def test_formula_hint_reaches_the_prompt_and_answer_passes(self):
        q = "Công ty nộp chậm 240 triệu tiền thuế TNDN 15 ngày, tiền chậm nộp là bao nhiêu?"
        answer = json.dumps(
            {"answerable": True, "used_sources": [1], "conclusion": "Tiền chậm nộp là 1.080.000 đồng [1]."},
            ensure_ascii=False,
        )
        ext = FormulaExtraction(
            formula="late_payment",
            asks_concrete_calculation=True,
            late_payment=LatePaymentFacts(tax_amount=MoneyValue(value=240, unit="triệu"), late_days=15),
        )
        with (
            patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext),
            patch("app.modules.rag.generation.generator.llm_model") as mock_llm,
        ):
            mock_llm.invoke.return_value = SimpleNamespace(content=answer)
            result = GroundedGenerator.generate_answer(q, [_hit(LATE_RULE, "108/2025/QH15")], "2026")
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED)
        self.assertIn("1,08 triệu đồng", mock_llm.invoke.call_args_list[0].args[0])
        self.assertEqual(mock_llm.invoke.call_count, 1)

    def test_missing_facts_return_clarification_without_calling_the_model(self):
        q = "Công ty nộp chậm tiền thuế 120 triệu, tiền chậm nộp là bao nhiêu?"
        ext = FormulaExtraction(
            formula="late_payment",
            asks_concrete_calculation=True,
            late_payment=LatePaymentFacts(tax_amount=MoneyValue(value=120, unit="triệu")),
        )
        with (
            patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts", return_value=ext),
            patch("app.modules.rag.generation.generator.llm_model") as mock_llm,
        ):
            result = GroundedGenerator.generate_answer(q, [_hit(LATE_RULE)], "2026")
        self.assertEqual(result["answer_status"], AnswerStatus.NEED_CLARIFICATION)
        mock_llm.invoke.assert_not_called()

    def test_fast_gate_skips_extractor_for_unrelated_theory_question(self):
        with patch("app.modules.rag.calculation.formula_calculator.extract_formula_facts") as mock_ext:
            res = evaluate_formula(
                "Phụ lục 03-5/TNDN năm 2026 áp dụng khi nào?",
                [_hit(FILING_RULE), _hit(LOSS_RULE)],
            )
        self.assertIsNone(res)
        mock_ext.assert_not_called()


if __name__ == "__main__":
    unittest.main()
