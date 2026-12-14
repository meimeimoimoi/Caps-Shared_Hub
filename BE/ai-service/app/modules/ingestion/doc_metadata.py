import re
from typing import Any

# Clause suffix patterns supporting amended numbering: 1, 15, 1a, 2b, 10đ...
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

_VALID_PART_RE = re.compile(
    r"^(?:phần\s+)?(?:thứ\s+\S+|[ivxlcdm]+|[a-zđ]|\d+)(?:\s*[:.\-–].*)?$",
    re.IGNORECASE,
)


def _infer_doc_type_and_rank(doc_number: str, doc_title: str = "") -> tuple[str, int]:
    """Infer Vietnamese legal document type and hierarchy rank (smaller rank = higher authority)."""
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


def _format_prefix(prefix: str, value: str | None) -> str | None:
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text if text.lower().startswith(prefix.lower()) else f"{prefix} {text}"


def _sanitize_part_header(raw_part: Any) -> str | None:
    """Only keep genuine legal Part headings (e.g. 'Phần thứ nhất', 'Phần I', 'Phần A'), rejecting misparsed body sentences."""
    if not raw_part:
        return None
    text = " ".join(str(raw_part).split()).strip()
    if not text or len(text) > 100 or not _VALID_PART_RE.match(text):
        return None
    return _format_prefix("Phần", text)


def _amended_target(article_title: str) -> str | None:
    """Extract amended or supplemented target clause/article from an Article heading."""
    m = _AMEND_TARGET_RE.match((article_title or "").strip())
    if not m:
        return None
    target = m.group(1).strip()
    return target[0].lower() + target[1:] if target else None


def _extract_unit_point(unit: dict[str, Any]) -> str | None:
    raw_sub = str(unit.get("subpoint") or "").strip()
    raw_pt = str(unit.get("point") or "").strip()
    if raw_sub:
        if raw_pt and not raw_sub.lower().startswith(raw_pt.lower()):
            return f"{raw_pt}{raw_sub}"
        return raw_sub
    return raw_pt or None


def infer_missing_clause_and_point(
    clause: str | None,
    point: str | None,
    text: str | None,
    path: str | None = None,
) -> tuple[str | None, str | None]:
    """Infer missing Clause/Point labels only from path, header before 'Nội dung:', or leading numbering."""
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
