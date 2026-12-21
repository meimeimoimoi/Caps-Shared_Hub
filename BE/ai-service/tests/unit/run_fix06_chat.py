"""Opt-in Workflow -> RAG Query -> document reader and AI exercise on loopback only."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import threading
import time
from types import SimpleNamespace
from unittest.mock import patch
from urllib.request import ProxyHandler, build_opener

# Keep both standalone runners offline, including model initialization during imports.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

import uvicorn

from test_chat_attachments import _b64, _cit_hit, _make_docx, app, reader_app, settings


BE = Path(__file__).resolve().parents[3]


@contextmanager
def serve(application):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(
            application, lifespan="off", log_level="warning", access_log=False, ws="none"
        ))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(150):
                if server.started:
                    break
                if not thread.is_alive():
                    raise RuntimeError("Loopback ASGI service stopped")
                time.sleep(0.05)
            else:
                raise TimeoutError("Loopback ASGI service did not start")
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            thread.join(timeout=5)


@contextmanager
def rag_service(ai, reader, key, reader_key):
    dll = BE / "rag-query/bin/Debug/net9.0/rag-query.dll"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = {k: v for k, v in os.environ.items() if k.upper() in {
        "PATH", "SYSTEMROOT", "TEMP", "TMP", "USERPROFILE", "HOME", "LOCALAPPDATA", "APPDATA", "DOTNET_ROOT"
    }}
    env.update(ASPNETCORE_ENVIRONMENT="Production", ASPNETCORE_URLS=url,
               Jwt__Issuer="local-only", Jwt__Audience="fixture", Jwt__JwksUrl="",
               AiService__BaseUrl=ai, AiService__InternalKey=settings.INTERNAL_API_KEY,
               InternalApi__Key=key, ChatDocumentReader__BaseUrl=reader,
               ChatDocumentReader__InternalKey=reader_key, Logging__LogLevel__Default="Warning")
    with subprocess.Popen(["dotnet", str(dll)], cwd=BE / "tests", env=env) as proc:
        try:
            client = build_opener(ProxyHandler({}))
            for _ in range(100):
                if proc.poll() is not None:
                    raise RuntimeError("Local RAG Query stopped")
                try:
                    with client.open(url + "/healthz", timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.1)
            else:
                raise TimeoutError("Local RAG Query did not start")
            yield str(port)
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=10)


def reply(**fields):
    return SimpleNamespace(content=json.dumps(fields, ensure_ascii=False))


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
        serve(app) as ai,
        serve(reader_app) as reader,
        rag_service(ai, reader, key, reader_key) as port,
    ):
        rewrite.invoke.return_value = reply(
            is_follow_up=True, standalone_question="Chi phí dịch vụ trên hóa đơn được trừ khi tính thuế TNDN năm 2026?"
        )
        router.invoke.side_effect = lambda prompt, *a, **kw: reply(
            is_cit=True, period_start="2026-01-01" if "2026" in prompt else "2025-01-01",
            period_end="2026-12-31" if "2026" in prompt else "2025-12-31",
            needs_clarification=False, clarification_msg=None,
        )
        generate.invoke.return_value = reply(
            answerable=True, used_sources=[1], conclusion="Kiểm tra chi phí dịch vụ [1]."
        )
        subprocess.run([
            "dotnet", "test", "tests/Caps.Workflow.UnitTests", "--no-build", "--filter",
            "FullyQualifiedName~Local_chat_stack_reuses_only_the_chosen_file", "-v:minimal"
        ], env=dict(os.environ, FIX06_CHAT_LOOPBACK="1", FIX06_RAG_PORT=port, FIX06_RAG_KEY=key,
                    FIX06_DOC_A=docs[0], FIX06_DOC_B=docs[1]),
            cwd=BE, check=True, timeout=100)

        prompts = [call.args[0] for call in generate.invoke.call_args_list]
        assert len(prompts) == 4
        assert all(value in prompts[0] for value in values)
        for index, prompt in enumerate(prompts[1:3]):
            assert values[index] in prompt and values[1-index] not in prompt
        assert rewrite.invoke.called and "dịch vụ" in rewrite.invoke.call_args_list[0].args[0]
        assert "2026" in str(retrieve.call_args)
        assert "Công ty khác" in prompts[3]
        assert "dịch vụ trên hóa đơn" not in prompts[3]
        assert not any(value.split()[0] in prompts[3] for value in values)
        upstream = str([rewrite.invoke.call_args_list, router.invoke.call_args_list, retrieve.call_args_list, tools.call_args_list])
        for private in ["012345678901", "fixture@", "same.docx", *docs]:
            assert private not in upstream and all(private not in prompt for prompt in prompts)
        assert not any(value.split()[0] in upstream for value in values)
        print("PASS two same-name DOCX, HTTP and SSE selection, follow-up period and isolation")


if __name__ == "__main__":
    main()
