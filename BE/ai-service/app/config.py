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
    RAG_BASE_SCORE_FLOOR: float = Field(0.30, ge=0, le=1)
    RAG_DENSE_KEEP_SCORE: float = Field(0.65, ge=0, le=1)
    RAG_SPLIT_PART_MIN_SCORE: float = Field(0.20, ge=0, le=1)
    RAG_REWRITE_MIN_SECONDS: float = Field(5.0, ge=0, le=300)
    CHAT_HISTORY_TURN_CHARS: int = Field(600, ge=1, le=32000)
    RAG_STRICT_MIN_HITS: int = Field(8, ge=1, le=100)
    RAG_STRICT_MIN_SCORE: float = Field(0.55, ge=0, le=1)
    RAG_RERANK_MIN_PROB: float = Field(0.05, ge=0, le=1)
    RAG_MAX_CHUNKS_PER_DOCUMENT: int = Field(4, ge=1, le=30)
    RAG_RERANK_SHORTLIST_SIZE: int = Field(8, ge=1, le=100)
    RAG_MID_PERIOD_EXPIRED_PENALTY: float = Field(0.65, ge=0, le=1)
    RAG_APPENDIX_NON_FORM_PENALTY: float = Field(0.25, ge=0, le=1)
    RAG_SECTOR_MISMATCH_PENALTY: float = Field(0.5, ge=0, le=1)
    RAG_GENERATION_ATTEMPTS: int = Field(2, ge=1, le=4)
    RAG_REPAIR_TIMEOUT_SHARE: float = Field(0.9, ge=0.1, le=1)
    RAG_PART_MAX_CHARS: int = Field(240, ge=16, le=2000)
    CIT_HISTORY_MAX_CHARS: int = Field(4200, ge=256, le=32000)
    CIT_HISTORY_MAX_TURNS: int = Field(12, ge=1, le=32)
    RAG_MAX_PROMPT_CHUNKS: int = Field(5, ge=3, le=30)
    RAG_MAX_PROMPT_CHARS: int = Field(9500, ge=1000, le=100000)
    RAG_RETRY_MIN_SCORE: float = Field(0.6, ge=0, le=1)
    RAG_RERANK_WEIGHT: float = Field(0.8, ge=0, le=1)
    RAG_FALLBACK_RRF_WEIGHT: float = Field(0.7, ge=0, le=1)
    RAG_RRF_WEIGHT: float = Field(0.5, ge=0, le=1)
    RAG_RRF_K: int = Field(60, ge=1, le=256)
    RAG_EXPLICIT_DOC_BOOST: float = Field(1.25, ge=1, le=10)
    RAG_FORM_MATCH_BOOST: float = Field(2.0, ge=1, le=10)
    RAG_FORM_START_BOOST: float = Field(1.25, ge=1, le=10)
    RAG_PRIMARY_FORM_BOOST: float = Field(1.35, ge=1, le=10)
    RAG_PRIMARY_START_BOOST: float = Field(1.15, ge=1, le=10)
    RAG_SUB_SCHEDULE_PENALTY: float = Field(0.75, ge=0, le=1)
    RAG_LINE_ITEM_BOOST: float = Field(1.8, ge=1, le=10)
    RAG_PRIMARY_LINE_BOOST: float = Field(1.2, ge=1, le=10)
    RAG_EXPLICIT_HIT_LIMIT: int = Field(6, ge=1, le=256)
    RAG_TRANSITION_CANDIDATES: int = Field(15, ge=1, le=256)
    RAG_PROMPT_MIN_CHUNKS: int = Field(3, ge=1, le=256)
    RAG_SCOPE_TOKENS: int = Field(384, ge=64, le=8192)
    RAG_INTENT_TOKENS: int = Field(256, ge=64, le=8192)
    OLLAMA_STRUCTURED_TOKENS: int = Field(512, ge=64, le=8192)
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
