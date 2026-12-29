"""Tool registry, context, and Pydantic argument validation for tax calculation tools."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Callable, get_args, get_origin

from pydantic import BaseModel, ValidationError

from app.core.ollama_tools import ToolCall, pydantic_to_ollama_tool
from app.modules.rag.calculation.cit_calculator import CitCalcHint
from app.modules.rag.calculation.formula_math import MissingFacts

logger = logging.getLogger(__name__)


@dataclass
class TaxToolContext:
    """Normalized question, retrieved law text, and request metadata for tool execution."""

    question: str
    retrieved_chunks: list
    law_text: str
    period_str: str = ""
    revenue_tier: str | None = None
    is_multi_year: bool = False
    independent_amounts: tuple[float, ...] = ()

    @classmethod
    def from_chunks(
        cls,
        question: str,
        retrieved_chunks: list,
        *,
        period_str: str = "",
        revenue_tier: str | None = None,
        is_multi_year: bool = False,
    ) -> "TaxToolContext":
        raw_texts = [
            str((getattr(hit, "payload", None) or {}).get("text_content") or "")
            for hit in (retrieved_chunks or [])
        ]
        normalized_law = "\n".join(" ".join(text.lower().split()) for text in raw_texts)
        return cls(
            question=question or "",
            retrieved_chunks=list(retrieved_chunks or []),
            law_text=normalized_law,
            period_str=period_str or "",
            revenue_tier=revenue_tier,
            is_multi_year=is_multi_year,
        )


@dataclass(frozen=True)
class TaxToolSpec:
    """Declarative specification for a single tax calculation tool."""

    name: str
    description: str
    args_model: type[BaseModel]
    is_available: Callable[[TaxToolContext], bool]
    execute: Callable[[BaseModel, TaxToolContext], CitCalcHint | MissingFacts | None]


def _extract_nested_models(annotation: Any) -> tuple[type[BaseModel] | None, type[BaseModel] | None]:
    """Return (direct_model, list_item_model) if annotation references a Pydantic BaseModel."""
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return annotation, None
    origin = get_origin(annotation)
    if origin in (list, tuple, set):
        for arg in get_args(annotation):
            if isinstance(arg, type) and issubclass(arg, BaseModel):
                return None, arg
        return None, None
    for arg in get_args(annotation):
        if arg is type(None):
            continue
        direct, item_model = _extract_nested_models(arg)
        if direct is not None or item_model is not None:
            return direct, item_model
    return None, None


def _strip_null_defaults(args: dict[str, Any], args_model: type[BaseModel]) -> dict[str, Any]:
    """Drop None-valued keys for fields with non-None defaults so qwen3 null outputs use defaults."""
    cleaned: dict[str, Any] = {}
    fields = args_model.model_fields
    for key, value in args.items():
        if value is None and key in fields:
            field_info = fields[key]
            has_non_none_default = not field_info.is_required() and (
                field_info.default_factory is not None or field_info.default is not None
            )
            if has_non_none_default:
                continue
        if key in fields:
            direct_model, item_model = _extract_nested_models(fields[key].annotation)
            if direct_model is not None and isinstance(value, dict):
                value = _strip_null_defaults(value, direct_model)
            elif item_model is not None and isinstance(value, list):
                value = [
                    _strip_null_defaults(item, item_model) if isinstance(item, dict) else item
                    for item in value
                ]
        cleaned[key] = value
    return cleaned


class ToolRegistry:
    """Registry managing dynamic law-gated tool filtering and safe execution."""

    def __init__(self) -> None:
        self._tools: dict[str, TaxToolSpec] = {}

    def register(self, spec: TaxToolSpec) -> None:
        """Register or replace a tax tool specification."""
        self._tools[spec.name] = spec

    def get(self, name: str) -> TaxToolSpec | None:
        """Return a registered tool specification by name."""
        return self._tools.get(name)

    def all_tools(self) -> list[TaxToolSpec]:
        """Return all registered tool specifications in registration order."""
        return list(self._tools.values())

    def filter_available(self, ctx: TaxToolContext) -> list[TaxToolSpec]:
        """Return tools whose statutory basis is present in the retrieved law text."""
        return [spec for spec in self._tools.values() if spec.is_available(ctx)]

    def to_ollama_tools(self, specs: list[TaxToolSpec]) -> list[dict[str, Any]]:
        """Convert tool specifications into Ollama function definitions."""
        return [
            pydantic_to_ollama_tool(spec.name, spec.description, spec.args_model)
            for spec in specs
        ]

    def execute_tool_call(
        self,
        call: ToolCall,
        ctx: TaxToolContext,
        *,
        allowed_names: set[str] | None = None,
    ) -> CitCalcHint | MissingFacts | None:
        """Validate arguments and run the matching tool, returning None on invalid inputs."""
        if allowed_names is not None and call.name not in allowed_names:
            logger.warning("Skipping disallowed tool call")
            return None
        spec = self.get(call.name)
        if spec is None:
            logger.warning("Skipping unknown tool call")
            return None

        raw_args = call.arguments if isinstance(call.arguments, dict) else {}
        sanitized_args = _strip_null_defaults(raw_args, spec.args_model)
        try:
            validated = spec.args_model.model_validate(sanitized_args)
        except ValidationError as exc:
            logger.warning("Tool argument validation failed (%d errors)", exc.error_count())
            return None

        return spec.execute(validated, ctx)
