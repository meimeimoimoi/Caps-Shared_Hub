from pathlib import Path
import sys

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.modules.drafting.drafter import _enrich_draft_content  # noqa: E402
from app.modules.drafting.prompts import NO_APPROVED_LEGAL_BASIS_NOTE, build_draft_prompt  # noqa: E402
from app.modules.drafting.tax_calculator import (  # noqa: E402
    TAXABLE_INCOME_KEYS,
    draft_involves_tax_rate,
    lookup_numeric_by_keys,
    with_role_keys,
)

SCHEMA = [
    {"id": "c1", "label": "Thu nhập chịu thuế", "type": "money", "fillMode": "user_input"},
    {"id": "c4", "label": "Thu nhập tính thuế", "type": "money", "fillMode": "computed",
     "semanticRole": "taxable_income", "formula": "c1"},
    {"id": "thu_nhap_tinh_thue", "label": "Ghi chú", "type": "text"},
    {"id": "can_cu", "label": "Căn cứ", "type": "textarea", "fillMode": "legal_basis"},
    {"id": "giai_trinh", "label": "Giải trình", "type": "textarea", "fillMode": "ai_narrative"},
]
CITATIONS = [{"document_number": "67/2025/QH15", "doc_title": "Luật Thuế TNDN", "article": "Điều 10", "clause": "Khoản 1"}]


def test_a_declared_role_beats_guessing_from_the_id():
    # "thu_nhap_tinh_thue" would be guessed as taxable income; the field tagged with the role wins
    figures = with_role_keys({"thu_nhap_tinh_thue": "1", "c4": "900"}, SCHEMA)
    assert lookup_numeric_by_keys(figures, TAXABLE_INCOME_KEYS) == 900


def test_a_role_marks_the_draft_as_needing_the_tax_rate():
    assert draft_involves_tax_rate({}, [{"id": "c9", "semanticRole": "tax_amount"}])
    assert not draft_involves_tax_rate({}, [{"id": "c9"}])


def test_fill_modes_keep_figures_from_the_snapshot_and_legal_basis_from_citations():
    draft = {"c1": "999", "c4": "123", "can_cu": "Thông tư bịa", "giai_trinh": "Lời giải trình"}
    enriched, _ = _enrich_draft_content(
        draft, {"c1": "1000"}, SCHEMA, has_legal_basis=True, citations=CITATIONS
    )
    assert enriched["c1"] == "1000"
    assert "c4" not in enriched, "a computed figure the snapshot lacks is not left to the model"
    assert enriched["can_cu"] == "Khoản 1, Điều 10, Luật Thuế TNDN 67/2025/QH15"
    assert enriched["giai_trinh"] == "Lời giải trình"


def test_legal_basis_field_says_so_when_nothing_is_approved():
    enriched, _ = _enrich_draft_content({"can_cu": "x"}, {}, SCHEMA, has_legal_basis=False, citations=CITATIONS)
    assert enriched["can_cu"] == NO_APPROVED_LEGAL_BASIS_NOTE


def test_prompt_names_only_the_narrative_fields_when_roles_are_declared():
    prompt = build_draft_prompt({"c1": "1"}, SCHEMA, "Điều 10 ...")
    assert "chỉ viết lời cho các trường giai_trinh, noi_dung_giai_trinh, can_cu_phap_ly" in prompt
    assert "PHÂN VAI TRƯỜNG" not in build_draft_prompt({"c1": "1"}, [{"id": "c1"}], "Điều 10 ...")


def _context(**kw):
    from app.schemas.drafting_dto import TemplateContext

    return TemplateContext(name="Tờ khai 03/TNDN", **kw)


def test_declared_topics_lead_the_retrieval_query():
    from app.modules.drafting.drafter import build_draft_retrieval_query

    query = build_draft_retrieval_query({"c1": "1000"}, SCHEMA, _context(topics=["chuyển lỗ"]))
    assert "chuyển lỗ" in query and "Tờ khai 03/TNDN" in query


def test_issuing_documents_come_first_among_retrieved_hits():
    from types import SimpleNamespace

    from app.modules.drafting.drafter import prioritize_draft_hits

    other = SimpleNamespace(payload={"document_number": "67/2025/QH15", "article": "Điều 9"})
    anchor = SimpleNamespace(payload={"document_number": "80/2021/TT-BTC ", "article": "Điều 18"})
    ordered = prioritize_draft_hits([other, anchor], {}, [{"id": "x"}], ["80/2021/tt-btc"])
    assert ordered == [anchor, other]
    assert prioritize_draft_hits([other, anchor], {}, [{"id": "x"}], None) == [other, anchor]


def test_prompt_carries_the_declared_purpose_as_context_only():
    prompt = build_draft_prompt({"c1": "1"}, SCHEMA, "Điều 10 ...", template_context=_context(purpose="Quyết toán năm"))
    assert "Mục đích, phạm vi áp dụng: Quyết toán năm" in prompt
    assert "KHÔNG phải dữ liệu doanh nghiệp" in prompt
    assert "Thông tin mẫu biểu" not in build_draft_prompt({"c1": "1"}, SCHEMA, "Điều 10 ...")


def test_a_request_without_template_context_is_still_accepted():
    from app.schemas.drafting_dto import GenerateDraftRequest

    base = {"document_id": "d", "snapshot_data": {}, "template_schema": [], "period_start": "2026-01-01", "period_end": "2026-12-31"}
    assert GenerateDraftRequest(**base).template_context is None
    req = GenerateDraftRequest(**base, template_context={"name": "x", "topics": ["a"], "anchor_documents": ["b"], "tax_year": 2026})
    assert req.template_context.anchor_documents == ["b"]


def test_retrieval_prefers_declared_revenue_over_similar_field_names():
    from app.modules.drafting.draft_query import draft_rate_revenue
    template = [{"id": "custom", "semanticRole": "revenue"}, {"id": "rate", "semanticRole": "tax_rate"}]
    assert draft_rate_revenue({"doanhthu": 100, "custom": 500}, template) == 500
