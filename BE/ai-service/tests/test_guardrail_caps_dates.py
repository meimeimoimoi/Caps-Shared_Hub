"""General rules behind the 29/11 e2a483dd findings, tested on cases that are not in the 91-question set.

CP-08 (question amount stated as the law's cap), KK-01 (a date that does not exist), SH-03/SH-05 (a made-up
"thuế suất 10%" in a draft) and SH-02 (a draft about another expense) only motivated these checks; the
examples below use other amounts, dates and expenses so the checks are not fitted to the evaluation set.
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

from app.modules.drafting.drafter import DocumentDrafter  # noqa: E402
from app.modules.drafting.validators import (  # noqa: E402
    find_contradicted_tax_rate,
    find_ungrounded_draft_rates,
    off_topic_expense,
)
from app.modules.rag.generation.generator import GroundedGenerator  # noqa: E402
from app.modules.rag.guardrails import find_ungrounded_numbers, invalid_calendar_dates  # noqa: E402
from app.schemas.statuses import AnswerStatus  # noqa: E402


def _hit(text: str):
    return SimpleNamespace(score=0.8, payload={"text_content": text, "document_number": "320/2025/NĐ-CP"})


SPONSOR_CAP = "Khoản chi tài trợ cho hoạt động văn hóa tại địa phương được trừ tối đa 200 triệu đồng/năm."
UNIFORM_CAP = "Phần chi trang phục bằng tiền cho người lao động vượt quá 05 triệu đồng/người/năm không được trừ."
WELFARE_CAP = (
    "Tổng chi phúc lợi không vượt quá 01 tháng lương bình quân thực tế thực hiện trong năm; "
    "chi bảo hiểm hưu trí tự nguyện không quá 03 triệu đồng/tháng/người."
)
RATES = (
    "Thuế suất thuế thu nhập doanh nghiệp là 20%. "
    "Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng. "
    "Thuế suất 17% áp dụng đối với doanh nghiệp có tổng doanh thu năm từ trên 03 tỷ đồng đến không quá 50 tỷ đồng."
)


class InvalidCalendarDateTests(unittest.TestCase):
    def test_dates_that_do_not_exist(self):
        self.assertEqual(invalid_calendar_dates("Hạn nộp là ngày 30 tháng 2 năm 2027."), ["ngày 30 tháng 2 năm 2027"])
        self.assertEqual(invalid_calendar_dates("Chậm nhất 31/6/2028."), ["31/6/2028"])
        self.assertEqual(invalid_calendar_dates("ngày 15 tháng 13"), ["ngày 15 tháng 13"])

    def test_real_dates_and_durations_pass(self):
        for text in (
            "Hạn nộp là ngày 31 tháng 3 năm 2027.",
            "ngày 29 tháng 2 năm 2028",
            "ngày 29 tháng 2",  # no year: never rejected for the leap day
            "30/4/2027",
            "Tạm nộp trong 6 tháng 2 lần.",  # neither "ngày" nor a year: not a date
        ):
            self.assertEqual(invalid_calendar_dates(text), [], text)

    def test_invalid_date_is_reported_as_ungrounded(self):
        law = "Thời hạn nộp hồ sơ quyết toán chậm nhất là ngày cuối cùng của tháng thứ 6 kể từ ngày kết thúc năm."
        answer = "Hạn nộp là ngày 31 tháng 6 năm 2027 [1]."
        flagged = find_ungrounded_numbers("Hạn nộp hồ sơ là ngày nào?", answer, [_hit(law)], period_str="2026")
        self.assertIn("ngày 31 tháng 6 năm 2027 (ngày không có thật)", flagged)


class QuestionAmountAsCapTests(unittest.TestCase):
    def test_question_amount_presented_as_the_cap_is_flagged(self):
        question = "Công ty chi tài trợ văn hóa 350 triệu trong năm thì được trừ hết không?"
        answer = "Khoản tài trợ chỉ được trừ theo mức trần là 350 triệu đồng/năm [1]."
        self.assertIn("350 triệu", find_ungrounded_numbers(question, answer, [_hit(SPONSOR_CAP)]))

    def test_law_cap_with_question_figures_passes(self):
        question = "Công ty chi trang phục bằng tiền 7 triệu/người/năm thì được trừ hết không?"
        for answer in (
            "Không. Chỉ được trừ tối đa 5 triệu đồng/người/năm, phần vượt 2 triệu không được trừ [1].",
            "Công ty chi 7 triệu đồng, vượt mức trần 5 triệu đồng nên phần vượt không được trừ [1].",
            "Mức trần không phải 7 triệu mà là 5 triệu đồng/người/năm [1].",
        ):
            self.assertEqual(find_ungrounded_numbers(question, answer, [_hit(UNIFORM_CAP)]), [], answer)

    def test_cap_relative_to_salary_may_use_the_question_amount(self):
        # The law caps welfare at one month of salary, so the company's 22 triệu is the cap here.
        question = "Lương bình quân 22 triệu/người/tháng, chi phúc lợi được trừ tối đa bao nhiêu?"
        answer = "Tổng chi phúc lợi được trừ tối đa 22 triệu đồng/người/năm (01 tháng lương bình quân) [1]."
        self.assertEqual(find_ungrounded_numbers(question, answer, [_hit(WELFARE_CAP)]), [])


class DraftRateTests(unittest.TestCase):
    def test_percent_needs_a_source_with_percent(self):
        # "Điều 12" makes the bare number 12 look grounded; the rate itself is not in the law.
        draft = {"noi_dung_giai_trinh": "Theo Điều 12, doanh nghiệp áp dụng thuế suất 12% [1]."}
        self.assertEqual(find_ungrounded_draft_rates(draft, {}, None, "Điều 12. " + RATES), ["12%"])
        draft = {"noi_dung_giai_trinh": "Doanh nghiệp áp dụng thuế suất 17%."}
        self.assertEqual(find_ungrounded_draft_rates(draft, {}, None, RATES), [])
        self.assertEqual(find_ungrounded_draft_rates(draft, {}, {"applicable_tax_rate_percent": 17}, ""), [])

    def test_company_rate_must_match_the_derived_rate(self):
        derived = {"applicable_tax_rate_percent": 17}
        wrong = [
            "Công ty TNHH Mẫu áp dụng thuế suất 15% theo Điều 10.",
            "Doanh thu 12 tỷ nên Công ty TNHH Mẫu không thuộc đối tượng áp dụng thuế suất 17%.",
        ]
        for text in wrong:
            draft = {"companyName": "Công ty TNHH Mẫu", "noi_dung_giai_trinh": text}
            self.assertIsNotNone(find_contradicted_tax_rate(draft, derived), text)
        right = [
            "Công ty TNHH Mẫu áp dụng thuế suất 17%.",
            "Công ty TNHH Mẫu không áp dụng thuế suất 15% vì doanh thu trên 3 tỷ đồng.",
            "Thuế suất 15% áp dụng đối với doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng.",
        ]
        for text in right:
            draft = {"companyName": "Công ty TNHH Mẫu", "noi_dung_giai_trinh": text}
            self.assertIsNone(find_contradicted_tax_rate(draft, derived), text)
        self.assertIsNone(find_contradicted_tax_rate({"noi_dung_giai_trinh": wrong[0]}, None))

    def test_wrong_company_rate_is_drafted_again(self):
        snapshot = {"companyName": "Công ty TNHH Mẫu", "taxCode": "0312345678", "annualRevenue": 12000000000}
        template = [{"id": "noi_dung_giai_trinh", "label": "Nội dung", "required": True}]
        citations = [{"document_number": "67/2025/QH15", "article": "Điều 10"}]

        def reply(text):
            return SimpleNamespace(content=json.dumps({"noi_dung_giai_trinh": text}, ensure_ascii=False))

        with (
            patch("app.modules.drafting.drafter.llm_model") as mock_llm,
            patch(
                "app.modules.drafting.drafter.derive_cit_calculation",
                return_value={"applicable_tax_rate_percent": 17},
            ),
        ):
            mock_llm.invoke.side_effect = [
                reply("Công ty TNHH Mẫu áp dụng thuế suất 15%."),
                reply("Công ty TNHH Mẫu áp dụng thuế suất 17%."),
            ]
            result = DocumentDrafter.generate_draft(snapshot, template, RATES, citations=citations)
        self.assertEqual(mock_llm.invoke.call_count, 2)
        self.assertIn("17%", mock_llm.invoke.call_args_list[1].args[0])
        self.assertNotIn("TAX_RATE_CONTRADICTION", [i.code for i in result["issues"]])


class OffTopicDraftTests(unittest.TestCase):
    def test_invoice_and_payment_words_do_not_make_a_draft_on_topic(self):
        snapshot = {"expenseDescription": "Chi mua máy in có hóa đơn thanh toán bằng chuyển khoản"}
        draft = {"noi_dung_giai_trinh": "Khoản chi lãi vay có hóa đơn, chứng từ thanh toán hợp lệ thì được trừ."}
        self.assertIsNotNone(off_topic_expense(draft, snapshot))
        draft = {"noi_dung_giai_trinh": "Khoản chi mua máy in có hóa đơn và chứng từ chuyển khoản nên được trừ."}
        self.assertIsNone(off_topic_expense(draft, snapshot))


class CheckNameLoggingTests(unittest.TestCase):
    def test_failed_check_and_final_rejection_are_logged(self):
        answer = json.dumps(
            {"answerable": True, "used_sources": [1], "conclusion": "Thuế suất là 17% [1]."}, ensure_ascii=False
        )
        with (
            patch("app.modules.rag.generation.generator.llm_model") as mock_llm,
            patch("app.modules.rag.generation.generator.drops_critical_condition", return_value="Nêu đủ điều kiện."),
            self.assertLogs("app.modules.rag.generation.generator", level="INFO") as logs,
        ):
            mock_llm.invoke.return_value = SimpleNamespace(content=answer)
            result = GroundedGenerator.generate_answer("Doanh thu 20 tỷ thì thuế suất bao nhiêu?", [_hit(RATES)], "2026")
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED)
        text = "\n".join(logs.output)
        self.assertIn("failed check drops_critical_condition", text)
        self.assertIn("checks still failing after 2 attempts", text)


if __name__ == "__main__":
    unittest.main()
