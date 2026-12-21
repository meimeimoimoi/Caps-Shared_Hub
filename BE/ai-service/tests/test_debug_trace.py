"""Content-bearing traces require a development environment and authenticated opt-in."""

import json
import logging
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.core.debug_trace import RunIdLogFilter, request_trace  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas.chat_dto import ChatQueryResponse  # noqa: E402

KEY = "unit-test-internal-key"
CHAT_BODY = {"question": "Thuế suất thuế TNDN phổ thông năm 2026 là bao nhiêu?", "user_tax_period": "2026"}
DEBUG_KEYS = {
    "run_id",
    "endpoint",
    "models",
    "retrieved_chunks",
    "attempts",
    "guardrails",
    "refusal_reason",
    "rewritten_question",
    "timings_ms",
    "log",
}
CHUNK_KEYS = {
    "rank",
    "legal_source_id",
    "document_number",
    "article",
    "clause",
    "point",
    "score_before_rerank",
    "score_after_rerank",
    "effective_from",
    "effective_to",
    "text_preview",
}


def _fake_hit():
    return SimpleNamespace(
        score=0.91,
        payload={
            "legal_source_id": "src-1",
            "document_number": "67/2025/QH15",
            "document_title": "Luật Thuế thu nhập doanh nghiệp",
            "article": "Điều 10",
            "clause": "Khoản 1",
            "point": None,
            "text_content": "Thuế suất thuế thu nhập doanh nghiệp là 20%. " * 20,
            "effective_from": "2025-10-01",
            "effective_to": None,
            "rerank_score": 0.42,
        },
    )


class DebugTraceTests(unittest.TestCase):
    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        self._orig_require = settings.REQUIRE_INTERNAL_API_KEY
        settings.INTERNAL_API_KEY = KEY
        settings.REQUIRE_INTERNAL_API_KEY = False
        self._patches = [
            patch.object(settings, "APP_ENV", "dev"),
            patch("app.main.init_qdrant"),
            patch(
                "app.api.routes.ScopeRouter.analyze",
                return_value=SimpleNamespace(
                    is_cit=True,
                    needs_clarification=False,
                    period_start=SimpleNamespace(isoformat=lambda: "2026-01-01"),
                    period_end=SimpleNamespace(isoformat=lambda: "2026-12-31"),
                ),
            ),
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", side_effect=lambda *a, **k: [_fake_hit()]),
            patch("app.api.routes.TemporalRetriever.has_unavailable_explicit_document", return_value=False),
            # The model keeps declaring the question not answerable: one retry, then a refusal.
            patch(
                "app.modules.rag.generation.generator.llm_model",
                **{"invoke.return_value": SimpleNamespace(content='{"answerable": false}')},
            ),
        ]
        for p in self._patches:
            p.start()
        self.client = TestClient(app)

    def tearDown(self):
        for p in reversed(self._patches):
            p.stop()
        settings.INTERNAL_API_KEY = self._orig_key
        settings.REQUIRE_INTERNAL_API_KEY = self._orig_require

    def test_no_debug_header_returns_the_plain_response(self):
        resp = self.client.post("/api/v1/chat/query", json=CHAT_BODY, headers={"X-Internal-Key": KEY})

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(set(resp.json()), set(ChatQueryResponse.model_fields))
        self.assertNotIn("debug", resp.json())

    def test_production_never_returns_content_bearing_debug_trace(self):
        with patch.object(settings, "APP_ENV", "production"):
            resp = self.client.post(
                "/api/v1/chat/query",
                json=CHAT_BODY,
                headers={"X-Debug-Trace": "1", "X-Internal-Key": KEY},
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(set(resp.json()), set(ChatQueryResponse.model_fields))

    def test_production_stream_returns_result_without_debug_trace(self):
        with patch.object(settings, "APP_ENV", "production"):
            resp = self.client.post(
                "/api/v1/chat/query/stream",
                json=CHAT_BODY,
                headers={"X-Debug-Trace": "1", "X-Internal-Key": KEY},
            )

        self.assertEqual(resp.status_code, 200)
        result_frames = [frame for frame in resp.text.split("\n\n") if frame.startswith("event: result\ndata: ")]
        self.assertEqual(len(result_frames), 1)
        result = json.loads(result_frames[0].removeprefix("event: result\ndata: "))
        self.assertEqual(set(result), set(ChatQueryResponse.model_fields))

    def test_debug_header_without_a_valid_key_returns_no_debug(self):
        # The internal key gate still rejects a missing or wrong key before any trace is built.
        for headers in ({"X-Debug-Trace": "1"}, {"X-Debug-Trace": "1", "X-Internal-Key": "wrong"}):
            resp = self.client.post("/api/v1/chat/query", json=CHAT_BODY, headers=headers)
            self.assertEqual(resp.status_code, 401)
            self.assertNotIn("debug", resp.text)

        # In dev with no key configured the endpoint is open, but the trace is never given out.
        settings.INTERNAL_API_KEY = ""
        resp = self.client.post("/api/v1/chat/query", json=CHAT_BODY, headers={"X-Debug-Trace": "1"})
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn("debug", resp.json())

    def test_debug_header_with_valid_key_adds_the_trace(self):
        resp = self.client.post(
            "/api/v1/chat/query",
            json=CHAT_BODY,
            headers={"X-Debug-Trace": "1", "X-Internal-Key": KEY, "X-Run-Id": "eval-run-7"},
        )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(set(body) - {"debug"}, set(ChatQueryResponse.model_fields))
        debug = body["debug"]
        self.assertEqual(set(debug), DEBUG_KEYS)
        self.assertEqual(debug["run_id"], "eval-run-7")
        self.assertEqual(debug["models"]["llm"], settings.LLM_MODEL)

        chunk = debug["retrieved_chunks"][0]
        self.assertEqual(set(chunk), CHUNK_KEYS)
        self.assertEqual(chunk["document_number"], "67/2025/QH15")
        self.assertEqual(chunk["score_before_rerank"], 0.91)
        self.assertEqual(chunk["score_after_rerank"], 0.42)
        self.assertEqual(len(chunk["text_preview"]), 300)

        self.assertEqual([a["attempt"] for a in debug["attempts"]], [1, 2])
        self.assertEqual(debug["attempts"][0]["raw_output"], '{"answerable": false}')
        self.assertIn("not_answerable", {v["code"] for v in debug["guardrails"]})
        self.assertEqual(body["answer_status"], "REJECTED")
        self.assertEqual(debug["refusal_reason"], "not_answerable")
        self.assertIsNone(debug["rewritten_question"])
        self.assertTrue(
            {"query_rewrite", "scope_routing", "retrieval", "generation", "total"}
            <= set(debug["timings_ms"])
        )
        self.assertTrue(any("Chat answer rejected" in line for line in debug["log"]))
        self.assertNotIn(KEY, resp.text)

    def test_debug_trace_records_rewritten_question_and_forwards_effective_inputs(self):
        rewritten = "Chi phí tiếp khách có được trừ khi tính thuế TNDN năm 2025 không?"
        captured_calls = {}

        def _fake_analyze(question, tax_period, **kwargs):
            captured_calls["scope"] = (question, tax_period)
            return SimpleNamespace(
                is_cit=True,
                needs_clarification=False,
                period_start=SimpleNamespace(isoformat=lambda: "2025-01-01"),
                period_end=SimpleNamespace(isoformat=lambda: "2025-12-31"),
            )

        def _fake_retrieve(question, p_start, p_end, **kwargs):
            captured_calls["retrieve"] = (question, p_start, p_end)
            return [_fake_hit()]

        def _fake_unavailable(question, retrieved, p_start, p_end):
            captured_calls["unavailable"] = (question, p_start, p_end)
            return False

        def _fake_generate(question, retrieved, period_str, **kwargs):
            captured_calls["generate"] = (question, period_str)
            return {
                "answer_status": "ANSWERED",
                "answer": "Được trừ theo quy định [1].",
                "citations": [],
            }

        body = {
            "question": "Chi phí này tính thế nào?",
            "history": [
                {
                    "role": "user",
                    "content": "Chi phí tiếp khách năm 2025 có được trừ không?",
                    "period_start": "2025-01-01",
                    "period_end": "2025-12-31",
                },
                {
                    "role": "assistant",
                    "content": "Chi phí tiếp khách được trừ nếu đáp ứng đủ điều kiện.",
                    "period_start": "2025-01-01",
                    "period_end": "2025-12-31",
                },
            ],
        }
        with (
            patch(
                "app.modules.rag.query.query_rewriter.extractor_llm_model",
                **{
                    "invoke.return_value": SimpleNamespace(
                        content=f'{{"is_follow_up": true, "standalone_question": "{rewritten}"}}'
                    )
                },
            ),
            patch("app.api.routes.ScopeRouter.analyze", side_effect=_fake_analyze),
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", side_effect=_fake_retrieve),
            patch(
                "app.api.routes.TemporalRetriever.has_unavailable_explicit_document",
                side_effect=_fake_unavailable,
            ),
            patch("app.api.routes.GroundedGenerator.generate_answer", side_effect=_fake_generate),
        ):
            resp = self.client.post(
                "/api/v1/chat/query",
                json=body,
                headers={"X-Debug-Trace": "1", "X-Internal-Key": KEY},
            )

        self.assertEqual(resp.status_code, 200)
        debug = resp.json()["debug"]
        self.assertEqual(set(debug), DEBUG_KEYS)
        self.assertEqual(debug["rewritten_question"], rewritten)
        self.assertIn("query_rewrite", debug["timings_ms"])
        self.assertEqual(captured_calls["scope"], (rewritten, "2025-01-01..2025-12-31"))
        self.assertEqual(captured_calls["retrieve"], (rewritten, "2025-01-01", "2025-12-31"))
        self.assertEqual(captured_calls["unavailable"], (rewritten, "2025-01-01", "2025-12-31"))
        self.assertEqual(captured_calls["generate"], (rewritten, "2025-01-01 đến 2025-12-31"))

    def test_debug_trace_generates_a_run_id_and_ignores_an_unsafe_one(self):
        resp = self.client.post(
            "/api/v1/chat/query",
            json=CHAT_BODY,
            headers={"X-Debug-Trace": "1", "X-Internal-Key": KEY, "X-Run-Id": "bad id\nINJECTED"},
        )

        run_id = resp.json()["debug"]["run_id"]
        self.assertRegex(run_id, r"^[0-9a-f]{12}$")

    def test_drafting_debug_trace(self):
        fake_draft = {
            "content": {"summary": "Draft"},
            "content_hash": "abc",
            "has_unauthorized_numbers": False,
            "unauthorized_numbers": [],
        }
        body = {
            "document_id": "doc-1",
            "snapshot_data": {"revenue": 100},
            "template_schema": {},
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
        }
        with (
            patch("app.api.routes.TemporalRetriever.retrieve", return_value=[_fake_hit()]),
            patch("app.api.routes.DocumentDrafter.generate_draft", return_value=fake_draft),
        ):
            plain = self.client.post("/api/v1/drafting/generate", json=body, headers={"X-Internal-Key": KEY})
            traced = self.client.post(
                "/api/v1/drafting/generate", json=body, headers={"X-Internal-Key": KEY, "X-Debug-Trace": "1"}
            )
            with patch.object(settings, "APP_ENV", "production"):
                production = self.client.post(
                    "/api/v1/drafting/generate", json=body, headers={"X-Internal-Key": KEY, "X-Debug-Trace": "1"}
                )

        self.assertEqual(production.status_code, 200)
        self.assertEqual(production.json(), plain.json())
        self.assertNotIn("debug", plain.json())
        self.assertEqual(set(traced.json()["debug"]), DEBUG_KEYS)
        self.assertEqual(traced.json()["debug"]["endpoint"], "drafting/generate")
        self.assertEqual({k: v for k, v in traced.json().items() if k != "debug"}, plain.json())


class RunIdLogTagTests(unittest.TestCase):
    def _tag(self) -> str:
        record = logging.LogRecord("app.test", logging.INFO, __file__, 1, "msg", None, None)
        RunIdLogFilter().filter(record)
        return record.run_tag

    def test_log_lines_carry_the_run_id_only_inside_a_run(self):
        self.assertEqual(self._tag(), "")
        with request_trace("chat/query", enabled=False, run_id="eval-run-7"):
            self.assertEqual(self._tag(), " [run=eval-run-7]")
        self.assertEqual(self._tag(), "")


if __name__ == "__main__":
    unittest.main()
