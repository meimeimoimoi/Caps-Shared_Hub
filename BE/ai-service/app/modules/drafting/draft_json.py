"""Read the drafting model's JSON reply, recovering the object when the reply is cut off or wrapped."""

import json
import re
from dataclasses import dataclass
from typing import Any

from app.core.ai_response import strip_think_blocks

_OPEN_FENCE_RE = re.compile(r"^```(?:json)?\s*", re.IGNORECASE)


@dataclass
class DraftReply:
    content: dict[str, Any] | None
    # True when the reply stopped mid-object (token budget) and only its complete fields were kept.
    truncated: bool = False


def _scan_object(text: str, start: int) -> tuple[int | None, int | None]:
    """Return (end of the complete object, end of the last complete top-level member)."""
    depth = 0
    in_string = False
    escaped = False
    last_member_end: int | None = None
    for pos in range(start, len(text)):
        char = text[pos]
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char in "{[":
            depth += 1
        elif char in "}]":
            depth -= 1
            if depth == 0:
                return pos + 1, last_member_end
        elif char == "," and depth == 1:
            last_member_end = pos
    return None, last_member_end


def _load_object(candidate: str) -> dict[str, Any] | None:
    try:
        # strict=False accepts raw line breaks inside strings, which the model often writes.
        data = json.loads(candidate, strict=False)
    except ValueError:
        return None
    return data if isinstance(data, dict) and data else None


def parse_draft_reply(raw: object) -> DraftReply:
    """Parse the first JSON object of the reply.

    Text before or after the object and an unclosed code fence are ignored. When the object is cut
    off, the members that were written in full are kept and the reply is marked truncated.
    """
    if not isinstance(raw, str):
        return DraftReply(None)
    text = _OPEN_FENCE_RE.sub("", strip_think_blocks(raw))
    start = text.find("{")
    if start < 0:
        return DraftReply(None)
    end, last_member_end = _scan_object(text, start)
    if end is not None:
        return DraftReply(_load_object(text[start:end]))
    if last_member_end is None:
        return DraftReply(None)
    content = _load_object(text[start:last_member_end] + "}")
    return DraftReply(content, truncated=content is not None)
