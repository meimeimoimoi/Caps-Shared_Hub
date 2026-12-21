"""Run the browser against the isolated FIX-06 pipeline without contacting model providers."""
import json
import os
import secrets
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from run_fix06_chat import (
    BE, _b64, _cit_hit, _make_docx, app, reader_app, settings, serve, rag_service, reply,
)


def main():
    key, reader_key = secrets.token_hex(24), secrets.token_hex(24)
    values = ["120000000 đồng", "370000000 đồng"]
    docs = [_b64(_make_docx(f"CCCD: 012345678901\nChi phí dịch vụ {v}\nfixture@example.test")) for v in values]
    with (
        patch.dict(os.environ, {"CHAT_DOCUMENT_READER_KEY": reader_key}),
        patch.object(settings, "INTERNAL_API_KEY", secrets.token_hex(24)),
        patch.object(settings, "RAG_RERANKER_ENABLED", False),
        patch("app.modules.rag.query.query_rewriter.extractor_llm_model") as rewrite,
        patch("app.modules.rag.query.router.llm_model") as router,
        patch("app.api.routes.TemporalRetriever.retrieve_for_chat", return_value=[_cit_hit()]) as retrieve,
        patch("app.modules.rag.generation.generator.llm_model") as generate,
        patch("app.modules.rag.tools.dispatcher.invoke_ollama_tools",
              return_value=SimpleNamespace(tool_calls=[], latency_ms=0)) as tools,
        TemporaryDirectory(prefix="fix06-chat-") as tmp,
        serve(app) as ai,
        serve(reader_app) as reader,
        rag_service(ai, reader, key, reader_key) as port,
    ):
        probe = os.path.join(tmp, "events.jsonl")

        def record(stage, prompt):
            text = str(prompt)
            if any(value in text for value in ["012345678901", "fixture@", "same.docx", *docs]):
                raise AssertionError("Unfiltered attachment or identifier")
            with open(probe, "a", encoding="utf-8") as output:
                output.write(json.dumps([stage, text], ensure_ascii=False) + "\n")

        def resolve(prompt, *args, **kwargs):
            record("rewrite", prompt)
            question = prompt.split('Câu hỏi mới của người dùng: "')[-1].split('"')[0]
            if not question.startswith(("Khoản đó", "Còn năm", "Còn hóa đơn", "Quay lại", "Còn doanh thu")):
                return reply(is_follow_up=False, standalone_question=question)
            if "doanh thu" in question:
                if "125 triệu đồng" not in prompt:
                    raise AssertionError("Missing original amount")
                return reply(is_follow_up=True, standalone_question="Doanh thu thực tế 125 triệu đồng tính thuế TNDN năm 2025?")
            period = "2026" if "Còn năm 2026" in prompt else "2025"
            return reply(
                is_follow_up=True,
                standalone_question=f"Chi phí dịch vụ trên hóa đơn được trừ khi tính thuế TNDN năm {period}?",
            )

        def search(*args, **kwargs):
            record("search", (args, kwargs))
            return [_cit_hit()]

        def answer(prompt, *args, **kwargs):
            record("answer", prompt)
            return reply(answerable=True, used_sources=[1], conclusion="Kiểm tra chi phí dịch vụ [1].")

        rewrite.invoke.side_effect = resolve
        generate.invoke.side_effect = answer
        retrieve.side_effect = search
        router.invoke.side_effect = lambda prompt, *a, **kw: reply(
            is_cit=True, period_start="2026-01-01" if "2026" in prompt else "2025-01-01",
            period_end="2026-12-31" if "2026" in prompt else "2025-12-31",
            needs_clarification=False, clarification_msg=None,
        )
        subprocess.run([
            "pwsh", "-NoProfile", "-File", "tests/run-d03-synthetic-api.ps1",
            "-PrivacyPolicy", "-ChatBrowser",
            "-WorkflowDll", "workflow/Api/bin/Debug/net9.0/Caps.Workflow.Api.dll",
            "-GatewayDll", "gateway/bin/Debug/net9.0/gateway.dll",
            "-FixtureDll", "tests/Workflow.IntegrationTests/bin/Debug/net9.0/Workflow.IntegrationTests.dll",
        ], env=dict(os.environ, Services__RagQuery="http://127.0.0.1:" + port,
                    Services__RagQueryInternalKey=key, FIX06_PROBE=probe,
                    FIX06_DOC_A=docs[0], FIX06_DOC_B=docs[1]),
            cwd=BE, check=True)
        assert generate.invoke.called and tools.called
        upstream = str([router.invoke.call_args_list, tools.call_args_list, rewrite.invoke.call_args_list,
                        retrieve.call_args_list, generate.invoke.call_args_list])
        for private in ["012345678901", "fixture@", "same.docx", *docs]:
            assert private not in upstream, "Unexpected private data in model inputs"


if __name__ == "__main__":
    main()
