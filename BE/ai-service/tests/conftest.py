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
    monkeypatch.setattr(settings, "CIT_CONVERSATION_MODE", "off")


@pytest.fixture(autouse=True)
def _disable_startup_warmup_in_unit_tests(monkeypatch):
    """Prevent TestClient(app) lifespan runs from spawning background warm-up threads during unit tests."""
    monkeypatch.setattr(settings, "WARMUP_ON_STARTUP", False)


@pytest.fixture(autouse=True)
def _file_parser_boundary_for_unit_tests(monkeypatch, request):
    """Exercise parser/caller logic locally; real container boundaries have a separate integration suite."""
    if request.node.path.name not in {
        "test_cv_extractor.py", "test_document_extractor.py", "test_chat_attachments.py",
        "test_upload_limits.py", "test_ocr_limits.py",
    }:
        return
    from app.core.document_extractor import extract_document_text as raw_extract
    from app.modules.cv_screening.extractor import CvExtractor
    from app.modules.rag.query import attachment_processor
    from app.modules.cv_screening import extractor

    def cv_extract(data, **kwargs):
        kwargs.pop("deadline", None)
        return raw_extract(data, **kwargs, detect_kind_fn=CvExtractor._detect_kind,
                           ocr_pixmaps_fn=CvExtractor._ocr_pixmaps)

    def chat_extract(data, **kwargs):
        kwargs.pop("deadline", None)
        return raw_extract(data, **kwargs)

    monkeypatch.setattr(extractor, "extract_document_text", cv_extract)
    monkeypatch.setattr(attachment_processor, "extract_document_text", chat_extract)
