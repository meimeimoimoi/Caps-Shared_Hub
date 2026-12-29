"""Shared tax terms and the distinction between a tax and its treatment for CIT."""

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
import re

from app.core.business_metadata import metadata
from app.core.text_utils import strip_vietnamese_accents
from app.schemas.ai_results import QueryIntent

_TERMS = metadata.query_terms
_TERM = re.compile(r"\b(?:" + "|".join(map(re.escape, _TERMS)) + r")\b", re.I)
_CIT = re.compile(r"\b(?:tndn|thu nhap doanh nghiep|corporate income tax)\b")
_PIT = re.compile(r"\b(?:tncn|thue thu nhap ca nhan|personal income tax)\b")
_VAT = re.compile(r"\b(?:gtgt|thue gia tri gia tang)\b")
_REVENUE = re.compile(r"\bdoanh thu\b")
_EXCEPTION_BOUNDARY = re.compile(r"\b(?:ngoại\s+trừ\s+(?:trường\s+hợp\s+)?|trừ\s+trường\s+hợp\s+)", re.I)
_QUESTION = re.compile(
    r"\b(?:bao nhieu|the nao|lam sao|la gi|khi nao|nao|vi sao|giai thich|"
    r"co phai|is|are|does|can|what|how)\b|\bkhong(?:\s+nam\s+\d{4})?\s*(?:[?!]|$)"
)


def normalize_terms(text: str) -> str:
    return _TERM.sub(lambda m: _TERMS[m[0].lower()], text)


def folded(text: str) -> str:
    return " ".join(strip_vietnamese_accents(normalize_terms(text)).lower().split())


_intent: ContextVar[tuple[str, QueryIntent] | None] = ContextVar("cit_query_intent", default=None)


@contextmanager
def query_intent(question: str, intent: QueryIntent | None):
    """Share scope output only for the current question, including nested retrieval."""
    token = _intent.set((folded(question), intent) if intent else None)
    try:
        yield
    finally:
        _intent.reset(token)


def intent_for(question: str) -> QueryIntent | None:
    current = _intent.get()
    return current[1] if current and current[0] == folded(question) else None


def resolved_intent(scope: QueryIntent | None, specialist: QueryIntent | None) -> QueryIntent | None:
    """Preserve the specialist route and any additional questions identified in scope."""
    if not specialist:
        return scope
    tasks = scope.tasks if scope else ()
    if "calculation" not in tasks:
        tasks = (*tasks, "calculation")
    return (scope or specialist).model_copy(update={
        "goal": specialist.goal, "tasks": tasks,
        "sector": specialist.sector or (scope.sector if scope else ""),
    })


def stated_sector(question: str) -> str:
    """Use an extracted business sector only when grounded in the current message."""
    intent = intent_for(question)
    value = intent.sector.strip() if intent else ""
    if not value:
        return ""
    # Ignore punctuation at the boundaries without matching substrings inside words.
    words = " ".join(token.strip(".,;:!?()") for token in folded(question).split())
    return value if f" {folded(value)} " in f" {words} " else ""


def asks_payable(question: str) -> bool:
    intent = intent_for(question)
    if intent:
        return intent.requests_calculation and intent.goal in {"payable", "complex", "deemed"}
    # Offline callers and the scope fast path have no model output.
    text = normalize_terms(question).lower().strip(" .?!")
    words = set(text.split())
    if "nộp" in words and words & {"phải", "bao"}:
        return True
    if "thuế" not in words:
        return False
    if "số thuế" in text:
        return True
    return "tính thuế" in text and not text.endswith(" không")


def costs_unavailable(question: str) -> bool:
    intent = intent_for(question)
    if intent:
        return intent.goal == "deemed"
    # Offline only. Require a negated ability to determine costs, not an absent expense.
    before, subject, _ = folded(question).partition("chi phi")
    if not subject:
        return False
    _, negative, predicate = before.rsplit(",", 1)[-1].rpartition("khong ")
    return bool(negative and ("xac dinh" in predicate or "tach" in predicate.split()))


def directly_negated(text: str, subject: str) -> bool:
    """Check adjacency so the negation of a different fact cannot zero this subject."""
    return any(f" {marker} {subject}" in f" {text}" for marker in (
        "không", "không có", "không phát sinh", "chưa từng phát sinh",
        "chưa từng ghi nhận", "no", "zero",
    ))


def has_clear_request(question: str) -> bool:
    original = folded(question.split("\nClarification:")[0])
    # The rewriter may append a resolved subject after the user's closing question.
    original = re.sub(r"\s+\(thue (?:tncn|gtgt)\)$", "", original)
    return bool(_QUESTION.search(original) or (
        "?" in original and re.search(r"\b(?:duoc tru|tinh vao|bao gom|anh huong)\b", original)
    ))


def taxes_in(text: str) -> set[str]:
    value = folded(text)
    return {name for name, pattern in (("TNDN", _CIT), ("TNCN", _PIT), ("GTGT", _VAT)) if pattern.search(value)}


@dataclass(frozen=True)
class TaxTreatment:
    tax: str
    expense: bool
    revenue: bool
    employee: bool

    @property
    def full_name(self) -> str:
        return "thuế thu nhập cá nhân" if self.tax == "TNCN" else "thuế giá trị gia tăng"

    @property
    def topics(self) -> list[str]:
        topics = []
        if self.expense:
            topics.append("chi phí được trừ")
        if self.revenue:
            topics.append("doanh thu")
        return topics

    def search_terms(self) -> str:
        terms = f"{self.full_name} {' và '.join(self.topics)} khi tính thuế thu nhập doanh nghiệp"
        if self.expense and self.employee:
            terms += " khoản chi không được trừ hợp đồng lao động tiền lương tiền công"
        return terms

    def payroll_exception(self, text: str) -> str | None:
        if not (self.expense and self.employee and self.tax == "TNCN"):
            return None
        for clause in re.split(r"[;.\n]", text):
            head, *alternatives = _EXCEPTION_BOUNDARY.split(" ".join(clause.split()))
            if not _PIT.search(folded(head)):
                continue
            for quote in alternatives:
                words = folded(quote)
                if ("hop dong lao dong" in words and "luong" in words
                        and "khong bao gom" in words and _PIT.search(words)):
                    return quote.strip()
        return None

    def supported_topics(self, text: str) -> set[str]:
        """Require the tax and the treatment in the same provision, not just a document title."""
        value = folded(text)
        if re.search(r"\b(?:ho kinh doanh|ca nhan kinh doanh)\b", value) and not _CIT.search(value):
            return set()
        tax = _PIT if self.tax == "TNCN" else _VAT
        header, _, content = value.rpartition("noi dung:")
        if not tax.search(content):
            return set()
        if self.employee and not re.search(
            r"\b(?:tien luong|tien cong|hop dong lao dong|nhan vien|nguoi lao dong)\b", content
        ) and re.search(r"\b(?:thue tai san|ho kinh doanh|ca nhan kinh doanh|nha thau)\b", content):
            return set()
        topics = set()
        if self.expense and re.search(r"\b(?:duoc tru|chi phi|khoan chi)\b", value):
            topics.add("chi phí được trừ")
        # Revenue may occur in a different item of an expense list.
        if self.revenue and (_REVENUE.search(header) or any(
            tax.search(item) and _REVENUE.search(item) for item in content.split(";")
        )):
            topics.add("doanh thu")
        return topics


def tax_treatment(question: str) -> TaxTreatment | None:
    """Identify a tax as an item of CIT revenue or expense, never a payroll withholding request."""
    intent = intent_for(question)
    if intent and intent.tax_item in taxes_in(question) and intent.treatment != "none":
        return TaxTreatment(intent.tax_item, intent.treatment in {"expense", "both"},
                            intent.treatment in {"revenue", "both"}, intent.employee)
    return None
