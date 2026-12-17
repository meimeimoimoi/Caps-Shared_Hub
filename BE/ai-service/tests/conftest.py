import pytest

from app.config import settings


@pytest.fixture(autouse=True)
def _disable_live_hf_reranker_in_unit_tests(monkeypatch):
    """Avoid downloading multi-GB HuggingFace weights during offline unit tests unless explicitly enabled."""
    monkeypatch.setattr(settings, "RAG_RERANKER_ENABLED", False)


@pytest.fixture(autouse=True)
def _disable_live_calc_tool_calling_in_unit_tests(monkeypatch):
    """Keep existing unit tests deterministic without live Ollama tool-calling unless explicitly enabled."""
    monkeypatch.setattr(settings, "CALC_TOOL_CALLING_ENABLED", False)


@pytest.fixture(autouse=True)
def _disable_startup_warmup_in_unit_tests(monkeypatch):
    """Prevent TestClient(app) lifespan runs from spawning background warm-up threads during unit tests."""
    monkeypatch.setattr(settings, "WARMUP_ON_STARTUP", False)
