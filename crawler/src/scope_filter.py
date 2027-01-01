"""
src/scope_filter.py
===================
Filter out-of-scope legal documents (keeping Corporate Income Tax / Thuế TNDN
and directly related tax administration, accounting, invoice, and investment docs).
"""

import re
from typing import Tuple

_BLACKLIST_TITLE_RE = re.compile(
    r"thi\s+hành\s+án|thi\s+đua,\s*khen\s+thưởng|điều\s+tra\s+thống\s+kê|"
    r"trên\s+địa\s+bàn\s+tỉnh|hình\s+sự|dân\s+sự|hôn\s+nhân|nợ\s+công|"
    r"công\s+nghệ\s+cao|kiểm\s+toán\s+(?:viên\s+)?năng\s+lượng|"
    r"công\s+chức,\s*viên\s+chức|tiếp\s+khách\s+nước\s+ngoài|hội\s+nghị,\s*hội\s+thảo|"
    r"đường\s+thủy\s+nội\s+địa|trò\s+chơi\s+điện\s+tử|văn\s+hóa,\s*thể\s+thao,\s*du\s+lịch|"
    r"(?:hoạt\s+động|nhiệm\s+vụ)\s+khoa\s+học,\s*công\s+nghệ|"
    r"đầu\s+tư\s+công|thanh\s+niên\s+xung\s+phong|tem\s+điện\s+tử|"
    r"hàng\s+miễn\s+thuế|mang\s+theo\s+khi\s+xuất\s+cảnh|"
    r"công\s+ty\s+đại\s+chúng|mục\s+lục\s+ngân\s+sách",
    re.IGNORECASE,
)

_BLACKLIST_DOC_NUM_RE = re.compile(r"(?:QĐ|NQ)-(?:UBND|HĐND)\b", re.IGNORECASE)

_WHITELIST_TITLE_RE = re.compile(
    r"thuế\s+thu\s+nhập\s+doanh\s+nghiệp|tndn|"
    r"quản\s+lý\s+thuế|đăng\s+ký\s+thuế|các\s+luật\s+về\s+thuế|"
    r"hóa\s+đơn|hoá\s+đơn|kế\s+toán|kiểm\s+toán\s+độc\s+lập|báo\s+cáo\s+tài\s+chính|"
    r"luật\s+doanh\s+nghiệp|doanh\s+nghiệp\s+siêu\s+nhỏ|"
    r"hộ\s+kinh\s+doanh|cá\s+nhân\s+kinh\s+doanh|"
    r"luật\s+đầu\s+tư|ưu\s+đãi\s+đầu\s+tư|hoạt\s+động\s+đầu\s+tư|"
    r"tài\s+sản\s+mã\s+hóa|kinh\s+tế\s+tư\s+nhân",
    re.IGNORECASE,
)

_CORE_TAX_RE = re.compile(r"thuế\s+thu\s+nhập\s+doanh\s+nghiệp|tndn|hóa\s+đơn|hoá\s+đơn", re.IGNORECASE)


def is_in_scope(
    title: str,
    doc_number: str = "",
    issuing_authority: str = "",
) -> Tuple[bool, str]:
    """
    Return (True, "") if the document belongs to the Corporate Income Tax (TNDN)
    scope or directly related domains, otherwise (False, reason).
    """
    t = (title or "").strip()
    num = (doc_number or "").strip()

    if _BLACKLIST_DOC_NUM_RE.search(num) or _BLACKLIST_DOC_NUM_RE.search(t):
        return False, "OUT_OF_SCOPE_LOCAL_GOV"

    if _BLACKLIST_TITLE_RE.search(t) and not _CORE_TAX_RE.search(t):
        return False, "OUT_OF_SCOPE_BLACKLIST"

    if _WHITELIST_TITLE_RE.search(t):
        return True, ""

    return False, "OUT_OF_SCOPE_NO_WHITELIST"


_TNDN_RE = re.compile(r"thuế\s+thu\s+nhập\s+doanh\s+nghiệp|\bTNDN\b", re.IGNORECASE)
_OTHER_TOPIC_RE = re.compile(r"\bgiao\s+thông\b|\btrật\s+tự\s+đường\s+bộ\b", re.IGNORECASE)
_FINANCE_RE = re.compile(r"\bBTC\b|Bộ\s+Tài\s+chính|(?:Tổng\s+)?Cục\s+Thuế", re.IGNORECASE)
_GUIDANCE_RE = re.compile(r"sửa\s+đổi|bổ\s+sung|hướng\s+dẫn|quy\s+định\s+chi\s+tiết", re.IGNORECASE)


def vbpl_scope(title: str, number: str = "", authority: str = "", text: str = None) -> str:
    """Classify a search hit provisionally, then require evidence in the retrieved text."""
    title = title or ""
    accepted, reason = is_in_scope(title, number, authority)
    direct = bool(_TNDN_RE.search(title))
    if reason in ("OUT_OF_SCOPE_LOCAL_GOV", "OUT_OF_SCOPE_BLACKLIST"):
        return "OUT_OF_SCOPE"
    if _OTHER_TOPIC_RE.search(title) and not direct:
        return "OUT_OF_SCOPE"

    if text is None:
        # A short title may only name an amended instrument or its issuing authority.
        finance = _FINANCE_RE.search(f"{number} {authority} {title}")
        if direct:
            return "DIRECT"
        if accepted or re.search(r"\bthuế\b", title, re.IGNORECASE) or (
            finance and (_GUIDANCE_RE.search(title) or re.fullmatch(r"[\w/-]+", title.strip()))
        ):
            return "RELATED"
        return "OUT_OF_SCOPE"

    if _TNDN_RE.search(text):
        return "DIRECT" if direct else "RELATED"
    if _WHITELIST_TITLE_RE.search(text) and (accepted or _GUIDANCE_RE.search(title)):
        return "RELATED"
    return "OUT_OF_SCOPE"
