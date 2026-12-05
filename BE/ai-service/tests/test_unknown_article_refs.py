import time
import unittest
from types import SimpleNamespace

from app.modules.rag.guardrails import strip_unknown_article_refs


def _hit(doc: str, article: str, text: str = ""):
    return SimpleNamespace(payload={"document_number": doc, "article": article, "text_content": text})


CHUNKS = [
    _hit("320/2025/NĐ-CP", "Điều 10", "Các khoản chi không được trừ."),
    _hit("67/2025/QH15", "Điều 10", "Thuế suất 15% ... trừ trường hợp quy định tại Điều 13 của Luật này."),
]


class StripUnknownArticleRefsTests(unittest.TestCase):
    def test_invented_article_of_a_source_document_is_removed(self):
        text = (
            "Thu nhập chịu thuế là 500 triệu, thuế suất được áp dụng theo quy định tại khoản 2 Điều 6 "
            "Nghị định 320/2025/NĐ-CP [1]."
        )
        cleaned, removed = strip_unknown_article_refs(text, "Thuế phải nộp là bao nhiêu?", CHUNKS)
        self.assertEqual(cleaned, "Thu nhập chịu thuế là 500 triệu, thuế suất được áp dụng [1].")
        self.assertEqual(len(removed), 1)
        self.assertIn("Điều 6", removed[0])

    def test_sentence_opening_with_an_invented_article_still_reads(self):
        cleaned, removed = strip_unknown_article_refs("Theo Điều 35, khoản chi này không được trừ [1].", "Hỏi?", CHUNKS)
        self.assertEqual(cleaned, "Khoản chi này không được trừ [1].")
        self.assertTrue(removed)

    def test_source_articles_are_kept(self):
        text = "Theo khoản 2 Điều 10 Luật 67/2025/QH15, thuế suất là 15% [2]. Chi phí theo Điều 10 không được trừ [1]."
        self.assertEqual(strip_unknown_article_refs(text, "Hỏi?", CHUNKS), (text, []))

    def test_article_named_inside_a_source_text_is_kept(self):
        text = "Trường hợp ưu đãi áp dụng theo Điều 13 của Luật 67/2025/QH15 [2]."
        self.assertEqual(strip_unknown_article_refs(text, "Hỏi?", CHUNKS), (text, []))

    def test_article_named_in_the_question_is_kept(self):
        text = "Điều 35 không có trong căn cứ được cung cấp [1]."
        self.assertEqual(strip_unknown_article_refs(text, "Theo Điều 35 thì chi này được trừ không?", CHUNKS), (text, []))

    def test_long_runs_of_points_do_not_backtrack(self):
        started = time.perf_counter()
        strip_unknown_article_refs("điểm a  " * 200 + "x", "Hỏi?", CHUNKS)
        self.assertLess(time.perf_counter() - started, 0.5)

    def test_document_outside_the_sources_is_left_to_the_document_check(self):
        text = "Theo Điều 4 Thông tư 96/2015/TT-BTC, khoản chi được trừ [1]."
        self.assertEqual(strip_unknown_article_refs(text, "Hỏi?", CHUNKS), (text, []))


if __name__ == "__main__":
    unittest.main()
