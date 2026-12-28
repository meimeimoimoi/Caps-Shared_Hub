from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, RootModel, StrictBool, model_validator


class QueryIntent(BaseModel):
    goal: Literal["rule", "payable", "complex", "deemed", "rate", "other"]
    missing: Literal["none", "base", "revenue", "sector", "expense", "loss", "incentive"]
    tax_item: Literal["none", "TNCN", "GTGT"]
    treatment: Literal["none", "expense", "revenue", "both"]
    employee: StrictBool


class ScopeAnalysis(BaseModel):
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
