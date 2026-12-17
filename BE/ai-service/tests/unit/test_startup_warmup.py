"""Unit tests for startup background warm-up, Ollama readyz context parity, and local HF cache loading."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app import main as main_module
from app.config import settings
from app.core.qdrant import init_qdrant as real_init_qdrant
from app.modules.rag.retrieval.reranker_model import _CrossEncoderReranker


def _ok_response() -> SimpleNamespace:
    return SimpleNamespace(status_code=200)


def test_lifespan_starts_warmup_when_enabled_and_real_init_qdrant(monkeypatch):
    started_threads: list[tuple[object, str | None]] = []

    class FakeThread:
        def __init__(self, target=None, name=None, daemon=None):
            self.target = target
            self.name = name
            self.daemon = daemon

        def start(self):
            started_threads.append((self.target, self.name))

    monkeypatch.setattr(settings, "WARMUP_ON_STARTUP", True)
    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "test-key")
    monkeypatch.setattr(main_module, "init_qdrant", real_init_qdrant)
    # Keep real_init_qdrant function identity/module while stubbing Qdrant network calls inside it.
    monkeypatch.setattr("app.core.qdrant.qdrant_client", MagicMock())
    monkeypatch.setattr(main_module.threading, "Thread", FakeThread)

    async def _run():
        async with main_module.lifespan(main_module.app):
            pass

    asyncio.run(_run())
    assert started_threads == [(main_module._warmup_ollama_models, "ollama-warmup")]


def test_lifespan_skips_warmup_when_disabled_or_mocked(monkeypatch):
    started_threads: list[object] = []

    class FakeThread:
        def __init__(self, target=None, name=None, daemon=None):
            self.target = target

        def start(self):
            started_threads.append(self.target)

    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "test-key")
    monkeypatch.setattr(main_module.threading, "Thread", FakeThread)

    # Case 1: WARMUP_ON_STARTUP=False with real init_qdrant
    monkeypatch.setattr(settings, "WARMUP_ON_STARTUP", False)
    monkeypatch.setattr(main_module, "init_qdrant", real_init_qdrant)
    monkeypatch.setattr("app.core.qdrant.qdrant_client", MagicMock())

    async def _run():
        async with main_module.lifespan(main_module.app):
            pass

    asyncio.run(_run())
    assert started_threads == []

    # Case 2: WARMUP_ON_STARTUP=True but init_qdrant is mocked
    monkeypatch.setattr(settings, "WARMUP_ON_STARTUP", True)
    monkeypatch.setattr(main_module, "init_qdrant", MagicMock())
    asyncio.run(_run())
    assert started_threads == []


def test_warmup_and_readyz_probe_sync_ollama_context_and_run_reranker(monkeypatch):
    post_calls: list[tuple[str, dict]] = []
    reranker_calls = 0

    def fake_post(url, json, timeout):
        post_calls.append((url, json))
        return _ok_response()

    def fake_warmup_reranker():
        nonlocal reranker_calls
        reranker_calls += 1

    monkeypatch.setattr(main_module.httpx, "post", fake_post)
    monkeypatch.setattr(main_module, "warmup_reranker", fake_warmup_reranker)
    monkeypatch.setattr(main_module, "_last_ollama_probe_ok_at", 0.0)

    main_module._warmup_ollama_models()
    assert reranker_calls == 1
    assert len(post_calls) == 2

    gen_url, gen_payload = post_calls[0]
    emb_url, emb_payload = post_calls[1]
    assert gen_url.endswith("/api/generate")
    assert gen_payload["keep_alive"] == settings.OLLAMA_KEEP_ALIVE
    assert gen_payload["options"]["num_ctx"] == settings.OLLAMA_NUM_CTX
    assert gen_payload["options"]["seed"] == settings.OLLAMA_SEED
    assert gen_payload["think"] is False
    assert emb_url.endswith("/api/embeddings")
    assert emb_payload["keep_alive"] == settings.OLLAMA_KEEP_ALIVE

    post_calls.clear()
    assert main_module._probe_ollama_inference() is True
    assert len(post_calls) == 1
    probe_payload = post_calls[0][1]
    assert probe_payload["keep_alive"] == settings.OLLAMA_KEEP_ALIVE
    assert probe_payload["options"]["num_ctx"] == settings.OLLAMA_NUM_CTX
    assert probe_payload["options"]["seed"] == settings.OLLAMA_SEED
    assert probe_payload["think"] is False


def test_reranker_load_prefers_local_cache_before_hub_fallback(monkeypatch):
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tokenizer_calls: list[bool] = []
    model_calls: list[bool] = []

    class DummyModel(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.linear = torch.nn.Linear(2, 1)

    def fake_tok_from_pretrained(name, *, local_files_only=False, **kwargs):
        tokenizer_calls.append(local_files_only)
        return MagicMock()

    def fake_model_from_pretrained(name, *, local_files_only=False, **kwargs):
        model_calls.append(local_files_only)
        return DummyModel()

    monkeypatch.setattr(settings, "RAG_RERANKER_DEVICE", "cpu")
    monkeypatch.setattr(AutoTokenizer, "from_pretrained", fake_tok_from_pretrained)
    monkeypatch.setattr(
        AutoModelForSequenceClassification,
        "from_pretrained",
        fake_model_from_pretrained,
    )

    reranker = _CrossEncoderReranker()
    reranker._load()
    assert tokenizer_calls == [True]
    assert model_calls == [True]

    # When local cache misses with OSError, it falls back once to local_files_only=False.
    tokenizer_calls.clear()
    model_calls.clear()

    def fake_tok_miss(name, *, local_files_only=False, **kwargs):
        tokenizer_calls.append(local_files_only)
        if local_files_only:
            raise OSError("missing local cache")
        return MagicMock()

    def fake_model_miss(name, *, local_files_only=False, **kwargs):
        model_calls.append(local_files_only)
        if local_files_only:
            raise OSError("missing local cache")
        return DummyModel()

    monkeypatch.setattr(AutoTokenizer, "from_pretrained", fake_tok_miss)
    monkeypatch.setattr(
        AutoModelForSequenceClassification,
        "from_pretrained",
        fake_model_miss,
    )

    reranker_fallback = _CrossEncoderReranker()
    reranker_fallback._load()
    assert tokenizer_calls == [True, False]
    assert model_calls == [True, False]
