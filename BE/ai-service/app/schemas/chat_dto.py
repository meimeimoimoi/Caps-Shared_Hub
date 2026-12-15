from datetime import date
import re
from typing import Any, List, Literal, Optional  # noqa: UP035

from pydantic import BaseModel, Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.config import settings
from app.core.upload_limits import AttachmentBudgetError, check_attachment_budgets
from app.schemas.statuses import AnswerStatus, ScopeResult

RevenueTier = Literal["UNDER_3B", "FROM_3B_TO_50B", "OVER_50B"]

SuggestedActionType = Literal[
    "TRANSFER_TO_DRAFT",
    "PROVIDE_TAX_PERIOD",
    "CONTACT_EXPERT",
    "CONFIGURE_TAX_PROFILE",
]


class BusinessContext(BaseModel):
    default_period_start: Optional[str] = Field(default=None, max_length=32)
    default_period_end: Optional[str] = Field(default=None, max_length=32)
    revenue_tier: Optional[RevenueTier] = None
    business_sector: Optional[str] = Field(default=None, max_length=200)

    @field_validator(
        "default_period_start",
        "default_period_end",
        "business_sector",
        mode="before",
    )
    @classmethod
    def normalize_blank_strings(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("revenue_tier", mode="before")
    @classmethod
    def normalize_revenue_tier(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip().upper()
            return cleaned or None
        return value

    @model_validator(mode="after")
    def validate_period_range(self) -> "BusinessContext":
        if self.default_period_start is not None and self.default_period_end is not None:
            if not (
                re.fullmatch(r"\d{4}-\d{2}-\d{2}", self.default_period_start)
                and re.fullmatch(r"\d{4}-\d{2}-\d{2}", self.default_period_end)
            ):
                raise ValueError(
                    "default_period_start and default_period_end must be YYYY-MM-DD."
                )
            start = date.fromisoformat(self.default_period_start)
            end = date.fromisoformat(self.default_period_end)
            if start > end:
                raise ValueError(
                    "default_period_start must not exceed default_period_end."
                )
        return self


class ChatHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=6000)
    period_start: Optional[str] = Field(default=None, max_length=32)
    period_end: Optional[str] = Field(default=None, max_length=32)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("content must not be blank.")
        return cleaned


class ChatAttachmentInput(BaseModel):
    file_name: str = Field(..., min_length=1, max_length=255)
    content_type: Optional[str] = Field(default=None, max_length=128)
    content_base64: str = Field(..., min_length=1)


class ChatQueryRequest(BaseModel):
    # Aligned with .NET workflow SendChatMessageRequest (4000) + Clarification suffix (2000).
    question: str = Field(..., min_length=1, max_length=6000)
    user_tax_period: Optional[str] = Field(default=None, max_length=100)
    history: List[ChatHistoryTurn] = Field(default_factory=list, max_length=10)
    business_context: Optional[BusinessContext] = None
    attachments: List[ChatAttachmentInput] = Field(default_factory=list)

    @field_validator("history", "attachments", mode="before")
    @classmethod
    def coerce_null_lists(cls, value: object) -> object:
        return [] if value is None else value

    @field_validator("attachments", mode="before")
    @classmethod
    def check_attachment_inputs(cls, value: object) -> object:
        if value is None:
            return []
        if not isinstance(value, (list, tuple)):
            return value
        if len(value) > settings.CHAT_ATTACHMENT_MAX_FILES:
            raise PydanticCustomError("attachment_count", "TOO_MANY_ATTACHMENTS")
        payloads = []
        for item in value:
            content = item.get("content_base64") if isinstance(item, dict) else getattr(item, "content_base64", None)
            if content is not None and not isinstance(content, str):
                return value
            payloads.append(content)
        try:
            check_attachment_budgets(
                payloads,
                max_files=settings.CHAT_ATTACHMENT_MAX_FILES,
                max_file_bytes=settings.CHAT_ATTACHMENT_MAX_BYTES,
                max_total_bytes=settings.CHAT_ATTACHMENT_MAX_TOTAL_BYTES,
            )
        except AttachmentBudgetError as exc:
            raise PydanticCustomError("attachment_budget", str(exc)) from None
        return value

    @field_validator("question")
    @classmethod
    def validate_question(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("question must not be blank.")
        max_chars = settings.CHAT_MAX_QUESTION_CHARS
        if len(cleaned) > max_chars:
            raise ValueError(
                f"question exceeds maximum length of {max_chars} characters."
            )
        return cleaned


class CitationItem(BaseModel):
    legal_source_id: Optional[str] = None
    document_number: Optional[str] = None
    doc_title: Optional[str] = None
    article: Optional[str] = None
    clause: Optional[str] = None
    point: Optional[str] = None
    amends: Optional[str] = None
    text: Optional[str] = None
    effective_from: Optional[str] = None
    effective_to: Optional[str] = None


class SuggestedAction(BaseModel):
    type: SuggestedActionType
    label: str
    metadata: Optional[dict[str, Any]] = None


class ChatQueryResponse(BaseModel):
    scope_result: ScopeResult
    answer_status: AnswerStatus
    period_start: Optional[str]
    period_end: Optional[str]
    answer: str
    citations: List[CitationItem] = []
    suggested_actions: List[SuggestedAction] = Field(default_factory=list)
