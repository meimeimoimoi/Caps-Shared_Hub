"""Native Ollama tool-calling and structured JSON output client."""

from __future__ import annotations

import copy
import json
import logging
import re
import time
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, Field

from app.config import settings
from app.core.ai_response import strip_think_blocks
from app.core.concurrency import get_request_deadline, remaining_timeout
from app.core.models import is_qwen3_model

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

_TOOL_CALL_TAG_RE = re.compile(r"<tool_call>\s*([\s\S]*?)\s*</tool_call>", re.IGNORECASE)
_CODE_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)
_FULL_CODE_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$", re.IGNORECASE)


class ToolCall(BaseModel):
    """Single parsed tool invocation returned by the model."""

    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class ToolCallResponse(BaseModel):
    """Result of a single Ollama tool-calling chat completion."""

    tool_calls: list[ToolCall] = Field(default_factory=list)
    raw_content: str = ""
    latency_ms: float = 0.0


def _resolve_ref_target(
    ref: str,
    defs_map: dict[str, Any],
    definitions_map: dict[str, Any],
) -> dict[str, Any] | None:
    if ref.startswith("#/$defs/"):
        key = ref[len("#/$defs/") :]
        target = defs_map.get(key)
        return target if isinstance(target, dict) else None
    if ref.startswith("#/definitions/"):
        key = ref[len("#/definitions/") :]
        target = definitions_map.get(key)
        return target if isinstance(target, dict) else None
    return None


def _inline_schema_node(
    node: Any,
    defs_map: dict[str, Any],
    definitions_map: dict[str, Any],
    visited: frozenset[str],
) -> Any:
    if isinstance(node, list):
        return [_inline_schema_node(item, defs_map, definitions_map, visited) for item in node]
    if not isinstance(node, dict):
        return node

    ref = node.get("$ref")
    if isinstance(ref, str):
        siblings = {
            k: _inline_schema_node(v, defs_map, definitions_map, visited)
            for k, v in node.items()
            if k != "$ref"
        }
        if ref not in visited:
            target = _resolve_ref_target(ref, defs_map, definitions_map)
            if target is not None:
                resolved = _inline_schema_node(
                    copy.deepcopy(target),
                    defs_map,
                    definitions_map,
                    visited | {ref},
                )
                if isinstance(resolved, dict):
                    merged = dict(resolved)
                    merged.update(siblings)
                    return merged
        return siblings or {"type": "object"}

    return {
        k: _inline_schema_node(v, defs_map, definitions_map, visited)
        for k, v in node.items()
    }


def pydantic_to_ollama_tool(
    name: str,
    description: str,
    args_model: type[BaseModel],
) -> dict[str, Any]:
    """Convert a Pydantic v2 model into an Ollama function tool definition with inlined $defs."""
    raw_schema = args_model.model_json_schema()
    defs_map = raw_schema.get("$defs") if isinstance(raw_schema.get("$defs"), dict) else {}
    definitions_map = (
        raw_schema.get("definitions") if isinstance(raw_schema.get("definitions"), dict) else {}
    )
    inlined = _inline_schema_node(raw_schema, defs_map, definitions_map, frozenset())
    if isinstance(inlined, dict):
        inlined.pop("$defs", None)
        inlined.pop("definitions", None)
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": inlined,
        },
    }


def _coerce_arguments(raw_args: Any) -> dict[str, Any] | None:
    if raw_args is None:
        return {}
    if isinstance(raw_args, dict):
        return raw_args
    if isinstance(raw_args, str):
        stripped = raw_args.strip()
        if not stripped:
            return {}
        try:
            decoded = json.loads(stripped)
        except json.JSONDecodeError:
            return None
        return decoded if isinstance(decoded, dict) else None
    return None


def _parse_single_tool_dict(item: Any) -> ToolCall | None:
    if not isinstance(item, dict):
        return None
    fn = item.get("function") if isinstance(item.get("function"), dict) else item
    if not isinstance(fn, dict):
        return None
    fn_name = str(fn.get("name") or "").strip()
    if not fn_name:
        return None
    parsed_args = _coerce_arguments(fn.get("arguments"))
    if parsed_args is None:
        return None
    return ToolCall(name=fn_name, arguments=parsed_args)


def _extract_tool_calls_from_obj(obj: Any) -> list[ToolCall]:
    calls: list[ToolCall] = []
    if isinstance(obj, list):
        for item in obj:
            calls.extend(_extract_tool_calls_from_obj(item))
        return calls
    if isinstance(obj, dict):
        nested = obj.get("tool_calls")
        if isinstance(nested, list):
            for item in nested:
                calls.extend(_extract_tool_calls_from_obj(item))
            return calls
        single = _parse_single_tool_dict(obj)
        if single is not None:
            calls.append(single)
    return calls


def _try_parse_json_candidates(text: str) -> list[ToolCall]:
    stripped = text.strip()
    if not stripped:
        return []
    try:
        decoded = json.loads(stripped)
    except json.JSONDecodeError:
        decoded = None
    if decoded is not None:
        calls = _extract_tool_calls_from_obj(decoded)
        if calls:
            return calls

    decoder = json.JSONDecoder()
    calls: list[ToolCall] = []
    idx = 0
    length = len(stripped)
    while idx < length:
        ch = stripped[idx]
        if ch in "{[":
            try:
                obj, end_idx = decoder.raw_decode(stripped, idx)
            except json.JSONDecodeError:
                idx += 1
                continue
            calls.extend(_extract_tool_calls_from_obj(obj))
            idx = end_idx
        else:
            idx += 1
    return calls


def _parse_fallback_tool_calls(raw_content: str) -> list[ToolCall]:
    cleaned = strip_think_blocks(raw_content)
    if not cleaned:
        return []

    tag_blocks = _TOOL_CALL_TAG_RE.findall(cleaned)
    if tag_blocks:
        tag_calls: list[ToolCall] = []
        for block in tag_blocks:
            fenced = _FULL_CODE_FENCE_RE.fullmatch(block)
            inner = fenced.group(1) if fenced else block
            tag_calls.extend(_try_parse_json_candidates(inner))
        if tag_calls:
            return tag_calls

    fence_blocks = _CODE_FENCE_RE.findall(cleaned)
    if fence_blocks:
        fence_calls: list[ToolCall] = []
        for block in fence_blocks:
            fence_calls.extend(_try_parse_json_candidates(block))
        if fence_calls:
            return fence_calls

    return _try_parse_json_candidates(cleaned)


def invoke_ollama_tools(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    *,
    timeout_seconds: float | None = None,
    num_ctx: int | None = None,
    num_predict: int = 512,
    deadline: float | None = None,
) -> ToolCallResponse:
    """Invoke Ollama /api/chat with native tool definitions and fallback content parsing."""
    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Ollama tool call deadline exceeded.")

    base_timeout = (
        settings.CALC_TOOL_CALLING_TIMEOUT_SECONDS
        if timeout_seconds is None
        else timeout_seconds
    )
    timeout = remaining_timeout(float(base_timeout), effective_deadline)
    effective_num_ctx = settings.OLLAMA_NUM_CTX if num_ctx is None else num_ctx
    payload: dict[str, Any] = {
        "model": settings.LLM_MODEL,
        "messages": messages,
        "tools": tools,
        "stream": False,
        "keep_alive": settings.OLLAMA_KEEP_ALIVE,
        "options": {
            "temperature": 0.0,
            "seed": settings.OLLAMA_SEED,
            "num_ctx": effective_num_ctx,
            "num_predict": num_predict,
        },
    }
    if is_qwen3_model():
        payload["think"] = False

    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat"
    started = time.perf_counter()
    response = httpx.post(url, json=payload, timeout=timeout)
    response.raise_for_status()
    data = response.json()
    latency_ms = round((time.perf_counter() - started) * 1000, 1)

    message = data.get("message") if isinstance(data, dict) else {}
    if not isinstance(message, dict):
        message = {}
    raw_content = str(message.get("content") or "")

    parsed_calls: list[ToolCall] = []
    for raw_tc in message.get("tool_calls") or []:
        parsed = _parse_single_tool_dict(raw_tc)
        if parsed is not None:
            parsed_calls.append(parsed)

    if not parsed_calls and raw_content.strip():
        parsed_calls = _parse_fallback_tool_calls(raw_content)

    return ToolCallResponse(
        tool_calls=parsed_calls,
        raw_content=raw_content,
        latency_ms=latency_ms,
    )


def invoke_ollama_structured(
    messages: list[dict[str, Any]],
    schema_model: type[T],
    *,
    timeout_seconds: float | None = None,
    num_ctx: int | None = None,
    num_predict: int | None = None,
    deadline: float | None = None,
) -> T:
    """Invoke Ollama /api/chat with native JSON-schema structured output validation."""
    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Ollama structured call deadline exceeded.")

    base_timeout = (
        settings.CALC_TOOL_CALLING_TIMEOUT_SECONDS
        if timeout_seconds is None
        else timeout_seconds
    )
    timeout = remaining_timeout(float(base_timeout), effective_deadline)
    effective_num_ctx = settings.OLLAMA_NUM_CTX if num_ctx is None else num_ctx
    payload: dict[str, Any] = {
        "model": settings.LLM_MODEL,
        "messages": messages,
        "format": schema_model.model_json_schema(),
        "stream": False,
        "keep_alive": settings.OLLAMA_KEEP_ALIVE,
        "options": {
            "temperature": 0.0,
            "seed": settings.OLLAMA_SEED,
            "num_ctx": effective_num_ctx,
            "num_predict": settings.OLLAMA_STRUCTURED_TOKENS if num_predict is None else num_predict,
        },
    }
    if is_qwen3_model():
        payload["think"] = False

    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat"
    response = httpx.post(url, json=payload, timeout=timeout)
    response.raise_for_status()
    data = response.json()

    message = data.get("message") if isinstance(data, dict) else {}
    if not isinstance(message, dict):
        message = {}
    raw_content = str(message.get("content") or "")
    cleaned = strip_think_blocks(raw_content)
    fenced = _FULL_CODE_FENCE_RE.fullmatch(cleaned)
    if fenced:
        cleaned = fenced.group(1).strip()

    return schema_model.model_validate_json(cleaned)
