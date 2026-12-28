import asyncio
from datetime import date
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import httpx
import pymupdf

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.api.cv_routes import extract_cv_metadata  # noqa: E402
from app.config import settings  # noqa: E402
from app.core import concurrency  # noqa: E402
from app.core.upload_limits import CV_READ_CHUNK_SIZE  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.cv_screening.extractor import CvExtractor  # noqa: E402


def _make_text_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


def _make_blank_pdf() -> bytes:
    doc = pymupdf.open()
    doc.new_page()
    return doc.tobytes()


def _make_valid_png(text: str = "CV") -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return page.get_pixmap(alpha=False).tobytes("png")


class CvExtractorTests(unittest.TestCase):
    """Unit tests for CV text/OCR extraction endpoint and guardrails."""

    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        self._orig_ocr = settings.OCR_ENABLED
        self._orig_cv_max_bytes = settings.CV_MAX_BYTES
        self._orig_cv_timeout = settings.CV_EXTRACTION_TIMEOUT_SECONDS
        settings.INTERNAL_API_KEY = ""
        settings.OCR_ENABLED = True
        self._qdrant_patch = patch("app.main.init_qdrant")
        self._qdrant_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        settings.OCR_ENABLED = self._orig_ocr
        settings.CV_MAX_BYTES = self._orig_cv_max_bytes
        settings.CV_EXTRACTION_TIMEOUT_SECONDS = self._orig_cv_timeout
        self._qdrant_patch.stop()

    def test_non_cv_documents_are_rejected_without_calling_ollama(self):
        pdf = _make_text_pdf("Personal or non-CV document text that must never be sent to AI.")
        for evidence_type in ("EV-01", "EV-02", "EV-03", "EV-04", "EV-05", "SUPPLEMENT"):
            with self.subTest(evidence_type=evidence_type), patch(
                "app.modules.cv_screening.extractor.httpx.post"
            ) as post:
                resp = self.client.post(
                    "/api/v1/cv/extract",
                    files={"file": ("doc.pdf", pdf, "application/pdf")},
                    data={"evidence_type": evidence_type},
                )
                self.assertEqual(resp.status_code, 400)
                post.assert_not_called()

    def test_text_pdf_calls_llm_model_and_filters_allowed_fields(self):
        pdf = _make_text_pdf(
            "Nguyen Minh Anh - Senior Tax Manager 2019-2025 Corporate Income Tax and Tax Advisory."
        )
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Minh Anh",
                        "document_type": "CV",
                        "field_codes": [
                            "CORPORATE_INCOME_TAX",
                            "UNKNOWN_CODE",
                            "TAX_ADVISORY",
                        ],
                        "work_milestones": [
                            {
                                "company": "An Phat Tax",
                                "role": "Tax Manager",
                                "start_year": 2019,
                                "start_month": 3,
                                "end_year": 2025,
                                "end_month": 3,
                                "is_current": False,
                                "is_tax_accounting": True,
                            }
                        ],
                        "certificates": [
                            {
                                "name": "Tax Practice Certificate",
                                "issuer": "GDT",
                                "issued_date": "2020-05",
                                "expiry_date": "2025-05-01",
                            }
                        ],
                    }
                )
            }
        }

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post:
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV", "vision_enabled": "true"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "EXTRACTED")
        self.assertFalse(body["is_scanned"])
        self.assertFalse(body["is_image"])
        self.assertEqual(body["extracted"]["full_name"], "Nguyen Minh Anh")
        self.assertEqual(
            body["extracted"]["field_codes"],
            ["CORPORATE_INCOME_TAX", "TAX_ADVISORY"],
        )
        self.assertEqual(body["extracted"]["certificates"][0]["issued_date"], "2020-05-01")
        self.assertEqual(post.call_args.kwargs["json"]["model"], settings.LLM_MODEL)

    def test_scanned_pdf_parses_ocr_text_then_calls_llm_model(self):
        scanned = _make_blank_pdf()
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Le Thi C",
                        "document_type": "CV",
                        "field_codes": ["TAX_ADVISORY"],
                        "work_milestones": [],
                        "certificates": [],
                    }
                )
            }
        }
        ocr_text = "Le Thi C - Chuyen vien tu van thue doanh nghiep tu 2018 den 2024."

        with (
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._resolve_tessdata",
                return_value="/tmp/tessdata",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._select_ocr_language",
                return_value="vie+eng",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._ocr_pixmap",
                return_value=ocr_text,
            ),
            patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("scan.pdf", scanned, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "EXTRACTED")
        self.assertTrue(body["is_scanned"])
        self.assertFalse(body["is_image"])
        self.assertEqual(body["extracted"]["full_name"], "Le Thi C")
        sent_json = post.call_args.kwargs["json"]
        self.assertEqual(sent_json["model"], settings.LLM_MODEL)
        self.assertNotIn("images", sent_json["messages"][1])
        self.assertIn(ocr_text, sent_json["messages"][1]["content"])

    def test_image_parses_ocr_text_then_calls_llm_model(self):
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Tran Van B",
                        "document_type": "CV",
                        "field_codes": [],
                        "work_milestones": [],
                        "certificates": [
                            {
                                "name": "Chung chi dai ly thue",
                                "issuer": "Tong cuc Thue",
                                "issued_date": "15/06/2021",
                                "expiry_date": "15/06/2024",
                            }
                        ],
                    }
                )
            }
        }
        ocr_text = "Tran Van B - Dai ly thue va ke toan doanh nghiep 2019-2025."

        with (
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._resolve_tessdata",
                return_value="/tmp/tessdata",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._select_ocr_language",
                return_value="vie+eng",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._ocr_pixmap",
                return_value=ocr_text,
            ),
            patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.png", _make_valid_png(), "image/png")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "EXTRACTED")
        self.assertTrue(body["is_image"])
        self.assertEqual(body["extracted"]["document_type"], "CV")
        self.assertEqual(body["extracted"]["certificates"][0]["expiry_date"], "2024-06-15")
        sent_json = post.call_args.kwargs["json"]
        self.assertEqual(sent_json["model"], settings.LLM_MODEL)
        self.assertNotIn("images", sent_json["messages"][1])
        self.assertIn(ocr_text, sent_json["messages"][1]["content"])

    def test_scanned_pdf_when_ocr_unavailable_returns_unreadable_without_calling_ollama(self):
        scanned = _make_blank_pdf()
        with (
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._resolve_tessdata",
                return_value=None,
            ),
            patch("app.modules.cv_screening.extractor.httpx.post") as post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("scan.pdf", scanned, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "UNREADABLE")
        self.assertTrue(body["is_scanned"])
        self.assertTrue(body["is_unreadable"])
        self.assertEqual(body["unreadable_reason"], "OCR_UNAVAILABLE")
        self.assertIsNone(body["extracted"])
        post.assert_not_called()

    def test_image_with_insufficient_ocr_text_returns_unreadable(self):
        with (
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._resolve_tessdata",
                return_value="/tmp/tessdata",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._select_ocr_language",
                return_value="vie+eng",
            ),
            patch(
                "app.modules.cv_screening.extractor.CvExtractor._ocr_pixmap",
                return_value="tiny",
            ),
            patch("app.modules.cv_screening.extractor.httpx.post") as post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("blank.png", _make_valid_png(), "image/png")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "UNREADABLE")
        self.assertTrue(body["is_image"])
        self.assertTrue(body["is_unreadable"])
        self.assertEqual(body["unreadable_reason"], "OCR_NO_TEXT")
        post.assert_not_called()

    def test_corrupt_image_returns_unreadable(self):
        with patch("app.modules.cv_screening.extractor.httpx.post") as post:
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("broken.png", b"\x89PNG\r\n\x1a\nbroken", "image/png")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "UNREADABLE")
        self.assertTrue(body["is_image"])
        self.assertTrue(body["is_unreadable"])
        self.assertEqual(body["unreadable_reason"], "CORRUPT_IMAGE")
        post.assert_not_called()

    def test_corrupt_pdf_returns_unreadable(self):
        with patch("app.modules.cv_screening.extractor.httpx.post") as post:
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("broken.pdf", b"%PDF-1.4\nbroken", "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "UNREADABLE")
        self.assertTrue(body["is_unreadable"])
        self.assertEqual(body["unreadable_reason"], "CORRUPT_PDF")
        post.assert_not_called()

    def test_invalid_ai_json_returns_502(self):
        pdf = _make_text_pdf("Valid text content inside PDF with more than forty characters total.")
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {"message": {"content": "not json at all"}}

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 502)

    def test_image_with_ocr_disabled_returns_unreadable(self):
        settings.OCR_ENABLED = False
        with patch("app.modules.cv_screening.extractor.httpx.post") as post:
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.png", _make_valid_png(), "image/png")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "UNREADABLE")
        self.assertTrue(body["is_image"])
        self.assertEqual(body["unreadable_reason"], "OCR_DISABLED")
        post.assert_not_called()

    def test_select_ocr_language_filters_to_installed_traineddata(self):
        with tempfile.TemporaryDirectory() as tmp:
            tess_dir = Path(tmp)
            (tess_dir / "eng.traineddata").write_bytes(b"")
            self.assertEqual(CvExtractor._select_ocr_language(tmp, "vie+eng"), "eng")
            (tess_dir / "vie.traineddata").write_bytes(b"")
            self.assertEqual(CvExtractor._select_ocr_language(tmp, "vie+eng"), "vie+eng")

    def test_current_month_end_milestone_is_marked_as_current(self):
        pdf = _make_text_pdf(
            "Nguyen Minh Anh - Senior AI Engineer 01/2025 - 11/2026 and Software Engineer 2022 - 2024."
        )
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Minh Anh",
                        "document_type": "CV",
                        "field_codes": [],
                        "work_milestones": [
                            {
                                "company": "Tech Corp",
                                "role": "AI Engineer",
                                "start_year": 2025,
                                "start_month": 1,
                                "end_year": 2026,
                                "end_month": 11,
                                "is_current": False,
                                "is_tax_accounting": False,
                            },
                            {
                                "company": "Old Corp",
                                "role": "Software Engineer",
                                "start_year": 2022,
                                "start_month": 1,
                                "end_year": 2024,
                                "end_month": 12,
                                "is_current": False,
                                "is_tax_accounting": False,
                            },
                        ],
                        "certificates": [],
                    }
                )
            }
        }

        with (
            patch("app.modules.cv_screening.extractor.CvExtractor._current_date", return_value=date(2026, 11, 22)),
            patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        milestones = resp.json()["extracted"]["work_milestones"]
        self.assertTrue(milestones[0]["is_current"])
        self.assertFalse(milestones[1]["is_current"])
        sent_prompt = post.call_args.kwargs["json"]["messages"][1]["content"]
        self.assertIn("Current date: 2026-11-22 (11/2026).", sent_prompt)

    def test_system_prompt_includes_audit_roles_and_strict_certificate_dates(self):
        from app.modules.cv_screening.prompts import SYSTEM_PROMPT

        self.assertIn("trợ lý kiểm toán", SYSTEM_PROMPT)
        self.assertIn('NEVER invent "-01-01" or "-01"', SYSTEM_PROMPT)

    def test_year_only_certificate_forces_fabricated_jan1_issued_date_to_null(self):
        pdf = _make_text_pdf(
            "Nguyen Van A - Tax Advisor\n"
            "01/2019 - 12/2022: Senior Accountant at ABC Co.\n"
            "Certificates:\n"
            "Tax Practice Certificate - GDT (2019)\n"
            "CPA Vietnam - Ministry of Finance (2021)"
        )
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Van A",
                        "document_type": "CV",
                        "field_codes": ["CORPORATE_INCOME_TAX"],
                        "work_milestones": [],
                        "certificates": [
                            {
                                "name": "Tax Practice Certificate",
                                "issuer": "GDT",
                                "issued_date": "2019-01-01",
                                "expiry_date": None,
                            },
                            {
                                "name": "CPA Vietnam",
                                "issuer": "Ministry of Finance",
                                "issued_date": "2021",
                                "expiry_date": "2026-01-01",
                            },
                        ],
                    }
                )
            }
        }

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        certs = resp.json()["extracted"]["certificates"]
        self.assertIsNone(certs[0]["issued_date"])
        self.assertIsNone(certs[1]["issued_date"])
        self.assertIsNone(certs[1]["expiry_date"])

    def test_explicit_january_certificate_date_is_preserved(self):
        pdf = _make_text_pdf(
            "Nguyen Van B - Tax Advisor\n"
            "Certificates:\n"
            "Tax Practice Certificate - GDT - issued 01/01/2019\n"
            "CPA Certificate - MoF - 01/2021"
        )
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Van B",
                        "document_type": "CV",
                        "field_codes": ["CORPORATE_INCOME_TAX"],
                        "work_milestones": [],
                        "certificates": [
                            {
                                "name": "Tax Practice Certificate",
                                "issuer": "GDT",
                                "issued_date": "2019-01-01",
                                "expiry_date": None,
                            },
                            {
                                "name": "CPA Certificate",
                                "issuer": "MoF",
                                "issued_date": "2021-01",
                                "expiry_date": None,
                            },
                        ],
                    }
                )
            }
        }

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 200)
        certs = resp.json()["extracted"]["certificates"]
        self.assertEqual(certs[0]["issued_date"], "2019-01-01")
        self.assertEqual(certs[1]["issued_date"], "2021-01-01")

    def test_timeout_during_cv_extraction_returns_504(self):
        pdf = _make_text_pdf(
            "Valid text content inside PDF with more than forty characters for timeout test."
        )

        with patch(
            "app.modules.cv_screening.extractor.httpx.post",
            side_effect=httpx.ReadTimeout("timed out"),
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 504)
        self.assertEqual(resp.json()["detail"], "AI extraction timed out.")

    def test_call_ollama_sends_num_ctx_keep_alive_seed_and_conditional_think(self):
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Van C",
                        "document_type": "CV",
                        "field_codes": [],
                        "work_milestones": [],
                        "certificates": [],
                    }
                )
            }
        }

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post:
            CvExtractor._call_ollama("qwen3:8b", "Prompt for qwen3")
            qwen_call = post.call_args
            qwen_payload = qwen_call.kwargs["json"]
            self.assertEqual(qwen_payload["keep_alive"], settings.OLLAMA_KEEP_ALIVE)
            self.assertEqual(
                qwen_payload["options"],
                {
                    "temperature": 0,
                    "num_ctx": settings.OLLAMA_NUM_CTX,
                    "seed": settings.OLLAMA_SEED,
                },
            )
            self.assertIs(qwen_payload["think"], False)
            self.assertEqual(
                qwen_call.kwargs["timeout"],
                float(settings.CV_EXTRACTION_TIMEOUT_SECONDS),
            )

            post.reset_mock()
            CvExtractor._call_ollama("llama3.1:8b", "Prompt for llama")
            llama_payload = post.call_args.kwargs["json"]
            self.assertEqual(llama_payload["keep_alive"], settings.OLLAMA_KEEP_ALIVE)
            self.assertEqual(llama_payload["options"]["num_ctx"], settings.OLLAMA_NUM_CTX)
            self.assertEqual(llama_payload["options"]["seed"], settings.OLLAMA_SEED)
            self.assertNotIn("think", llama_payload)

    def test_call_ollama_clamps_timeout_to_deadline_and_raises_when_expired(self):
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Van D",
                        "document_type": "CV",
                        "field_codes": [],
                        "work_milestones": [],
                        "certificates": [],
                    }
                )
            }
        }

        with patch("app.modules.cv_screening.extractor.httpx.post", return_value=fake_resp) as post:
            CvExtractor._call_ollama(
                "qwen3:8b",
                "Prompt",
                deadline=time.monotonic() + 5.0,
            )
            clamped_timeout = post.call_args.kwargs["timeout"]
            self.assertGreaterEqual(clamped_timeout, 1.0)
            self.assertLessEqual(clamped_timeout, 5.1)

        with patch("app.modules.cv_screening.extractor.httpx.post") as post:
            with self.assertRaises(TimeoutError):
                CvExtractor._call_ollama(
                    "qwen3:8b",
                    "Prompt",
                    deadline=time.monotonic() - 0.1,
                )
            post.assert_not_called()

    def test_oversized_cv_upload_returns_413_without_calling_extractor(self):
        settings.CV_MAX_BYTES = 128
        oversized = b"%PDF-1.4\n" + (b"A" * 512)

        with (
            patch("app.api.routes.CvExtractor.extract") as mock_extract,
            patch("app.modules.cv_screening.extractor.httpx.post") as mock_post,
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("huge.pdf", oversized, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 413)
        self.assertIn("128", resp.json()["detail"])
        mock_extract.assert_not_called()
        mock_post.assert_not_called()

    def test_oversized_cv_upload_aborts_chunked_read_early(self):
        settings.CV_MAX_BYTES = 100
        read_sizes: list[int] = []

        class _ChunkedUploadFile:
            def __init__(self):
                self._chunks = [b"A" * 64 for _ in range(10)]
                self._idx = 0

            async def read(self, size: int = -1) -> bytes:
                read_sizes.append(size)
                if self._idx >= len(self._chunks):
                    return b""
                if self._idx >= 2:
                    raise AssertionError("Should have aborted before reading third chunk")
                chunk = self._chunks[self._idx]
                self._idx += 1
                return chunk

        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(extract_cv_metadata(file=_ChunkedUploadFile(), evidence_type="CV"))

        self.assertEqual(ctx.exception.status_code, 413)
        self.assertEqual(read_sizes, [CV_READ_CHUNK_SIZE, CV_READ_CHUNK_SIZE])

    def test_run_with_total_timeout_timeouterror_returns_504(self):
        pdf = _make_text_pdf(
            "Valid text content inside PDF with more than forty characters for timeout test."
        )

        with patch(
            "app.api.cv_routes.run_with_total_timeout",
            side_effect=TimeoutError("Timed out waiting for available AI worker slot."),
        ):
            resp = self.client.post(
                "/api/v1/cv/extract",
                files={"file": ("cv.pdf", pdf, "application/pdf")},
                data={"evidence_type": "CV"},
            )

        self.assertEqual(resp.status_code, 504)
        self.assertEqual(resp.json()["detail"], "AI extraction timed out.")

    def test_cv_extract_participates_in_ollama_semaphore_and_does_not_block_healthz(self):
        pdf = _make_text_pdf(
            "Nguyen Minh Anh - Senior Tax Manager 2019-2025 Corporate Income Tax and Tax Advisory."
        )
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "message": {
                "content": json.dumps(
                    {
                        "full_name": "Nguyen Minh Anh",
                        "document_type": "CV",
                        "field_codes": ["CORPORATE_INCOME_TAX"],
                        "work_milestones": [],
                        "certificates": [],
                    }
                )
            }
        }

        max_slots = max(1, settings.OLLAMA_MAX_CONCURRENCY)
        pre_acquired = 0
        for _ in range(max_slots - 1):
            self.assertTrue(concurrency._OLLAMA_SEMAPHORE.acquire(timeout=1.0))
            pre_acquired += 1

        started = threading.Event()
        release = threading.Event()
        observed: dict[str, object] = {}

        def _blocking_post(*args, **kwargs):
            observed["deadline"] = concurrency.get_request_deadline()
            observed["semaphore_exhausted"] = not concurrency._OLLAMA_SEMAPHORE.acquire(blocking=False)
            started.set()
            if not release.wait(timeout=3.0):
                raise TimeoutError("Test release event timed out")
            return fake_resp

        async def _run_concurrent_check():
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
                extract_task = asyncio.create_task(
                    ac.post(
                        "/api/v1/cv/extract",
                        files={"file": ("cv.pdf", pdf, "application/pdf")},
                        data={"evidence_type": "CV"},
                    )
                )
                for _ in range(200):
                    if started.is_set():
                        break
                    await asyncio.sleep(0.01)
                self.assertTrue(started.is_set(), "CV extraction worker did not start")

                health_resp = await ac.get("/healthz")
                self.assertEqual(health_resp.status_code, 200)
                self.assertEqual(health_resp.json()["status"], "ok")

                release.set()
                return await extract_task

        try:
            with patch("app.modules.cv_screening.extractor.httpx.post", side_effect=_blocking_post):
                extract_resp = asyncio.run(_run_concurrent_check())
        finally:
            release.set()
            for _ in range(pre_acquired):
                concurrency._OLLAMA_SEMAPHORE.release()

        self.assertEqual(extract_resp.status_code, 200)
        self.assertEqual(extract_resp.json()["status"], "EXTRACTED")
        self.assertIsNotNone(observed.get("deadline"))
        self.assertTrue(observed.get("semaphore_exhausted"))


if __name__ == "__main__":
    unittest.main()


def test_certificate_keywords_do_not_match_substrings_of_unrelated_words():
    from types import SimpleNamespace
    from app.modules.cv_screening.extractor import _line_matches_certificate
    cert = SimpleNamespace(name="ACCA", issuer=None)
    assert not _line_matches_certificate("Capital planning experience", cert)
    assert _line_matches_certificate("ACCA certificate issued", cert)
