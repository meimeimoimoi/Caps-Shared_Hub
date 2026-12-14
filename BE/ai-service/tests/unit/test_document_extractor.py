"""Unit tests for shared document_extractor (PDF, DOCX + XML/zip-bomb safety, images, OCR) and CvExtractor compatibility."""

import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch
import zipfile

import pymupdf

AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.core.document_extractor import (  # noqa: E402
    detect_file_kind,
    extract_document_text,
    ocr_pixmaps,
    select_ocr_language,
)
from app.modules.cv_screening.extractor import CvExtractor  # noqa: E402

_WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _make_text_pdf(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        if text:
            page.insert_text((72, 72), text)
    return doc.tobytes()


def _make_image(fmt: str = "png", text: str = "INVOICE 2026") -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return page.get_pixmap(alpha=False).tobytes(fmt)


def _make_docx(
    document_xml: str,
    *,
    extra_entries: dict[str, bytes] | None = None,
    include_document_xml: bool = True,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/contenttypes"/>',
        )
        if include_document_xml:
            zf.writestr("word/document.xml", document_xml.encode("utf-8"))
        if extra_entries:
            for name, payload in extra_entries.items():
                zf.writestr(name, payload)
    return buf.getvalue()


class DocumentExtractorTests(unittest.TestCase):
    """Tests for app.core.document_extractor and CvExtractor delegation."""

    def setUp(self):
        self._orig_ocr = settings.OCR_ENABLED
        settings.OCR_ENABLED = True

    def tearDown(self):
        settings.OCR_ENABLED = self._orig_ocr

    def test_detect_file_kind_identifies_magic_bytes_and_docx_archive(self):
        self.assertEqual(detect_file_kind(_make_text_pdf(["Hello CIT"])), "pdf")
        self.assertEqual(detect_file_kind(_make_image("png")), "image")
        self.assertEqual(detect_file_kind(_make_image("jpeg")), "image")

        docx_bytes = _make_docx(
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>Test</w:t></w:r></w:p></w:body></w:document>'
        )
        self.assertEqual(detect_file_kind(docx_bytes), "docx")

        zip_without_doc_xml = _make_docx("", include_document_xml=False)
        self.assertIsNone(detect_file_kind(zip_without_doc_xml))
        self.assertIsNone(detect_file_kind(b"plain text file without magic bytes"))

    def test_pdf_text_extraction_respects_page_and_char_limits(self):
        pages = [
            f"Page {idx} corporate income tax invoice details with sufficient text."
            for idx in range(1, 5)
        ]
        pdf_bytes = _make_text_pdf(pages)

        full_res = extract_document_text(
            pdf_bytes, max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertTrue(full_res.ok)
        self.assertEqual(full_res.kind, "pdf")
        self.assertFalse(full_res.is_scanned)
        self.assertFalse(full_res.is_ocr)
        self.assertFalse(full_res.truncated)
        self.assertIn("Page 4", full_res.text)

        page_capped = extract_document_text(
            pdf_bytes, max_pages=2, ocr_max_pages=5, min_text_chars=20
        )
        self.assertTrue(page_capped.ok)
        self.assertTrue(page_capped.truncated)
        self.assertIn("Page 1", page_capped.text)
        self.assertIn("Page 2", page_capped.text)
        self.assertNotIn("Page 3", page_capped.text)

        char_capped = extract_document_text(
            pdf_bytes, max_pages=10, ocr_max_pages=5, min_text_chars=20, max_chars=45
        )
        self.assertTrue(char_capped.ok)
        self.assertTrue(char_capped.truncated)
        self.assertLessEqual(len(char_capped.text), 45)

    def test_corrupt_and_empty_pdf_return_corrupt_pdf(self):
        corrupt_res = extract_document_text(
            b"%PDF-1.4\nbroken stream", max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(corrupt_res.ok)
        self.assertEqual(corrupt_res.unreadable_reason, "CORRUPT_PDF")

    def test_scanned_pdf_falls_back_to_ocr_and_handles_missing_ocr(self):
        scanned_pdf = _make_text_pdf(["", ""])
        ocr_text = "Hoa don GTGT so 0012345 ngay 10/03/2026 tong thanh toan 150.000.000 dong."
        ocr_calls: list[int] = []

        def _fake_ocr_pixmap(pix, language, tessdata):
            ocr_calls.append(1)
            return ocr_text

        res = extract_document_text(
            scanned_pdf,
            max_pages=10,
            ocr_max_pages=1,
            min_text_chars=20,
            ocr_pixmaps_fn=lambda pixmaps: ocr_pixmaps(
                pixmaps,
                min_text_chars=20,
                resolve_tessdata_fn=lambda: "/tmp/tessdata",
                select_language_fn=lambda _td, _req: "vie+eng",
                ocr_pixmap_fn=_fake_ocr_pixmap,
            ),
        )

        self.assertTrue(res.ok)
        self.assertTrue(res.is_scanned)
        self.assertTrue(res.is_ocr)
        self.assertIn("0012345", res.text)
        self.assertEqual(len(ocr_calls), 1)

        unavailable = extract_document_text(
            scanned_pdf,
            max_pages=10,
            ocr_max_pages=5,
            min_text_chars=20,
            ocr_pixmaps_fn=lambda pixmaps: ocr_pixmaps(
                pixmaps,
                min_text_chars=20,
                resolve_tessdata_fn=lambda: None,
            ),
        )
        self.assertFalse(unavailable.ok)
        self.assertEqual(unavailable.unreadable_reason, "OCR_UNAVAILABLE")

        settings.OCR_ENABLED = False
        disabled = extract_document_text(
            scanned_pdf, max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(disabled.ok)
        self.assertEqual(disabled.unreadable_reason, "OCR_DISABLED")

    def test_png_and_jpeg_extraction_and_corrupt_image_rejection(self):
        ocr_text = "Bien ban nghiem thu dich vu phan mem tri gia 220.000.000 VND."
        for fmt in ("png", "jpeg"):
            with self.subTest(fmt=fmt):
                res = extract_document_text(
                    _make_image(fmt),
                    max_pages=10,
                    ocr_max_pages=5,
                    min_text_chars=20,
                    ocr_pixmaps_fn=lambda pixmaps: ocr_pixmaps(
                        pixmaps,
                        min_text_chars=20,
                        resolve_tessdata_fn=lambda: "/tmp/tessdata",
                        select_language_fn=lambda _td, _req: "eng",
                        ocr_pixmap_fn=lambda _p, _l, _t: ocr_text,
                    ),
                )
                self.assertTrue(res.ok)
                self.assertTrue(res.is_image)
                self.assertTrue(res.is_ocr)
                self.assertEqual(res.kind, "image")
                self.assertIn("220.000.000", res.text)

        corrupt_png = extract_document_text(
            b"\x89PNG\r\n\x1a\nbad-image", max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(corrupt_png.ok)
        self.assertEqual(corrupt_png.unreadable_reason, "CORRUPT_IMAGE")

        corrupt_jpg = extract_document_text(
            b"\xff\xd8\xffbad-jpeg", max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(corrupt_jpg.ok)
        self.assertEqual(corrupt_jpg.unreadable_reason, "CORRUPT_IMAGE")

    def test_docx_extracts_paragraphs_tabs_breaks_and_tables(self):
        xml = f"""<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="{_WORD_NS}">
          <w:body>
            <w:p>
              <w:r><w:t>Hợp đồng dịch vụ</w:t><w:tab/><w:t>Số 12/HĐ</w:t><w:br/><w:t>Năm 2026</w:t></w:r>
            </w:p>
            <w:tbl>
              <w:tr>
                <w:tc><w:p><w:r><w:t>Hạng mục</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>Giá trị</w:t></w:r></w:p></w:tc>
              </w:tr>
              <w:tr>
                <w:tc><w:p><w:r><w:t>Tư vấn thuế</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>150.000.000 VND</w:t></w:r></w:p></w:tc>
              </w:tr>
            </w:tbl>
          </w:body>
        </w:document>"""
        docx_bytes = _make_docx(xml)

        res = extract_document_text(docx_bytes, max_pages=10, ocr_max_pages=5, min_text_chars=20)
        self.assertTrue(res.ok)
        self.assertEqual(res.kind, "docx")
        self.assertIn("Hợp đồng dịch vụ", res.text)
        self.assertIn("Số 12/HĐ", res.text)
        self.assertIn("Hạng mục | Giá trị", res.text)
        self.assertIn("Tư vấn thuế | 150.000.000 VND", res.text)

    def test_docx_rejects_corrupt_empty_xxe_and_zip_bomb_archives(self):
        # Corrupt ZIP disguised with PK header
        corrupt_docx = extract_document_text(
            b"PK\x03\x04corrupt-zip", max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(corrupt_docx.ok)
        self.assertIn(corrupt_docx.unreadable_reason, ("CORRUPT_DOCX", "UNSUPPORTED_FILE_FORMAT"))

        # Empty / insufficient text DOCX
        tiny_docx = _make_docx(
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>Hi</w:t></w:r></w:p></w:body></w:document>'
        )
        no_text_res = extract_document_text(
            tiny_docx, max_pages=10, ocr_max_pages=5, min_text_chars=20
        )
        self.assertFalse(no_text_res.ok)
        self.assertEqual(no_text_res.unreadable_reason, "DOCX_NO_TEXT")

        # XXE DOCTYPE / ENTITY rejection before ElementTree parsing
        xxe_variants = [
            f'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>&xxe; long text padding here</w:t></w:r></w:p></w:body></w:document>',
            f'<?xml version="1.0"?><!doctype doc>'
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>Lowercase doctype attack text</w:t></w:r></w:p></w:body></w:document>',
        ]
        for xml in xxe_variants:
            with self.subTest(xml=xml[:45]):
                res = extract_document_text(
                    _make_docx(xml), max_pages=10, ocr_max_pages=5, min_text_chars=5
                )
                self.assertFalse(res.ok)
                self.assertEqual(res.unreadable_reason, "UNSAFE_DOCX_XML")

        # Zip-bomb: > 256 entries
        many_entries = {f"word/extra_{i}.txt": b"x" for i in range(260)}
        valid_body = (
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>Normal text inside large zip archive.</w:t></w:r></w:p></w:body></w:document>'
        )
        res_entries = extract_document_text(
            _make_docx(valid_body, extra_entries=many_entries),
            max_pages=10,
            ocr_max_pages=5,
            min_text_chars=10,
        )
        self.assertFalse(res_entries.ok)
        self.assertEqual(res_entries.unreadable_reason, "UNSAFE_DOCX_XML")

        # Zip-bomb: compression ratio > 100
        repetitive_text = "A" * 200_000
        bomb_xml = (
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>{repetitive_text}</w:t></w:r></w:p></w:body></w:document>'
        )
        res_ratio = extract_document_text(
            _make_docx(bomb_xml), max_pages=10, ocr_max_pages=5, min_text_chars=10
        )
        self.assertFalse(res_ratio.ok)
        self.assertEqual(res_ratio.unreadable_reason, "UNSAFE_DOCX_XML")

        # Zip-bomb: single XML entry > 2 MB
        large_text = "".join(chr(65 + (i % 26)) for i in range(2_200_000))
        oversized_xml = (
            f'<w:document xmlns:w="{_WORD_NS}"><w:body><w:p><w:r><w:t>{large_text}</w:t></w:r></w:p></w:body></w:document>'
        )
        res_size = extract_document_text(
            _make_docx(oversized_xml), max_pages=10, ocr_max_pages=5, min_text_chars=10
        )
        self.assertFalse(res_size.ok)
        self.assertEqual(res_size.unreadable_reason, "UNSAFE_DOCX_XML")

    def test_cv_extractor_keeps_backward_compatible_hooks_and_behavior(self):
        self.assertEqual(CvExtractor._detect_kind(_make_text_pdf(["CV sample text"])), "pdf")
        self.assertEqual(CvExtractor._detect_kind(_make_image("png")), "image")
        self.assertEqual(CvExtractor._detect_kind(_make_image("jpeg")), "image")

        # Existing CvExtractor unit-test mocks target CvExtractor._resolve_tessdata / _select_ocr_language / _ocr_pixmap
        scanned_cv = _make_text_pdf([""])
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Pham Van D",
                        "document_type": "CV",
                        "field_codes": ["CORPORATE_INCOME_TAX"],
                        "work_milestones": [],
                        "certificates": [],
                    }
                )
            }
        }
        ocr_text = "Pham Van D - Ke toan truong va tu van thue TNDN 2018-2026."
        with (
            patch("app.modules.cv_screening.extractor.CvExtractor._resolve_tessdata", return_value="/tmp/tess"),
            patch("app.modules.cv_screening.extractor.CvExtractor._select_ocr_language", return_value="vie+eng"),
            patch("app.modules.cv_screening.extractor.CvExtractor._ocr_pixmap", return_value=ocr_text),
            patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp),
        ):
            res = CvExtractor.extract(scanned_cv, "CV")

        self.assertEqual(res.status, "EXTRACTED")
        self.assertTrue(res.is_scanned)
        self.assertEqual(res.extracted.full_name, "Pham Van D")
        self.assertTrue(callable(select_ocr_language))


if __name__ == "__main__":
    unittest.main()
