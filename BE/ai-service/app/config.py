import re
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict  # noqa: I001


def parse_supported_tax_years(raw: str | None) -> set[str]:
    """Parse DRAFT_SUPPORTED_TAX_YEARS into an explicit 4-digit year allowlist, or empty set for any valid year."""
    cleaned = (raw or "").strip()
    if not cleaned or cleaned.lower() in ("*", "auto"):
        return set()

    years: set[str] = set()
    for part in cleaned.split(","):
        token = part.strip()
        if not token:
            continue
        if not re.fullmatch(r"\d{4}", token) or not (1900 <= int(token) <= 2100):
            raise ValueError(
                f"Invalid tax year '{token}' in DRAFT_SUPPORTED_TAX_YEARS; expected a 4-digit year in 1900..2100."
            )
        years.add(token)
    return years


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables and .env."""

    APP_ENV: str = "dev"
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 8000
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    LLM_MODEL: str = "qwen3:8b"
    EMBEDDING_MODEL: str = "bge-m3:latest"
    CALC_TOOL_CALLING_ENABLED: bool = True
    CIT_CONVERSATION_MODE: Literal["off", "shadow", "active"] = "active"
    CALC_TOOL_CALLING_TIMEOUT_SECONDS: float = 20.0
    OLLAMA_TIMEOUT_SECONDS: int = 180
    OLLAMA_NUM_CTX: int = 6144
    OLLAMA_NUM_PREDICT: int = 768
    OLLAMA_DRAFT_NUM_PREDICT: int = 1536
    OLLAMA_KEEP_ALIVE: str = "30m"
    OLLAMA_MAX_CONCURRENCY: int = 2
    # Fixed sampling seed so the same request gives the same answer across runs (eval comparability).
    OLLAMA_SEED: int = 42
    WARMUP_ON_STARTUP: bool = True
    REQUEST_TIMEOUT_SECONDS: int = 75
    DRAFT_REQUEST_TIMEOUT_SECONDS: int = 230
    READYZ_PROBE_TIMEOUT_SECONDS: float = 8.0
    CV_EXTRACTION_TIMEOUT_SECONDS: int = 120
    CV_MAX_BYTES: int = 10 * 1024 * 1024
    CV_MIN_TEXT_CHARS: int = 40
    CV_MAX_PAGES: int = 10
    CV_OCR_MAX_PAGES: int = 5
    OCR_ENABLED: bool = True
    OCR_LANGUAGE: str = "vie+eng"
    OCR_DPI: int = 200
    OCR_TESSDATA_DIR: str = ""
    QDRANT_URL: str = "http://localhost:6333"
    QDRANT_TIMEOUT_SECONDS: int = 5
    CIT_RETRIEVAL_CANDIDATES: int = Field(28, ge=3, le=128)
    RAG_MAX_PROMPT_CHUNKS: int = Field(5, ge=3, le=30)
    RAG_MAX_PROMPT_CHARS: int = Field(9500, ge=1000, le=100000)
    RAG_QUOTE_MIN_SCORE: float = Field(0.6, ge=0, le=1)
    CV_MAX_TEXT_CHARS: int = Field(24000, ge=1000, le=100000)
    INGESTION_BATCH_SIZE: int = Field(128, ge=1, le=1024)
    RAG_RERANKER_ENABLED: bool = True
    RAG_RERANKER_MODEL: str = "AITeamVN/Vietnamese_Reranker"
    RAG_RERANKER_DEVICE: str = "auto"
    # 0 uses three-quarters of CPU cores (min 2) for reranker inference.
    RAG_RERANKER_CPU_THREADS: int = 0
    SCOPE_ROUTER_FAST_PATH_ENABLED: bool = True
    # Comma-separated tax years that have a drafting template; empty, '*', or 'auto' allows any valid year.
    DRAFT_SUPPORTED_TAX_YEARS: str = ""
    CHAT_MAX_QUESTION_CHARS: int = 6000
    CHAT_ATTACHMENT_MAX_FILES: int = 3
    CHAT_ATTACHMENT_MAX_BYTES: int = 5 * 1024 * 1024
    CHAT_ATTACHMENT_MAX_TOTAL_BYTES: int = 10 * 1024 * 1024
    CHAT_ATTACHMENT_MAX_PAGES: int = 10
    CHAT_ATTACHMENT_OCR_MAX_PAGES: int = 5
    CHAT_ATTACHMENT_MAX_CHARS: int = 6_000
    CHAT_ATTACHMENT_MIN_TEXT_CHARS: int = 20
    REQUIRE_INTERNAL_API_KEY: bool = False
    INTERNAL_API_KEY: str = ""

    QDRANT_COLLECTION: str = "tax_knowledge_base"

    @field_validator("DRAFT_SUPPORTED_TAX_YEARS")
    @classmethod
    def validate_supported_tax_years(cls, value: str) -> str:
        parse_supported_tax_years(value)
        return value

    # Load .env when present and ignore unrelated environment variables.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
