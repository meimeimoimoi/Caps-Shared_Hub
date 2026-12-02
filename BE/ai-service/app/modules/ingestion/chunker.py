import re
from typing import Any

from app.core.qdrant import to_rfc3339
from app.schemas.errors import ErrorChunkEmpty
from app.schemas.ingestion_dto import IngestDocRequest


class ChunkValidationError(ValueError):
    """Raised when an ingestion request has empty chunks or invalid effective dates."""


# Ngưỡng kích thước được tinh chỉnh cho văn bản pháp luật tiếng Việt
MAX_CLAUSE_CHARS = 1100  # <= ngưỡng này giữ nguyên cả Khoản trong 1 chunk
MAX_CHUNK_CHARS = 1500  # kích thước tối đa mỗi chunk (bao gồm header)
MIN_BODY_CHARS = 500
MAX_SHARED_LEAD_CHARS = 600  # ngưỡng giữ nguyên câu dẫn khi phải tách theo Điểm
MAX_SHARED_TAIL_CHARS = 400  # ngưỡng đính kèm đoạn kết/ngoại lệ sau các Điểm
CHUNK_OVERLAP_CHARS = 180  # overlap khi bắt buộc phải cắt một đoạn văn quá dài

# Hỗ trợ số khoản có hậu tố sửa đổi bổ sung: 1, 15, 1a, 2b, 10đ...
_CLAUSE_NUM_PATTERN = r"\d{1,3}[a-zđ]?"
_POINT_NUM_PATTERN = r"[a-zđ]\d*"

_LEADING_CLAUSE_RE = re.compile(
    rf"^\s*(?:khoản\s+)?({_CLAUSE_NUM_PATTERN})\.\s+(.+)$",
    re.IGNORECASE | re.DOTALL,
)
_LINE_CLAUSE_START_RE = re.compile(
    rf"^\s*({_CLAUSE_NUM_PATTERN})\.\s+",
    re.IGNORECASE,
)
_LEADING_POINT_RE = re.compile(
    rf"^\s*({_POINT_NUM_PATTERN})\)\s+(.+)$",
    re.IGNORECASE | re.DOTALL,
)
_SUBPOINT_SPLIT_RE = re.compile(
    r"(?:^|\n|;\s*)\s*([a-zđ]\d+)\)\s+",
    re.IGNORECASE,
)
_PATH_CLAUSE_RE = re.compile(rf"\bkhoản\s+({_CLAUSE_NUM_PATTERN})\b", re.IGNORECASE)
_PATH_POINT_RE = re.compile(rf"\bđiểm\s+({_POINT_NUM_PATTERN})\b", re.IGNORECASE)

_AMEND_TARGET_RE = re.compile(
    r"^((?:sửa đổi, bổ sung|sửa đổi|bổ sung|bãi bỏ|thay thế)\s+(?:điểm|khoản|điều|mục|chương)\s+\S.*?)"
    r"(?:\s+ngày\s+\d|\s+như sau|[:\n]|$)",
    re.IGNORECASE,
)

# Nhận diện dòng bảng Markdown trong Phụ lục
_MD_TABLE_SEP_RE = re.compile(r"^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$")


def _infer_doc_type_and_rank(doc_number: str, doc_title: str = "") -> tuple[str, int]:
    """Suy luận loại văn bản và thứ bậc hiệu lực pháp lý VN (số nhỏ = hiệu lực cao hơn)."""
    num_u = (doc_number or "").upper()
    title_l = (doc_title or "").lower()

    if "hiến pháp" in title_l:
        return ("Hiến pháp", 1)
    if "/QH" in num_u:
        if "nghị quyết" in title_l or "/NQ-" in num_u:
            return ("Nghị quyết Quốc hội", 2)
        if "bộ luật" in title_l:
            return ("Bộ luật", 2)
        return ("Luật", 2)
    if "/UBTVQH" in num_u:
        return ("Pháp lệnh / Nghị quyết UBTVQH", 3)
    if "/NĐ-CP" in num_u or "/ND-CP" in num_u:
        return ("Nghị định", 4)
    if "/NQ-CP" in num_u:
        return ("Nghị quyết Chính phủ", 4)
    if "/VBHN-" in num_u:
        return ("Văn bản hợp nhất", 4)
    if "/QĐ-TTG" in num_u or "/QD-TTG" in num_u:
        return ("Quyết định Thủ tướng", 5)
    if "/TTLT-" in num_u:
        return ("Thông tư liên tịch", 6)
    if "/TT-" in num_u:
        return ("Thông tư", 6)
    if "/QĐ-" in num_u or "/QD-" in num_u:
        return ("Quyết định", 7)
    if "/NQ-" in num_u:
        return ("Nghị quyết", 7)
    if "/CV-" in num_u or "công văn" in title_l:
        return ("Công văn", 8)
    # Fallback for older unnumbered documents ("Thông tư không số...", "Quyết định không số...")
    num_l = (doc_number or "").lower()
    if "luật" in num_l or title_l.startswith("luật "):
        return ("Luật", 2)
    if "nghị định" in num_l or title_l.startswith("nghị định "):
        return ("Nghị định", 4)
    if "thông tư" in num_l or title_l.startswith("thông tư "):
        return ("Thông tư", 6)
    if "quyết định" in num_l or title_l.startswith("quyết định "):
        return ("Quyết định", 7)
    return ("Văn bản khác", 9)


_VALID_PART_RE = re.compile(
    r"^(?:phần\s+)?(?:thứ\s+\S+|[ivxlcdm]+|[a-zđ]|\d+)(?:\s*[:.\-–].*)?$",
    re.IGNORECASE,
)


def _sanitize_part_header(raw_part: Any) -> str | None:
    """Only keep genuine legal Part headings (e.g. 'Phần thứ nhất', 'Phần I', 'Phần A'), rejecting misparsed body sentences."""
    if not raw_part:
        return None
    text = " ".join(str(raw_part).split()).strip()
    if not text or len(text) > 100 or not _VALID_PART_RE.match(text):
        return None
    return _format_prefix("Phần", text)


def _amended_target(article_title: str) -> str | None:
    """Trích xuất đối tượng bị sửa đổi/bổ sung từ tiêu đề Điều."""
    m = _AMEND_TARGET_RE.match((article_title or "").strip())
    if not m:
        return None
    target = m.group(1).strip()
    return target[0].lower() + target[1:] if target else None


def _format_prefix(prefix: str, value: str | None) -> str | None:
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text if text.lower().startswith(prefix.lower()) else f"{prefix} {text}"


def _extract_unit_point(unit: dict[str, Any]) -> str | None:
    raw_sub = str(unit.get("subpoint") or "").strip()
    raw_pt = str(unit.get("point") or "").strip()
    if raw_sub:
        if raw_pt and not raw_sub.lower().startswith(raw_pt.lower()):
            return f"{raw_pt}{raw_sub}"
        return raw_sub
    return raw_pt or None


def _compact_lead_text(lead_text: str, max_chars: int = MAX_SHARED_LEAD_CHARS) -> str:
    """
    Rút gọn câu dẫn quá dài nhưng LUÔN giữ phần mở đầu (chủ thể/phạm vi)
    và mệnh đề cuối trước dấu ':' (điều kiện/mức phạt/từ phủ định).
    """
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
    """
    Tách nhiều khoản trong 1 block text ("1. ...\n2. ...") nhưng BỎ QUA
    các dòng đánh số nằm bên trong dấu ngoặc kép trích dẫn ("...", “...”)
    của văn bản sửa đổi, bổ sung.
    """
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

        # Cập nhật trạng thái ngoặc kép sau khi kiểm tra đầu dòng
        if line.count('"') % 2 == 1:
            in_straight_quote = not in_straight_quote
        curly_depth = max(0, curly_depth + line.count("“") - line.count("”"))

    # Chỉ tách khi bắt đầu ngay từ dòng 0 và có ít nhất 2 khoản top-level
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
    """Tách tiểu điểm inline (đ1), đ2)...) thành các unit riêng nhưng giữ câu dẫn chung."""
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
    """
    Chuẩn hóa danh sách units trong 1 Điều:
    - Tách multi-clause ngoài ngoặc kép
    - Kế thừa active_clause cho cả Điểm lẫn đoạn kết/đoạn nối tiếp không đánh số
    - Không gán active_clause cho đoạn mở đầu Điều (trước khi Khoản 1 xuất hiện)
    """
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
            # Kế thừa active_clause cho cả điểm a,b,c lẫn đoạn kết/ngoại lệ sau các điểm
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
    """
    Nhóm units theo thứ tự tuần tự (tránh trộn nhầm Khoản trùng số trong luật sửa đổi),
    tách rõ pre_lead / points / post_tail và áp dụng chiến lược Clause-First:
    - Nếu cả Khoản <= MAX_CLAUSE_CHARS -> giữ nguyên 1 chunk (bảo toàn 100% ngữ cảnh).
    - Nếu dài hơn -> tách theo từng Điểm, LUÔN giữ câu dẫn (đầy đủ hoặc rút gọn) và đoạn kết.
    """
    normalized = _normalize_article_units(units)
    if not normalized:
        return []

    # 1. Nhóm tuần tự theo run của clause (không gộp bằng dict key toàn cục)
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

        # Khoản không có điểm con -> phát nguyên 1 chunk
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

        # Gom các đoạn không có nhãn nằm xen giữa 2 điểm vào điểm ngay trước nó
        point_blocks: list[tuple[str, list[dict[str, Any]]]] = []
        for u in group[first_pt : last_pt + 1]:
            if u.get("point"):
                point_blocks.append((str(u["point"]), [u]))
            elif point_blocks:
                point_blocks[-1][1].append(dict(u, _is_tail=True))

        all_point_labels = [lbl for lbl, _ in point_blocks]

        # Tính toàn văn của cả Khoản theo đúng trật tự: pre_lead -> points -> post_tail
        ordered_units = (
            pre_lead + [u for _, blk in point_blocks for u in blk] + post_tail
        )
        full_clause_body = "\n".join(
            filter(None, (_numbered_unit_text(u) for u in ordered_units))
        )

        # CHIẾN LƯỢC CLAUSE-FIRST: giữ nguyên cả Khoản nếu gọn -> giữ trọn ngữ cảnh & tham chiếu chéo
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

        # Khoản dài -> tách theo từng Điểm nhưng KHÔNG BAO GIỜ bỏ rơi câu dẫn & đoạn kết
        lead_text = "\n".join(filter(None, (_numbered_unit_text(u) for u in pre_lead)))
        tail_text = "\n".join(filter(None, (_numbered_unit_text(u) for u in post_tail)))

        if lead_text and len(lead_text) > MAX_SHARED_LEAD_CHARS:
            # Phát riêng 1 chunk chứa câu dẫn đầy đủ để không mất chi tiết nào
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

        # Nếu đoạn kết/ngoại lệ dài -> phát thành 1 chunk riêng kèm câu dẫn tóm tắt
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
    """
    Chia thân chunk quá dài theo ranh giới đoạn -> dòng -> câu (tránh cắt gãy sau dấu ':')
    và giữ overlap giữa các phần liền kề.
    """
    if len(body) <= limit:
        return [body]

    pieces: list[str] = []
    for line in body.split("\n"):
        if len(line) <= limit:
            pieces.append(line)
            continue
        # Chỉ ưu tiên cắt sau dấu chấm câu; tránh cắt ngay sau dấu ':' để không tách câu dẫn liệt kê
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
                # Lấy phần đuôi của chunk trước làm overlap cho chunk sau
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
    """Chia Phụ lục có nhận diện bảng Markdown: tự động lặp lại tiêu đề cột ở mọi mảnh."""
    if len(body) <= limit:
        return [body]

    lines = body.split("\n")
    # Kiểm tra xem có bảng Markdown (header + dòng |---|) hay không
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
                # Dòng bảng đơn lẻ quá dài -> cắt thường kèm header
                for sub in _split_body(
                    row, max(limit - header_overhead, 200), overlap=0
                ):
                    parts.append(f"{table_header}\n{sub}")
                current_rows = []
    if current_rows:
        parts.append(f"{table_header}\n" + "\n".join(current_rows))
    return parts or [body]


def infer_missing_clause_and_point(
    clause: str | None,
    point: str | None,
    text: str | None,
    path: str | None = None,
) -> tuple[str | None, str | None]:
    """
    Suy luận nhãn Khoản/Điểm còn thiếu CHỈ từ path, phần header trước 'Nội dung:',
    hoặc số thứ tự ở đầu thân văn bản — TUYỆT ĐỐI không search trong nội dung
    để tránh bắt nhầm tham chiếu chéo ("theo quy định tại khoản 3 Điều 10").
    """
    resolved_clause = str(clause).strip() if clause and str(clause).strip() else None
    resolved_point = str(point).strip() if point and str(point).strip() else None
    raw_path = str(path or "")
    raw_text = str(text or "").strip()

    if "Nội dung:" in raw_text:
        header_only, body_only = raw_text.split("Nội dung:", 1)
        header_only, body_only = header_only.strip(), body_only.strip()
    else:
        header_only, body_only = "", raw_text

    if not resolved_clause:
        if m := _PATH_CLAUSE_RE.search(raw_path) or _PATH_CLAUSE_RE.search(header_only):
            resolved_clause = f"Khoản {m.group(1)}"
        elif m := _LEADING_CLAUSE_RE.match(body_only):
            resolved_clause = f"Khoản {m.group(1)}"

    if not resolved_point:
        if m := _PATH_POINT_RE.search(raw_path) or _PATH_POINT_RE.search(header_only):
            resolved_point = f"Điểm {m.group(1)}"
        elif m := _LEADING_POINT_RE.match(body_only):
            resolved_point = f"Điểm {m.group(1)}"

    return (
        _format_prefix("Khoản", resolved_clause),
        _format_prefix("Điểm", resolved_point),
    )


def _legacy_clauses_to_units(clauses: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Chuyển đổi legacy schema (clauses -> points) sang units thống nhất để không mất câu dẫn."""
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


class LegalChunker:
    @staticmethod
    def prepare_ingest_chunks(req: IngestDocRequest) -> list[dict[str, Any]]:
        """Build normalized chunks from pre-split items or content_json and validate effective dates."""
        chunks_to_index: list[dict[str, Any]] = []
        doc_type, legal_rank = _infer_doc_type_and_rank(
            req.document_number, req.title or ""
        )

        if req.chunks and len(req.chunks) > 0:
            default_eff_from = req.effective_from or req.vbhn_effective_from
            for c in req.chunks:
                art_label = _format_prefix("Điều", c.article)
                clause_label, point_label = infer_missing_clause_and_point(
                    c.clause, c.point, c.text, c.path
                )
                clause_group_id = f"{req.knowledge_document_id}::{art_label or ''}::{clause_label or ''}"
                chunks_to_index.append(
                    {
                        "doc_id": req.knowledge_document_id,
                        "source_id": req.legal_source_id,
                        "doc_number": req.document_number,
                        "doc_title": req.title,
                        "document_type": doc_type,
                        "legal_rank": legal_rank,
                        "chapter": getattr(c, "chapter", None),
                        "section": getattr(c, "section", None),
                        "article": art_label,
                        "clause": clause_label,
                        "point": point_label,
                        "contained_points": [point_label] if point_label else [],
                        "clause_group_id": clause_group_id,
                        "amends": c.amends,
                        "part_index": 1,
                        "total_parts": 1,
                        "effective_from": c.effective_from or default_eff_from,
                        "effective_to": c.effective_to or req.effective_to,
                        "text": c.text,
                        "embed_text": c.text,
                    }
                )
        else:
            if not req.content_json:
                raise ChunkValidationError(ErrorChunkEmpty.EMPTY_CHUNK)
            chunks_to_index = LegalChunker.chunk_document(req.model_dump())

        if not chunks_to_index:
            raise ChunkValidationError(ErrorChunkEmpty.EMPTY_CHUNK)

        for chunk in chunks_to_index:
            eff_from = chunk.get("effective_from")
            if not eff_from or not str(eff_from).strip():
                raise ChunkValidationError(
                    "effective_from is required for indexing legal chunks."
                )
            try:
                to_rfc3339(str(eff_from), is_end=False)
                if chunk.get("effective_to"):
                    to_rfc3339(str(chunk["effective_to"]), is_end=True)
            except ValueError as e:
                raise ChunkValidationError(
                    "Invalid effective date format (expected YYYY-MM-DD)."
                ) from e

        return chunks_to_index

    @staticmethod
    def chunk_document(data: dict[str, Any]) -> list[dict[str, Any]]:
        chunks: list[dict[str, Any]] = []
        doc_num = data["document_number"]
        doc_title = (data.get("title") or "").strip()
        doc_id = data["knowledge_document_id"]
        source_id = data["legal_source_id"]
        eff_from = data.get("effective_from") or data.get("vbhn_effective_from")
        eff_to = data.get("effective_to")
        content_json = data.get("content_json") or {}

        doc_type, legal_rank = _infer_doc_type_and_rank(doc_num, doc_title)
        if data.get("document_type"):
            doc_type = str(data["document_type"])

        doc_header = (
            f"Văn bản: {doc_num} - {doc_title}" if doc_title else f"Văn bản: {doc_num}"
        )
        short_doc_title = (
            (doc_title[:100] + "...") if len(doc_title) > 100 else doc_title
        )
        compact_doc_prefix = (
            f"{doc_num} ({short_doc_title})" if short_doc_title else doc_num
        )

        def append_chunk_parts(
            header: str,
            compact_header: str,
            body: str,
            *,
            chapter_label: str | None,
            section_label: str | None,
            article_label: str | None,
            clause_label: str | None,
            point_label: str | None,
            contained_points: list[str] | None = None,
            amends: str | None = None,
            is_appendix: bool = False,
        ) -> None:
            clean_body = (body or "").strip()
            if not clean_body:
                return

            limit = max(MAX_CHUNK_CHARS - len(header) - 20, MIN_BODY_CHARS)
            parts = (
                _split_appendix_body(clean_body, limit)
                if is_appendix
                else _split_body(clean_body, limit)
            )
            total_parts = len(parts)
            clause_group_id = f"{doc_id}::{article_label or ''}::{clause_label or ''}"

            for idx, part in enumerate(parts, start=1):
                part_suffix = f" [Phần {idx}/{total_parts}]" if total_parts > 1 else ""
                full_text = f"{header}{part_suffix}\nNội dung: {part}".strip()
                # embed_text ngắn gọn phần header để tránh loãng vector trên các điểm/khoản ngắn
                embed_text = f"{compact_header}{part_suffix}\n{part}".strip()

                chunks.append(
                    {
                        "doc_id": doc_id,
                        "source_id": source_id,
                        "doc_number": doc_num,
                        "doc_title": doc_title,
                        "document_type": doc_type,
                        "legal_rank": legal_rank,
                        "chapter": chapter_label,
                        "section": section_label,
                        "article": article_label,
                        "clause": clause_label,
                        "point": point_label,
                        "contained_points": contained_points
                        or ([point_label] if point_label else []),
                        "clause_group_id": clause_group_id,
                        "amends": amends,
                        "part_index": idx,
                        "total_parts": total_parts,
                        "effective_from": eff_from,
                        "effective_to": eff_to,
                        "text": full_text,
                        "embed_text": embed_text,
                    }
                )

        def process_article(
            art: dict[str, Any],
            part_header: str | None = None,
            ch_header: str | None = None,
            sec_header: str | None = None,
        ) -> None:
            art_num = str(art.get("number") or "").strip()
            art_name = str(art.get("title") or "").strip()
            art_label = (
                _format_prefix("Điều", art_num)
                or _format_prefix("Điều", art_name)
                or None
            )
            art_heading = (
                f"{art_label}. {art_name}"
                if art_label
                and art_name
                and not art_label.lower().endswith(art_name.lower())
                else (art_label or art_name)
            )

            # Bắt chính xác mục tiêu sửa đổi/bổ sung để lưu vào metadata amends
            amends_target = art.get("amends") or _amended_target(art_name)
            display_art_label = (
                f"{art_label} ({amends_target})"
                if art_label and amends_target and f"({amends_target})" not in art_label
                else art_label
            )

            # Cho phép Mục / Tiểu mục gắn trực tiếp trên article nếu crawler để phẳng
            art_sec = sec_header or _format_prefix("Mục", art.get("section"))
            art_subsec = _format_prefix("Tiểu mục", art.get("subsection"))
            full_sec = " -> ".join(p for p in (art_sec, art_subsec) if p) or None

            # Thống nhất dữ liệu đầu vào từ cả Crawler schema (units) & Legacy schema (clauses)
            units = art.get("units")
            if units is None and art.get("clauses"):
                units = _legacy_clauses_to_units(art.get("clauses") or [])

            if units:
                clause_chunks = _build_clause_chunks(units)
            else:
                raw_content = str(art.get("content") or art_name or "").strip()
                clause_chunks = (
                    [
                        {
                            "clause": None,
                            "point": None,
                            "contained_points": [],
                            "body": raw_content,
                        }
                    ]
                    if raw_content
                    else []
                )

            for item in clause_chunks:
                clause_label = _format_prefix("Khoản", item["clause"])
                point_label = _format_prefix("Điểm", item["point"])
                contained_pts = [
                    p
                    for p in (
                        _format_prefix("Điểm", x) for x in item["contained_points"]
                    )
                    if p
                ]

                crumbs = [
                    p
                    for p in (
                        part_header,
                        ch_header,
                        full_sec,
                        art_heading,
                        clause_label,
                        point_label,
                    )
                    if p
                ]
                header = (
                    f"{doc_header}\n" + " -> ".join(crumbs) if crumbs else doc_header
                )

                compact_crumbs = [
                    p
                    for p in (
                        compact_doc_prefix,
                        full_sec,
                        art_heading,
                        clause_label,
                        point_label,
                    )
                    if p
                ]
                compact_header = " | ".join(compact_crumbs)

                append_chunk_parts(
                    header,
                    compact_header,
                    item["body"],
                    chapter_label=ch_header,
                    section_label=full_sec,
                    article_label=display_art_label,
                    clause_label=clause_label,
                    point_label=point_label,
                    contained_points=contained_pts,
                    amends=amends_target,
                )

        def append_appendices() -> None:
            for appendix in content_json.get("appendices") or []:
                title = str(appendix.get("title") or "").strip() or "Phụ lục"
                append_chunk_parts(
                    f"{doc_header}\n{title}",
                    f"{compact_doc_prefix} | {title}",
                    str(appendix.get("text") or ""),
                    chapter_label=None,
                    section_label=None,
                    article_label=title,
                    clause_label=None,
                    point_label=None,
                    is_appendix=True,
                )

        # 1. Crawler schema: chapters[] -> (optional sections[]) -> articles[]
        chapters = content_json.get("chapters") or []
        if chapters:
            for chapter in chapters:
                part_header = _sanitize_part_header(chapter.get("part"))

                ch_num = chapter.get("number")
                ch_title = (chapter.get("title") or "").strip()
                ch_header = (
                    f"{_format_prefix('Chương', str(ch_num))}. {ch_title}".strip(". ")
                    if ch_num
                    else (ch_title if ch_title and len(ch_title) <= 120 else None)
                )

                # Hỗ trợ cả trường hợp chapter chứa sections[] lồng nhau
                sections = chapter.get("sections") or []
                if sections:
                    for sec in sections:
                        sec_num = sec.get("number")
                        sec_title = (sec.get("title") or "").strip()
                        sec_header = (
                            f"{_format_prefix('Mục', str(sec_num))}. {sec_title}".strip(
                                ". "
                            )
                            if sec_num
                            else (sec_title or None)
                        )
                        for art in sec.get("articles") or []:
                            process_article(
                                art,
                                part_header=part_header,
                                ch_header=ch_header,
                                sec_header=sec_header,
                            )

                for art in chapter.get("articles") or []:
                    process_article(art, part_header=part_header, ch_header=ch_header)

            append_appendices()
            return chunks

        # 2. Legacy schema fallback: articles[] ở root
        for art in content_json.get("articles") or []:
            process_article(art)

        append_appendices()
        return chunks
