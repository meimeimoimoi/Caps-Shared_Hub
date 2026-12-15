import unittest
from types import SimpleNamespace

from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.guardrails import affirms_unsupported_premise, deny_contradicted_premise

WELFARE = (
    "Khoản chi có tính chất phúc lợi chi trực tiếp cho người lao động, tổng số chi không quá 01 tháng lương "
    "bình quân thực tế thực hiện trong năm tính thuế của doanh nghiệp."
)
LATE_INTEREST = "Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp."
DEADLINE = "Thời hạn nộp hồ sơ khai thuế chậm nhất là ngày thứ 45 kể từ ngày có quyết định chia tách."


def _hit(text: str):
    return SimpleNamespace(id=1, score=0.8, payload={"text_content": text})


class PremiseCountsAndRatesTests(unittest.TestCase):
    def test_wrong_month_count_must_be_denied(self):
        q = "Chi phúc lợi cho người lao động được trừ tối đa 02 tháng lương bình quân đúng không?"
        note = affirms_unsupported_premise(q, "Chi phúc lợi không vượt quá 01 tháng lương [1].", [_hit(WELFARE)])
        self.assertIsNotNone(note)
        self.assertIn("02 tháng", note)
        self.assertIn("Sai", note)

    def test_denied_answer_passes(self):
        q = "Chi phúc lợi cho người lao động được trừ tối đa 02 tháng lương bình quân đúng không?"
        self.assertIsNone(affirms_unsupported_premise(q, "Sai. Mức tối đa là 01 tháng lương [1].", [_hit(WELFARE)]))

    def test_answer_that_names_the_wrong_figure_passes(self):
        q = "Tiền chậm nộp là 0,05%/ngày đúng không?"
        concl = "Tiền chậm nộp là 0,03%/ngày [1], không phải 0,05%."
        self.assertIsNone(affirms_unsupported_premise(q, concl, [_hit(LATE_INTEREST)]))

    def test_matching_counts_and_rates_pass(self):
        cases = (
            ("Chi phúc lợi được trừ tối đa 1 tháng lương bình quân đúng không?", WELFARE),
            ("Tiền chậm nộp tính 0,03% mỗi ngày đúng không?", LATE_INTEREST),
            ("Hạn nộp hồ sơ khi chia tách là 45 ngày đúng không?", DEADLINE),
        )
        for q, law in cases:
            with self.subTest(q=q):
                self.assertIsNone(affirms_unsupported_premise(q, "Đúng [1].", [_hit(law)]))

    def test_wrong_rate_or_day_count_must_be_denied(self):
        self.assertIn(
            "0,05%",
            affirms_unsupported_premise("Tiền chậm nộp là 0,05%/ngày đúng không?", "Đúng [1].", [_hit(LATE_INTEREST)]),
        )
        self.assertIn(
            "30 ngày",
            affirms_unsupported_premise("Hạn nộp khi chia tách là 30 ngày đúng không?", "Đúng [1].", [_hit(DEADLINE)]),
        )

    def test_dates_and_case_money_are_not_counts(self):
        q = "Doanh thu 2 tỷ, hạn nộp là ngày 31 tháng 3 đúng không?"
        law = "Thời hạn nộp chậm nhất là ngày 31 tháng 3 năm sau."
        self.assertIsNone(affirms_unsupported_premise(q, "Đúng [1].", [_hit(law)]))

    def test_rate_the_calculator_computed_passes(self):
        q = "Được giảm 30% thì còn phải nộp 70% số thuế đúng không?"
        hint = CitCalcHint(prompt_block="", authorized_numbers={"30", "70"})
        law = "Giảm 30% số thuế thu nhập doanh nghiệp phải nộp."
        self.assertIsNone(affirms_unsupported_premise(q, "Đúng [1].", [_hit(law)], calc_hint=hint))

    def test_month_word_in_law_counts(self):
        q = "Được trừ tối đa 1 tháng lương đúng không?"
        law = "Tổng số chi không quá một tháng lương bình quân."
        self.assertIsNone(affirms_unsupported_premise(q, "Đúng [1].", [_hit(law)]))


class DenyContradictedPremiseTests(unittest.TestCase):
    def test_answer_with_the_law_figure_gets_the_verdict(self):
        q = "Chi phúc lợi cho người lao động được trừ tối đa 02 tháng lương bình quân đúng không?"
        concl = "Chi phúc lợi không được trừ phần vượt quá 01 tháng lương bình quân [1]."
        denied = deny_contradicted_premise(q, concl, [_hit(WELFARE)])
        self.assertEqual(denied, "Sai, không phải 02 tháng. " + concl)
        self.assertIsNone(affirms_unsupported_premise(q, denied, [_hit(WELFARE)]))

    def test_year_durations_are_handled_too(self):
        q = "Doanh nghiệp được chuyển lỗ tối đa 7 năm đúng không?"
        law = "Thời gian chuyển lỗ tính liên tục không quá 05 năm, kể từ năm tiếp theo năm phát sinh lỗ."
        concl = "Thời gian chuyển lỗ không quá 05 năm [1]."
        self.assertEqual(deny_contradicted_premise(q, concl, [_hit(law)]), "Sai, không phải 7 năm. " + concl)

    def test_left_to_the_retry_when_the_answer_has_no_law_figure(self):
        q = "Chi phúc lợi được trừ tối đa 02 tháng lương đúng không?"
        for concl in (
            "Chi phúc lợi được trừ theo quy định [1].",
            "Đúng, chi phúc lợi không vượt quá 01 tháng lương [1].",
            "Chi phúc lợi được trừ tối đa 02 tháng lương [1].",
        ):
            with self.subTest(concl=concl):
                self.assertIsNone(deny_contradicted_premise(q, concl, [_hit(WELFARE)]))

    def test_already_denied_or_supported_premise_is_unchanged(self):
        q = "Chi phúc lợi được trừ tối đa 1 tháng lương đúng không?"
        self.assertIsNone(deny_contradicted_premise(q, "Tối đa 01 tháng lương [1].", [_hit(WELFARE)]))
        q2 = "Chi phúc lợi được trừ tối đa 02 tháng lương đúng không?"
        self.assertIsNone(deny_contradicted_premise(q2, "Sai, tối đa 01 tháng lương [1].", [_hit(WELFARE)]))
        self.assertIsNone(deny_contradicted_premise(q2, "Tối đa 01 tháng lương [1], không phải 02 tháng.", [_hit(WELFARE)]))

    def test_not_a_yes_no_question(self):
        q = "Chi phúc lợi được trừ tối đa mấy tháng lương?"
        self.assertIsNone(deny_contradicted_premise(q, "Tối đa 01 tháng lương [1].", [_hit(WELFARE)]))


if __name__ == "__main__":
    unittest.main()
