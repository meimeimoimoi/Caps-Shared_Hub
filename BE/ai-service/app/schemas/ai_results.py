from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field, RootModel, StrictBool, model_validator


IntentTask = Literal["definition", "eligibility", "deductibility", "lookup", "comparison", "calculation", "case"]


class QueryIntent(BaseModel):
    tasks: tuple[IntentTask, ...] = Field(default=(), max_length=6)
    subjects: tuple[str, ...] = Field(default=(), max_length=6)
    fragments: tuple[str, ...] = Field(default=(), max_length=6)
    sector: str = ""
    goal: Literal["rule", "payable", "complex", "deemed", "rate", "general_rate", "other"]
    missing: Literal["none", "base", "revenue", "sector", "expense", "loss", "incentive", "debt_goal"]
    tax_item: Literal["none", "TNCN", "GTGT"]
    treatment: Literal["none", "expense", "revenue", "both"]
    employee: StrictBool

    @property
    def multipart(self) -> bool:
        return len(self.tasks) > 1

    @property
    def requests_calculation(self) -> bool:
        if self.tasks:
            return "calculation" in self.tasks
        return self.goal in {"payable", "complex", "deemed"}


class ClassifiedIntent(QueryIntent):
    subjects: tuple[str, ...] = Field(max_length=6)
    fragments: tuple[str, ...] = Field(max_length=6)
    tasks: tuple[IntentTask, ...] = Field(min_length=1, max_length=6)


class TaxFacets(BaseModel):
    revenue: StrictBool
    expense: StrictBool
    payroll: StrictBool
    employee: StrictBool


class ScopeAnalysis(BaseModel):
    facets: TaxFacets | None = None
    domain: Literal["corporate_tax", "investment_incentive", "personal_tax", "other"] | None = None
    is_cit: StrictBool
    period_start: date | None
    period_end: date | None
    needs_clarification: StrictBool
    clarification_msg: str | None = None
    intent_question: str | None = None
    # Set by deterministic guardrails when a specific out-of-scope message applies.
    out_of_scope_msg: str | None = None
    canonical_query: str | None = None
    used_default_period: bool = False
    intent: QueryIntent | None = None

    @model_validator(mode="before")
    @classmethod
    def resolve_scope(cls, data):
        # The classifier emits a single domain. Internal callers can still construct a verified scope.
        if isinstance(data, dict) and data.get("domain") is not None:
            return {**data, "is_cit": data["domain"] == "corporate_tax"}
        return data

    @model_validator(mode="after")
    def validate_period(self):
        if (
            self.period_start
            and self.period_end
            and self.period_start > self.period_end
        ):
            raise ValueError("period_start must not exceed period_end")
        return self


class DraftContent(RootModel[dict[str, Any]]):
    pass
