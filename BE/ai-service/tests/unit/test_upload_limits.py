"""Synthetic upload budgets and ASGI guards; no model or external service calls."""

import asyncio
import base64
import io
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.testclient import TestClient

from app.api import body_limit
from app.core import upload_limits
from app.modules.rag.query import attachment_processor


class AttachmentPreflightTests(unittest.TestCase):
    def test_exact_single_and_total_budgets(self):
        upload_limits.check_attachment_budgets(["YWI=", "YWI="], max_files=2, max_file_bytes=2, max_total_bytes=4)

    def test_one_extra_byte_in_same_base64_quantum_is_rejected(self):
        with self.assertRaisesRegex(upload_limits.AttachmentBudgetError, "SIZE_LIMIT"):
            upload_limits.check_attachment_budgets(["YWJj"], max_files=1, max_file_bytes=2, max_total_bytes=10)

    def test_total_limit_is_checked_before_any_decode_or_extraction(self):
        attachments = [SimpleNamespace(content_base64="YWI=", file_name="fixture.pdf") for _ in range(3)]
        with patch.object(attachment_processor.settings, "CHAT_ATTACHMENT_MAX_BYTES", 2), \
             patch.object(attachment_processor.settings, "CHAT_ATTACHMENT_MAX_TOTAL_BYTES", 4), \
             patch.object(attachment_processor.base64, "b64decode") as decode, \
             patch.object(attachment_processor, "extract_document_text") as extract:
            with self.assertRaises(attachment_processor.HTTPException) as error:
                attachment_processor.process_chat_attachments(attachments)
            self.assertEqual(error.exception.status_code, 413)
            decode.assert_not_called()
            extract.assert_not_called()

    def test_count_limit_precedes_decode(self):
        attachments = [SimpleNamespace(content_base64="YQ==") for _ in range(4)]
        with patch.object(attachment_processor.base64, "b64decode") as decode:
            with self.assertRaises(attachment_processor.HTTPException) as error:
                attachment_processor.process_chat_attachments(attachments)
            self.assertEqual(error.exception.status_code, 400)
            decode.assert_not_called()

    def test_raw_encoded_limit_precedes_strip_or_decode(self):
        with self.assertRaisesRegex(upload_limits.AttachmentBudgetError, "SIZE_LIMIT"):
            upload_limits.check_attachment_budgets([" " * 5], max_files=1, max_file_bytes=1, max_total_bytes=1)

    def test_oversized_file_precedes_decode(self):
        attachments = [SimpleNamespace(content_base64="YWJj", file_name="fixture.pdf")]
        with patch.object(attachment_processor.settings, "CHAT_ATTACHMENT_MAX_BYTES", 2), \
             patch.object(attachment_processor.base64, "b64decode") as decode:
            with self.assertRaises(attachment_processor.HTTPException) as error:
                attachment_processor.process_chat_attachments(attachments)
            self.assertEqual(error.exception.status_code, 413)
            decode.assert_not_called()

    def test_valid_payload_still_decodes_and_extracts(self):
        item = SimpleNamespace(content_base64=base64.b64encode(b"fixture").decode(), file_name="fixture.pdf")
        extracted = SimpleNamespace(ok=True, text="Fixture text " * 20, kind="pdf", unreadable_reason=None, page_count=1, truncated=False)
        with patch.object(attachment_processor, "extract_document_text", return_value=extracted) as extract:
            result = attachment_processor.process_chat_attachments([item])
        self.assertEqual(result, ("Fixture text " * 20).strip())
        self.assertEqual(extract.call_args.args[0], b"fixture")


class CvReadTests(unittest.IsolatedAsyncioTestCase):
    async def test_cv_read_is_bounded_and_exact_limit_passes(self):
        file = SimpleNamespace(read=AsyncMock(return_value=b"abcd"))
        with patch.object(upload_limits, "CV_UPLOAD_MAX_BYTES", 4):
            self.assertEqual(await upload_limits.read_cv_upload(file), b"abcd")
        file.read.assert_awaited_once_with(5)

    async def test_cv_excess_is_rejected(self):
        file = SimpleNamespace(read=AsyncMock(return_value=b"abcde"))
        with patch.object(upload_limits, "CV_UPLOAD_MAX_BYTES", 4):
            with self.assertRaisesRegex(upload_limits.AttachmentBudgetError, "CV_UPLOAD_SIZE_LIMIT"):
                await upload_limits.read_cv_upload(file)
        file.read.assert_awaited_once_with(5)


class CvEndpointLimitTests(unittest.TestCase):
    def test_reader_count_is_rejected_before_decoding(self):
        from app.chat_document_reader import app
        with patch.dict("os.environ", {"CHAT_DOCUMENT_READER_KEY": "fixture-key"}):
            response = TestClient(app).post(
                "/api/v1/chat/documents/excerpt",
                json={"question": "fixture", "attachments": [{"content_base64": "AA=="}] * 4},
                headers={"X-Internal-Key": "fixture-key"},
            )
        self.assertEqual(response.status_code,400)
        self.assertEqual(response.json(),{"detail":"TOO_MANY_ATTACHMENTS"})

    def test_reader_budget_response_does_not_echo_encoded_input(self):
        from app.chat_document_reader import app
        with patch.object(attachment_processor.settings, "CHAT_ATTACHMENT_MAX_BYTES", 2), \
             patch.object(attachment_processor.base64, "b64decode") as decode, \
             patch.dict("os.environ", {"CHAT_DOCUMENT_READER_KEY": "fixture-key"}):
            response = TestClient(app).post(
                "/api/v1/chat/documents/excerpt",
                json={"question": "fixture", "attachments": [{"content_base64": "PRIVATE_FIXTURE_PAYLOAD"}]},
                headers={"X-Internal-Key": "fixture-key"},
            )
        self.assertEqual(response.status_code,413)
        self.assertNotIn("PRIVATE_FIXTURE",response.text)
        decode.assert_not_called()

    def test_cv_oversize_never_reaches_extractor(self):
        from app.main import app
        with patch.object(upload_limits, "CV_UPLOAD_MAX_BYTES", 4), \
             patch("app.api.routes.CvExtractor.extract") as extract:
            response = TestClient(app).post("/api/v1/cv/extract", data={"evidence_type":"CV"},
                                            files={"file":("fake.pdf", b"12345", "application/pdf")})
        self.assertEqual(response.status_code,413)
        extract.assert_not_called()

    def test_multiple_cv_files_are_rejected_during_form_parsing(self):
        from app.main import app
        with patch("app.api.routes.CvExtractor.extract") as extract:
            response = TestClient(app).post("/api/v1/cv/extract", data={"evidence_type":"CV"}, files=[
                ("file",("first.pdf",b"first","application/pdf")),
                ("file",("second.pdf",b"second","application/pdf")),
            ])
        self.assertEqual(response.status_code,400)
        extract.assert_not_called()


class BodyLimitTests(unittest.TestCase):
    def setUp(self):
        self.called = []
        app = FastAPI()

        @app.post("/api/v1/chat/query")
        @app.post("/api/v1/chat/query/stream")
        async def chat(request: Request):
            value = await request.json()
            self.called.append(True)
            return value

        @app.post("/api/v1/cv/extract")
        async def cv(file: UploadFile = File(...)):
            self.called.append(True)
            return {"bytes": len(await file.read())}

        app.add_middleware(body_limit.RequestBodyLimitMiddleware)
        self.app = app
        self.client = TestClient(app)

    def test_declared_size_rejected_before_endpoint(self):
        with patch.object(body_limit, "CHAT_REQUEST_MAX_BYTES", 16):
            response = self.client.post("/api/v1/chat/query", content=b"{}", headers={"Content-Length": "17"})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(self.called, [])

    def test_actual_bytes_checked_even_when_declared_size_is_false(self):
        for path in ("/api/v1/chat/query", "/api/v1/chat/query/stream"):
            with patch.object(body_limit, "CHAT_REQUEST_MAX_BYTES", 16):
                response = self.client.post(path, content=b'{"x":"' + b"a" * 30 + b'"}', headers={"Content-Length": "1"})
            self.assertEqual(response.status_code, 413)
        self.assertEqual(self.called, [])

    def test_exact_request_limit_passes(self):
        with patch.object(body_limit, "CHAT_REQUEST_MAX_BYTES", 16):
            response = self.client.post("/api/v1/chat/query", content=b"{}" + b" " * 14)
        self.assertEqual(response.status_code, 200)

    def test_missing_content_length_and_cumulative_chunks(self):
        seen = []
        messages = iter([
            {"type": "http.request", "body": b"1234", "more_body": True},
            {"type": "http.request", "body": b"56789", "more_body": False},
        ])

        async def app(scope, receive, send):
            while True:
                message = await receive()
                seen.append(message["body"])
                if not message.get("more_body"):break

        async def receive():return next(messages)
        async def send(message):pass
        with patch.object(body_limit, "CHAT_REQUEST_MAX_BYTES", 8):
            with self.assertRaises(body_limit.HTTPException) as error:
                asyncio.run(body_limit.RequestBodyLimitMiddleware(app)(
                    {"type":"http", "method":"POST", "path":"/api/v1/chat/query", "headers":[]}, receive, send))
        self.assertEqual(error.exception.status_code, 413)
        self.assertEqual(seen, [b"1234"])

    def test_cv_chunk_limit_closes_partially_spooled_files(self):
        header = b'--fixture\r\nContent-Disposition: form-data; name="file"; filename="fake.pdf"\r\nContent-Type: application/pdf\r\n\r\n'
        messages = iter([
            {"type":"http.request", "body":header, "more_body":True},
            {"type":"http.request", "body":b"x" * 20, "more_body":False},
        ])
        opened = []
        sent = []

        def spool(*args, **kwargs):
            file = io.BytesIO()
            opened.append(file)
            return file

        async def receive():return next(messages)
        async def send(message):sent.append(message)
        scope={"type":"http", "asgi":{"version":"3.0"}, "http_version":"1.1", "method":"POST",
               "scheme":"http", "path":"/api/v1/cv/extract", "raw_path":b"/api/v1/cv/extract", "query_string":b"",
               "headers":[(b"content-type",b"multipart/form-data; boundary=fixture")], "server":("fixture",80), "client":("fixture",1)}
        with patch.object(body_limit, "CV_REQUEST_MAX_BYTES", len(header)+4), \
             patch("starlette.formparsers.SpooledTemporaryFile", side_effect=spool):
            asyncio.run(self.app(scope,receive,send))
        self.assertTrue(opened)
        self.assertTrue(all(file.closed for file in opened))
        self.assertEqual(next(message["status"] for message in sent if message["type"]=="http.response.start"),413)
        self.assertEqual(self.called,[])
