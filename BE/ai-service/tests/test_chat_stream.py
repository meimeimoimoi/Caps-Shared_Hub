"""Unit tests for the SSE /api/v1/chat/query/stream endpoint."""

import json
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
from app.main import app  # noqa: E402
from app.schemas.statuses import AnswerStatus, ScopeResult  # noqa: E402


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    """Parse SSE frames (event + JSON data) into an ordered list of tuples."""
    events: list[tuple[str, dict]] = []
    event_name = "message"
    data_lines: list[str] = []
    for line in raw_text.splitlines():
        if line == "":
            if data_lines:
                events.append((event_name, json.loads("\n".join(data_lines))))
            event_name = "message"
            data_lines = []
        elif line.startswith("event:"):
            event_name = line[len("event:") :].strip()
        elif line.startswith("data:"):
            data_lines.append(line[len("data:") :].strip())
    if data_lines:
        events.append((event_name, json.loads("\n".join(data_lines))))
    return events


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
            "text_content": "Thuế suất thuế thu nhập doanh nghiệp là 20%.",
            "effective_from": "2025-10-01",
            "effective_to": None,
            "rerank_score": 0.42,
        },
    )


class ChatStreamTests(unittest.TestCase):
    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        self._orig_require = settings.REQUIRE_INTERNAL_API_KEY
        settings.INTERNAL_API_KEY = "test-key"
        settings.REQUIRE_INTERNAL_API_KEY = False

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        settings.REQUIRE_INTERNAL_API_KEY = self._orig_require

    def test_stream_emits_ordered_stages_and_validated_result(self):
        with (
            patch("app.main.init_qdrant"),
            patch(
                "app.api.routes.ScopeRouter.analyze",
                return_value=SimpleNamespace(
                    is_cit=True,
                    needs_clarification=False,
                    period_start=SimpleNamespace(isoformat=lambda: "2026-01-01"),
                    period_end=SimpleNamespace(isoformat=lambda: "2026-12-31"),
                    canonical_query=None,
                ),
            ),
            patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[_fake_hit()]),
            patch("app.api.routes.TemporalRetriever.has_unavailable_explicit_document", return_value=False),
            patch(
                "app.api.routes.GroundedGenerator.generate_answer",
                return_value={
                    "answer_status": AnswerStatus.ANSWERED,
                    "answer": "Thuế suất phổ thông là 20% [1].",
                    "citations": [],
                },
            ),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/chat/query/stream",
                json={"question": "Thuế suất TNDN năm 2026 là bao nhiêu?", "user_tax_period": "2026"},
                headers={"X-Internal-Key": "test-key"},
            )

        self.assertEqual(resp.status_code, 200)
        self.assertIn("text/event-stream", resp.headers["content-type"])
        events = _parse_sse(resp.text)
        stage_names = [payload["stage"] for name, payload in events if name == "stage"]
        self.assertEqual(stage_names, ["query_rewrite", "scope_routing", "retrieval", "generation"])

        result_events = [payload for name, payload in events if name == "result"]
        self.assertEqual(len(result_events), 1)
        result = result_events[0]
        self.assertEqual(result["scope_result"], ScopeResult.IN_SCOPE.value)
        self.assertEqual(result["answer_status"], AnswerStatus.ANSWERED.value)
        self.assertEqual(result["period_start"], "2026-01-01")
        self.assertEqual(result["period_end"], "2026-12-31")
        self.assertNotIn("debug", result)

    def test_stream_short_circuits_on_out_of_scope(self):
        with (
            patch("app.main.init_qdrant"),
            patch(
                "app.api.routes.ScopeRouter.analyze",
                return_value=SimpleNamespace(
                    is_cit=False,
                    needs_clarification=False,
                    period_start=None,
                    period_end=None,
                    out_of_scope_msg="Ngoài phạm vi TNDN.",
                ),
            ),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/chat/query/stream",
                json={"question": "Thuế TNCN giảm trừ gia cảnh bao nhiêu?"},
                headers={"X-Internal-Key": "test-key"},
            )

        self.assertEqual(resp.status_code, 200)
        events = _parse_sse(resp.text)
        stage_names = [payload["stage"] for name, payload in events if name == "stage"]
        self.assertEqual(stage_names, ["query_rewrite", "scope_routing"])
        result = [payload for name, payload in events if name == "result"][0]
        self.assertEqual(result["scope_result"], ScopeResult.OUT_OF_SCOPE.value)
        self.assertEqual(result["answer_status"], AnswerStatus.REJECTED.value)

    def test_ambiguous_intent_filters_identifiers_before_rewrite_and_scope(self):
        prompt = "Bạn muốn hỏi về thủ tục hay số tiền phải nộp?"
        history = [{"role": "user", "content": "Quyết toán thuế. prior@example.com"}]
        client = TestClient(app)
        for path in ("query", "query/stream", "scope"):
            for turns in ([], history):
                with (
                    self.subTest(path=path, has_history=bool(turns)),
                    patch("app.api.routes.QueryRewriter.rewrite", return_value=SimpleNamespace(
                        effective_question="Thuế TNDN. rewritten@example.com",
                        effective_tax_period=None,
                        was_rewritten=True,
                    )) as rewrite,
                    patch("app.api.routes.ScopeRouter.analyze", return_value=SimpleNamespace(
                        is_cit=True, period_start=None, period_end=None,
                        needs_clarification=False, intent_question=prompt,
                    )) as scope,
                    patch("app.api.routes.TemporalRetriever.retrieve_for_chat") as retrieve,
                    patch("app.api.routes.GroundedGenerator.generate_answer") as generate,
                ):
                    response = client.post(
                        f"/api/v1/chat/{path}",
                        json={"question": "Doanh nghiệp quyết toán. fake@example.com", "history": turns},
                        headers={"X-Internal-Key": "test-key"},
                    )
                    self.assertEqual(response.status_code, 200)
                    if turns:
                        rewrite.assert_called_once()
                        question, previous = rewrite.call_args.args[:2]
                        self.assertIn("quyết toán", question)
                        self.assertNotIn("fake@example.com", question)
                        self.assertIn("Quyết toán", previous[0].content)
                        self.assertNotIn("prior@example.com", previous[0].content)
                    else:
                        rewrite.assert_not_called()
                    scope.assert_called_once()
                    routed = scope.call_args.args[0]
                    self.assertIn("TNDN" if turns else "quyết toán", routed)
                    self.assertNotIn("@example.com", routed)
                    retrieve.assert_not_called()
                    generate.assert_not_called()
                    if path == "query/stream":
                        events = _parse_sse(response.text)
                        self.assertNotIn("error", [name for name, _ in events])
                        result, = [data for name, data in events if name == "result"]
                    elif path == "scope":
                        self.assertIsNone(response.json()["reader_question"])
                        result = response.json()["answer"]
                    else:
                        result = response.json()
                    self.assertEqual(result["answer_status"], AnswerStatus.NEED_CLARIFICATION.value)
                    self.assertEqual(result["answer"], prompt)

    def test_stream_emits_error_event_on_timeout(self):
        with (
            patch("app.main.init_qdrant"),
            patch("app.api.routes.ScopeRouter.analyze", side_effect=TimeoutError("boom")),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/chat/query/stream",
                json={"question": "Thuế suất TNDN năm 2026 là bao nhiêu?"},
                headers={"X-Internal-Key": "test-key"},
            )

        self.assertEqual(resp.status_code, 200)
        events = _parse_sse(resp.text)
        error_events = [payload for name, payload in events if name == "error"]
        self.assertEqual(len(error_events), 1)
        self.assertEqual(error_events[0]["status"], 504)

    def test_stream_includes_debug_trace_when_requested_with_valid_key(self):
        with (
            patch("app.main.init_qdrant"),
            patch(
                "app.api.routes.ScopeRouter.analyze",
                return_value=SimpleNamespace(
                    is_cit=False,
                    needs_clarification=False,
                    period_start=None,
                    period_end=None,
                    out_of_scope_msg="Ngoài phạm vi.",
                ),
            ),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/chat/query/stream",
                json={"question": "Thuế TNCN?"},
                headers={"X-Debug-Trace": "1", "X-Internal-Key": "test-key", "X-Run-Id": "sse-run-1"},
            )

        self.assertEqual(resp.status_code, 200)
        events = _parse_sse(resp.text)
        result = [payload for name, payload in events if name == "result"][0]
        self.assertIn("debug", result)
        self.assertEqual(result["debug"]["run_id"], "sse-run-1")
        self.assertEqual(result["debug"]["endpoint"], "chat/query/stream")


if __name__ == "__main__":
    unittest.main()
