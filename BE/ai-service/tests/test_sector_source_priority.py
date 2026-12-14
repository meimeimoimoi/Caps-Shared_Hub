"""General deductible-expense questions should rest on the general CIT framework, not on sector-scoped guidance."""

from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.modules.rag.retrieval.reranker import _is_sector_mismatch, _rerank_hits  # noqa: E402
from app.core.text_utils import strip_vietnamese_accents  # noqa: E402

_GENERAL_TITLE = "Nghị định Quy định chi tiết thi hành Luật Thuế thu nhập doanh nghiệp"
_INSURANCE_TITLE = "Thông tư Hướng dẫn về thuế thu nhập doanh nghiệp đối với lĩnh vực kinh doanh bảo hiểm"
_DEPRECIATION_TITLE = "Thông tư Hướng dẫn chế độ quản lý, sử dụng và trích khấu hao tài sản cố định"
_CRYPTO_TITLE = "Thông tư Hướng dẫn thuế đối với giao dịch, kinh doanh tài sản mã hóa"
# Made-up titles shaped like real amending decrees: sector words plus the general CIT decree or law.
_AMENDING_TITLE = (
    "Nghị định Sửa đổi, bổ sung một số điều của Nghị định số 99/2026/NĐ-CP về chính sách thuế đối với "
    "hộ kinh doanh, cá nhân kinh doanh và Nghị định số 320/2025/NĐ-CP quy định chi tiết Luật Thuế thu nhập doanh nghiệp"
)
_LAW_GUIDANCE_TITLE = "Thông tư Hướng dẫn Luật Thuế thu nhập doanh nghiệp số 67/2025/QH15 đối với hộ kinh doanh chuyển đổi"
_GENERAL_CIRCULAR_TITLE = (
    "Thông tư Quy định chi tiết một số điều của Luật Thuế thu nhập doanh nghiệp và Nghị định số 320/2025/NĐ-CP"
)


def _hit(hit_id: int, doc: str, title: str, text: str, score: float = 0.6):
    return SimpleNamespace(
        id=hit_id,
        score=score,
        payload={
            "document_number": doc,
            "document_title": title,
            "article": "Điều 9",
            "clause": f"Khoản {hit_id}",
            "point": None,
            "effective_from": "2025-01-01T00:00:00Z",
            "effective_to": None,
            "text_content": text,
        },
    )


class _FlatReranker:
    """Cross-encoder stub that likes every passage equally, so only the multipliers decide the order."""

    def score(self, query, passages):
        return [0.9 for _ in passages]


def _ascii(question: str) -> str:
    return strip_vietnamese_accents(question.lower())


class SectorMismatchDetectionTests(unittest.TestCase):
    def test_general_document_is_never_a_mismatch(self):
        hit = _hit(1, "A/2025/NĐ-CP", _GENERAL_TITLE, "Điều kiện chung của khoản chi được trừ.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Chi thuê kho bãi có được trừ không?")))

    def test_sector_document_mismatches_a_question_that_does_not_name_the_sector(self):
        hit = _hit(1, "B/2011/TT-BTC", _INSURANCE_TITLE, "Chi hoa hồng đại lý bảo hiểm.")
        self.assertTrue(_is_sector_mismatch(hit, _ascii("Chi thuê kho bãi có được trừ không?")))

    def test_question_naming_the_sector_keeps_the_document(self):
        hit = _hit(1, "B/2011/TT-BTC", _INSURANCE_TITLE, "Chi hoa hồng đại lý bảo hiểm.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Công ty bảo hiểm chi hoa hồng đại lý được trừ không?")))

    def test_unaccented_question_naming_the_sector_keeps_the_document(self):
        hit = _hit(1, "C/2026/TT-BTC", _CRYPTO_TITLE, "Thu nhập từ chuyển nhượng tài sản mã hóa.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("lai ban tai san ma hoa co tinh thue tndn khong")))

    def test_topic_document_is_kept_for_a_question_on_that_topic(self):
        hit = _hit(1, "D/2013/TT-BTC", _DEPRECIATION_TITLE, "Thời gian trích khấu hao máy móc.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Máy móc mua năm nay trích khấu hao mấy năm?")))
        self.assertTrue(_is_sector_mismatch(hit, _ascii("Chi tiếp khách có hóa đơn có được trừ không?")))

    def test_decree_amending_a_sector_decree_and_the_general_decree_is_general(self):
        hit = _hit(1, "E/2026/NĐ-CP", _AMENDING_TITLE, "Bổ sung một khoản miễn thuế vào Nghị định 320.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Chi thuê văn phòng có được trừ không?")))
        self.assertFalse(_is_sector_mismatch(hit, _ascii("chi thue van phong co duoc tru khong")))

    def test_title_naming_the_cit_law_is_general(self):
        hit = _hit(1, "F/2026/TT-BTC", _LAW_GUIDANCE_TITLE, "Hướng dẫn chung về chi phí được trừ.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Chi thuê văn phòng có được trừ không?")))

    def test_general_circular_title_is_not_sector_scoped(self):
        hit = _hit(1, "G/2026/TT-BTC", _GENERAL_CIRCULAR_TITLE, "Hồ sơ của khoản chi được trừ.")
        self.assertFalse(_is_sector_mismatch(hit, _ascii("Chi thuê văn phòng có được trừ không?")))


class SectorPriorityRankingTests(unittest.TestCase):
    def _hits(self):
        sector = _hit(
            1,
            "B/2011/TT-BTC",
            _INSURANCE_TITLE,
            "Chi phí được trừ phải có hóa đơn, chứng từ thanh toán không dùng tiền mặt.",
            score=0.8,
        )
        general = _hit(
            2,
            "A/2025/NĐ-CP",
            _GENERAL_TITLE,
            "Khoản chi được trừ phải có hóa đơn, chứng từ thanh toán không dùng tiền mặt.",
            score=0.6,
        )
        return sector, general

    def test_general_question_ranks_the_general_document_first(self):
        sector, general = self._hits()
        ranked = _rerank_hits(
            "Công ty trả tiền thuê xe đưa đón nhân viên bằng tiền mặt có được trừ chi phí không?",
            [sector, general],
            limit=2,
            reranker=_FlatReranker(),
        )
        self.assertEqual(ranked[0].id, 2)

    def test_sector_chunks_are_dropped_when_enough_general_chunks_remain(self):
        sector, general = self._hits()
        ranked = _rerank_hits(
            "Chi thuê xe đưa đón nhân viên có được trừ không?",
            [sector, general],
            limit=1,
            reranker=_FlatReranker(),
        )
        self.assertEqual([h.id for h in ranked], [2])

    def test_question_naming_the_sector_keeps_dense_order(self):
        sector, general = self._hits()
        ranked = _rerank_hits(
            "Doanh nghiệp kinh doanh bảo hiểm trả hoa hồng bằng tiền mặt có được trừ không?",
            [sector, general],
            limit=2,
            reranker=_FlatReranker(),
        )
        self.assertEqual(ranked[0].id, 1)

    def test_amending_decree_survives_the_sector_filter(self):
        sector, general = self._hits()
        amending = _hit(3, "E/2026/NĐ-CP", _AMENDING_TITLE, "Bổ sung một khoản miễn thuế vào Nghị định 320.", score=0.7)
        ranked = _rerank_hits(
            "Chi thuê văn phòng có được trừ không?",
            [sector, general, amending],
            limit=2,
            reranker=_FlatReranker(),
        )
        self.assertEqual(sorted(h.id for h in ranked), [2, 3])


if __name__ == "__main__":
    unittest.main()
