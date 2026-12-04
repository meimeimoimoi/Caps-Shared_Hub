"""A draft with a blocking flag is not reported as SUCCESS, and flagged figures are not shown.

Examples here are written for these rules and are not taken from the evaluation set.
"""

from pathlib import Path
import sys
from unittest.mock import patch
import unittest

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from app.api.dependencies import verify_internal_key  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.drafting.drafter import remove_sentences_with_numbers  # noqa: E402

SNAPSHOT = {"companyName": "Công ty TNHH Kho Vận Gió", "taxCode": "0401234567", "amount": 45000000}
TEMPLATE = [{"id": "noi_dung_giai_trinh", "label": "Nội dung", "required": True}]
LAW = "Nghị định 80/2025/NĐ-CP, Điều 6: chi thuê kho bãi phục vụ sản xuất được trừ khi có hợp đồng thuê."
CITATIONS = [{"document_number": "80/2025/NĐ-CP", "article": "Điều 6"}]


class DraftInventedFigureTests(unittest.TestCase):
    def test_invented_figures_are_cleared_from_numbers_lists_and_nested_text(self):
        draft = {
            "noi_dung_giai_trinh": "Chi thuê kho được trừ. Thuế phải nộp là 91.000.000 đồng.",
            "so_thue": 91000000,
            "can_cu_phap_ly": [{"noi_dung": "Thuế suất 13% theo Điều 6."}, {"noi_dung": "Chi thuê kho được trừ."}],
            "amount": 45000000,
        }
        cleaned, changed = remove_sentences_with_numbers(draft, SNAPSHOT, ["91.000.000", "91000000", "13%"])
        self.assertTrue(changed)
        self.assertEqual(cleaned["noi_dung_giai_trinh"], "Chi thuê kho được trừ.")
        self.assertIsNone(cleaned["so_thue"])
        self.assertEqual(cleaned["can_cu_phap_ly"][0]["noi_dung"], "")
        self.assertEqual(cleaned["can_cu_phap_ly"][1]["noi_dung"], "Chi thuê kho được trừ.")
        self.assertEqual(cleaned["amount"], 45000000)


class DraftStatusTests(unittest.TestCase):
    def setUp(self):
        app.dependency_overrides[verify_internal_key] = lambda: None
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(verify_internal_key, None)

    def _post(self, result: dict):
        body = {
            "document_id": "doc-1",
            "snapshot_data": SNAPSHOT,
            "template_schema": TEMPLATE,
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
        }
        with (
            patch("app.api.routes.TemporalRetriever.retrieve", return_value=[]),
            patch("app.api.routes.DocumentDrafter.generate_draft", return_value=result),
        ):
            return self.client.post("/api/v1/drafting/generate", json=body)

    def _result(self, **overrides):
        base = {
            "content": {"noi_dung_giai_trinh": "Chi thuê kho được trừ."},
            "content_hash": "x",
            "has_unauthorized_numbers": False,
            "unauthorized_numbers": [],
            "issues": [],
        }
        return {**base, **overrides}

    def test_clean_draft_is_success(self):
        self.assertEqual(self._post(self._result()).json()["status"], "SUCCESS")

    def test_draft_with_unauthorized_numbers_is_not_success(self):
        response = self._post(self._result(has_unauthorized_numbers=True, unauthorized_numbers=["91000000"]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "NEEDS_REVIEW")

    def test_draft_with_a_blocking_issue_is_not_success(self):
        from app.schemas.drafting_dto import DraftIssueItem, DraftIssueSeverity

        issue = DraftIssueItem(code="X", type="GROUNDING_ISSUE", severity=DraftIssueSeverity.BLOCKING, description="d")
        self.assertEqual(self._post(self._result(issues=[issue])).json()["status"], "NEEDS_REVIEW")


if __name__ == "__main__":
    unittest.main()



class TemplateYearTests(unittest.TestCase):
    """A template carries the law of its tax year, so a draft for another period is refused before generation."""

    def setUp(self):
        app.dependency_overrides[verify_internal_key] = lambda: None
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(verify_internal_key, None)

    def _post(self, template_year, period_year="2026"):
        body = {
            "document_id": "doc-1",
            "snapshot_data": SNAPSHOT,
            "template_schema": TEMPLATE,
            "period_start": f"{period_year}-01-01",
            "period_end": f"{period_year}-12-31",
            "template_context": {"name": "Mẫu", "tax_year": template_year},
        }
        result = {
            "content": {},
            "content_hash": "x",
            "has_unauthorized_numbers": False,
            "unauthorized_numbers": [],
            "issues": [],
        }
        with (
            patch("app.api.routes.settings.DRAFT_SUPPORTED_TAX_YEARS", "2025,2026"),
            patch("app.api.routes.TemporalRetriever.retrieve", return_value=[]),
            patch("app.api.routes.DocumentDrafter.generate_draft", return_value=result) as generate,
        ):
            return self.client.post("/api/v1/drafting/generate", json=body), generate

    def test_template_of_another_year_is_refused_without_generating(self):
        response, generate = self._post(template_year=2026, period_year="2025")
        self.assertEqual(response.status_code, 422)
        self.assertIn("2026", response.json()["detail"])
        generate.assert_not_called()

    def test_template_of_the_period_year_is_drafted(self):
        response, generate = self._post(template_year=2026)
        self.assertEqual(response.status_code, 200)
        generate.assert_called_once()

    def test_template_without_a_year_is_not_checked(self):
        response, _ = self._post(template_year=None)
        self.assertEqual(response.status_code, 200)
