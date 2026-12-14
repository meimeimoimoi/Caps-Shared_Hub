import re
from typing import Any

from app.modules.ingestion.doc_metadata import (
    _LEADING_CLAUSE_RE,
    _LEADING_POINT_RE,
    _LINE_CLAUSE_START_RE,
    _SUBPOINT_SPLIT_RE,
    _extract_unit_point,
)

# Chunk sizing thresholds tuned for Vietnamese legal texts
MAX_CLAUSE_CHARS = 1100  # keep entire Clause in one chunk when <= threshold
MAX_CHUNK_CHARS = 1500  # maximum characters per chunk including header
MIN_BODY_CHARS = 500
MAX_SHARED_LEAD_CHARS = 600  # threshold to keep full lead-in text when splitting by Point
MAX_SHARED_TAIL_CHARS = 400  # threshold to attach trailing exceptions after Points
CHUNK_OVERLAP_CHARS = 180  # overlap when splitting an oversized paragraph

# Markdown table separator line detection in Appendices
_MD_TABLE_SEP_RE = re.compile(r"^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$")


def _compact_lead_text(lead_text: str, max_chars: int = MAX_SHARED_LEAD_CHARS) -> str:
    """Shorten an oversized lead-in while preserving the opening subject and closing condition before ':'."""
    text = lead_text.strip()
    if len(text) <= max_chars:
        return text

    marker = " [...] "
    budget = max_chars - len(marker)
    head_budget = int(budget * 0.40)
    tail_budget = budget - head_budget

    head_cut = text.rfind(" ", 0, head_budget)
    head = text[: head_cut if head_cut > head_budget // 2 else head_budget].rstrip(
        " ,;:-"
    )

    tail_start = len(text) - tail_budget
    tail_cut = text.find(" ", tail_start)
    tail = text[
        tail_cut + 1 if 0 < tail_cut < len(text) - 20 else tail_start :
    ].lstrip()

    return f"{head}{marker}{tail}"


def _split_top_level_clauses(text: str) -> list[tuple[str, str]] | None:
    """Split top-level numbered clauses while skipping quoted lines inside amending documents."""
    lines = text.splitlines()
    if len(lines) < 2:
        return None

    in_straight_quote = False
    curly_depth = 0
    boundaries: list[
        tuple[int, str, str]
    ] = []  # (line_idx, clause_num, first_line_body)

    for idx, line in enumerate(lines):
        is_outside_quotes = (not in_straight_quote) and (curly_depth == 0)
        if is_outside_quotes:
            m = _LINE_CLAUSE_START_RE.match(line)
            if m:
                boundaries.append((idx, m.group(1), line[m.end() :].strip()))

        if line.count('"') % 2 == 1:
            in_straight_quote = not in_straight_quote
        curly_depth = max(0, curly_depth + line.count("“") - line.count("”"))

    if len(boundaries) < 2 or boundaries[0][0] != 0:
        return None

    result: list[tuple[str, str]] = []
    for b_idx, (line_idx, clause_num, first_body) in enumerate(boundaries):
        next_line_idx = (
            boundaries[b_idx + 1][0] if b_idx + 1 < len(boundaries) else len(lines)
        )
        rest_lines = lines[line_idx + 1 : next_line_idx]
        body_parts = [first_body] + [ln.rstrip() for ln in rest_lines if ln.strip()]
        body = "\n".join(p for p in body_parts if p).strip()
        if body:
            result.append((clause_num, body))
    return result if len(result) >= 2 else None


def _expand_inline_subpoints(unit: dict[str, Any]) -> list[dict[str, Any]]:
    """Split inline subpoints (e.g. đ1), đ2)) into separate units while retaining shared lead-in text."""
    text = str(unit.get("text") or "").strip()
    matches = list(_SUBPOINT_SPLIT_RE.finditer(text))
    if not matches:
        return [unit]

    lead_prefix = text[: matches[0].start()].strip(" :;-")
    expanded: list[dict[str, Any]] = []
    for idx, match in enumerate(matches):
        sub_label = match.group(1).strip()
        seg_start = match.end()
        seg_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        seg_body = text[seg_start:seg_end].strip()
        if not seg_body:
            continue
        combined_text = f"{lead_prefix}\n{seg_body}" if lead_prefix else seg_body
        child = dict(unit)
        child["point"] = sub_label
        child.pop("subpoint", None)
        child["text"] = combined_text
        expanded.append(child)
    return expanded or [unit]


def _normalize_article_units(units: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Normalize units within an Article, inheriting active_clause for points and trailing paragraphs."""
    normalized: list[dict[str, Any]] = []
    active_clause: str | None = None

    for raw_unit in units:
        unit = dict(raw_unit)
        raw_clause = (
            str(unit.get("clause") or unit.get("clause_number") or "").strip() or None
        )
        raw_point = _extract_unit_point(unit)
        text = str(unit.get("text") or "").strip()
        if not text:
            continue

        if not raw_clause and not raw_point:
            if split_clauses := _split_top_level_clauses(text):
                for c_num, c_body in split_clauses:
                    normalized.extend(
                        _expand_inline_subpoints(
                            {"clause": c_num, "point": None, "text": c_body}
                        )
                    )
                    active_clause = c_num
                continue

            if m_clause := _LEADING_CLAUSE_RE.match(text):
                raw_clause = m_clause.group(1)
                text = m_clause.group(2).strip()
            elif m_point := _LEADING_POINT_RE.match(text):
                raw_point = m_point.group(1)
                text = m_point.group(2).strip()

        if raw_clause:
            active_clause = raw_clause
        elif active_clause:
            raw_clause = active_clause

        unit["clause"] = raw_clause
        unit["point"] = raw_point
        unit["text"] = text
        normalized.extend(_expand_inline_subpoints(unit))

    return normalized


def _numbered_unit_text(unit: dict[str, Any]) -> str:
    text = str(unit.get("text") or "").strip()
    if not text:
        return ""
    if unit.get("point"):
        return f"{unit['point']}) {text}"
    if unit.get("clause") and not unit.get("_is_tail"):
        return f"{unit['clause']}. {text}"
    return text


def _build_clause_chunks(
    units: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Group units sequentially using a Clause-First strategy, preserving lead-in and trailing text."""
    normalized = _normalize_article_units(units)
    if not normalized:
        return []

    sequential_groups: list[tuple[str | None, list[dict[str, Any]]]] = []
    for u in normalized:
        c = u.get("clause")
        if sequential_groups and sequential_groups[-1][0] == c:
            sequential_groups[-1][1].append(u)
        else:
            sequential_groups.append((c, [u]))

    emitted: list[dict[str, Any]] = []

    for raw_clause, group in sequential_groups:
        pt_indices = [i for i, u in enumerate(group) if u.get("point")]

        if not pt_indices:
            body = "\n".join(filter(None, (_numbered_unit_text(u) for u in group)))
            emitted.append(
                {
                    "clause": raw_clause,
                    "point": None,
                    "contained_points": [],
                    "body": body,
                }
            )
            continue

        first_pt, last_pt = pt_indices[0], pt_indices[-1]
        pre_lead = group[:first_pt]
        post_tail = [dict(u, _is_tail=True) for u in group[last_pt + 1 :]]

        point_blocks: list[tuple[str, list[dict[str, Any]]]] = []
        for u in group[first_pt : last_pt + 1]:
            if u.get("point"):
                point_blocks.append((str(u["point"]), [u]))
            elif point_blocks:
                point_blocks[-1][1].append(dict(u, _is_tail=True))

        all_point_labels = [lbl for lbl, _ in point_blocks]

        ordered_units = (
            pre_lead + [u for _, blk in point_blocks for u in blk] + post_tail
        )
        full_clause_body = "\n".join(
            filter(None, (_numbered_unit_text(u) for u in ordered_units))
        )

        if len(full_clause_body) <= MAX_CLAUSE_CHARS:
            emitted.append(
                {
                    "clause": raw_clause,
                    "point": None,
                    "contained_points": all_point_labels,
                    "body": full_clause_body,
                }
            )
            continue

        lead_text = "\n".join(filter(None, (_numbered_unit_text(u) for u in pre_lead)))
        tail_text = "\n".join(filter(None, (_numbered_unit_text(u) for u in post_tail)))

        if lead_text and len(lead_text) > MAX_SHARED_LEAD_CHARS:
            emitted.append(
                {
                    "clause": raw_clause,
                    "point": None,
                    "contained_points": [],
                    "body": lead_text,
                }
            )
            shared_lead = _compact_lead_text(lead_text, MAX_SHARED_LEAD_CHARS)
        else:
            shared_lead = lead_text

        attach_tail_to_points = (
            bool(tail_text) and len(tail_text) <= MAX_SHARED_TAIL_CHARS
        )

        for pt_label, blk in point_blocks:
            pt_body = "\n".join(filter(None, (_numbered_unit_text(u) for u in blk)))
            parts = [p for p in (shared_lead, pt_body) if p]
            if attach_tail_to_points:
                parts.append(tail_text)
            emitted.append(
                {
                    "clause": raw_clause,
                    "point": pt_label,
                    "contained_points": [pt_label],
                    "body": "\n".join(parts),
                }
            )

        if tail_text and not attach_tail_to_points:
            tail_parts = [
                p
                for p in (
                    _compact_lead_text(lead_text, 250) if lead_text else "",
                    tail_text,
                )
                if p
            ]
            emitted.append(
                {
                    "clause": raw_clause,
                    "point": None,
                    "contained_points": [],
                    "body": "\n".join(tail_parts),
                }
            )

    return emitted


def _split_body(body: str, limit: int, overlap: int = CHUNK_OVERLAP_CHARS) -> list[str]:
    """Split oversized chunk body on paragraph/line/sentence boundaries while keeping overlap."""
    if len(body) <= limit:
        return [body]

    pieces: list[str] = []
    for line in body.split("\n"):
        if len(line) <= limit:
            pieces.append(line)
            continue
        sentences = re.split(r"(?<=\.)\s+", line)
        if len(sentences) == 1:
            sentences = re.split(r"(?<=;)\s+", line)
        for sentence in sentences:
            while len(sentence) > limit:
                cut = sentence.rfind(" ", 0, limit)
                cut = cut if cut > limit // 2 else limit
                pieces.append(sentence[:cut].rstrip())
                sentence = sentence[cut:].lstrip()
            if sentence:
                pieces.append(sentence)

    parts: list[str] = []
    current = ""
    for piece in pieces:
        candidate = f"{current}\n{piece}" if current else piece
        if len(candidate) <= limit:
            current = candidate
        else:
            if current:
                parts.append(current)
                if overlap > 0 and len(current) > overlap:
                    ov_start = current.rfind(
                        " ", max(0, len(current) - overlap), len(current)
                    )
                    ov_text = (
                        current[ov_start + 1 :] if ov_start > 0 else current[-overlap:]
                    )
                    candidate_ov = f"...{ov_text}\n{piece}"
                    current = candidate_ov if len(candidate_ov) <= limit else piece
                else:
                    current = piece
            else:
                current = piece
    if current:
        parts.append(current)
    return parts or [body]


def _split_appendix_body(body: str, limit: int) -> list[str]:
    """Split Appendix text with Markdown table awareness, repeating column headers per slice."""
    if len(body) <= limit:
        return [body]

    lines = body.split("\n")
    table_header_idx = next(
        (
            i - 1
            for i in range(1, len(lines))
            if _MD_TABLE_SEP_RE.match(lines[i]) and "|" in lines[i - 1]
        ),
        None,
    )
    if table_header_idx is None:
        return _split_body(body, limit)

    prefix_text = "\n".join(lines[:table_header_idx]).strip()
    table_header = f"{lines[table_header_idx]}\n{lines[table_header_idx + 1]}"
    data_rows = lines[table_header_idx + 2 :]

    parts: list[str] = []
    if prefix_text:
        parts.extend(_split_body(prefix_text, limit))

    current_rows: list[str] = []
    header_overhead = len(table_header) + 1
    for row in data_rows:
        candidate = "\n".join(current_rows + [row])
        if header_overhead + len(candidate) <= limit:
            current_rows.append(row)
        else:
            if current_rows:
                parts.append(f"{table_header}\n" + "\n".join(current_rows))
            if header_overhead + len(row) <= limit:
                current_rows = [row]
            else:
                for sub in _split_body(
                    row, max(limit - header_overhead, 200), overlap=0
                ):
                    parts.append(f"{table_header}\n{sub}")
                current_rows = []
    if current_rows:
        parts.append(f"{table_header}\n" + "\n".join(current_rows))
    return parts or [body]


def _legacy_clauses_to_units(clauses: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert legacy schema (clauses -> points) into unified units so lead-in text is kept."""
    units: list[dict[str, Any]] = []
    for cl in clauses:
        cl_num = str(cl.get("number") or cl.get("title") or "").strip()
        cl_num = re.sub(r"^khoản\s+", "", cl_num, flags=re.IGNORECASE).strip() or None
        cl_content = str(cl.get("content") or "").strip()
        if cl_content:
            units.append({"clause": cl_num, "point": None, "text": cl_content})
        for pt in cl.get("points") or []:
            pt_num = str(pt.get("number") or pt.get("title") or "").strip()
            pt_num = (
                re.sub(r"^điểm\s+", "", pt_num, flags=re.IGNORECASE).strip(" .)")
                or None
            )
            pt_content = str(pt.get("content") or "").strip()
            if pt_content:
                units.append({"clause": cl_num, "point": pt_num, "text": pt_content})
    return units
