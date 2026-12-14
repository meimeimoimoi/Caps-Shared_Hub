"""Unit and endpoint tests for flexible DRAFT_SUPPORTED_TAX_YEARS and template-year checks."""

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import parse_supported_tax_years, settings  # noqa: E402
from app.main import app  # noqa: E402


def _hit(effective_from: str = "2024-01-01"):
    return SimpleNamespace(
        payload={
            "legal_source_id": "src-1",
            "document_number": "78/2014/TT-BTC",
            "document_title": "Thông tư 78/2014/TT-BTC",
            "article": "Điều 11",
            "clause": "Khoản 1",
            "point": None,
            "effective_from": effective_from,
            "effective_to": None,
            "text_content": "Thuế suất thuế thu nhập doanh nghiệp là 20%.",
        }
    )


class DraftSupportedTaxYearsTests(unittest.TestCase):
    """Tests for parse_supported_tax_years, flexible defaults, and template-year enforcement."""

    def setUp(self):
        self._orig_key = settings.INTERNAL_API_KEY
        self._orig_years = settings.DRAFT_SUPPORTED_TAX_YEARS
        settings.INTERNAL_API_KEY = ""
        self._qdrant_patch = patch("app.main.init_qdrant")
        self._qdrant_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        settings.INTERNAL_API_KEY = self._orig_key
        settings.DRAFT_SUPPORTED_TAX_YEARS = self._orig_years
        self._qdrant_patch.stop()

    def test_default_is_empty_and_wildcard_values_parse_to_empty_set(self):
        self.assertEqual(self._orig_years, "")
        for raw in ("", "   ", "*", "auto", " AUTO "):
            with self.subTest(raw=raw):
                self.assertEqual(parse_supported_tax_years(raw), set())

    def test_valid_csv_years_and_malformed_tokens(self):
        self.assertEqual(
            parse_supported_tax_years("2024, 2025 ,2026"),
            {"2024", "2025", "2026"},
        )
        for bad in ("2026,abc", "25", "1899", "2101", "2025-2026", "2026.0"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    parse_supported_tax_years(bad)

    def test_default_flexible_years_allow_2024_2025_2026_2027_when_template_matches(self):
        settings.DRAFT_SUPPORTED_TAX_YEARS = ""
        llm_reply = SimpleNamespace(
            content=json.dumps(
                {
                    "revenue": "1000",
                    "legal_basis": "Theo Điều 11 Thông tư 78/2014/TT-BTC.",
                },
                ensure_ascii=False,
            )
        )

        for year in (2024, 2025, 2026, 2027):
            with (
                self.subTest(year=year),
                patch("app.api.routes.TemporalRetriever.retrieve", return_value=[_hit()]),
                patch("app.modules.drafting.drafter.llm_model") as mock_llm,
            ):
                mock_llm.invoke.return_value = llm_reply
                resp = self.client.post(
                    "/api/v1/drafting/generate",
                    json={
                        "document_id": f"doc-{year}",
                        "snapshot_data": {"revenue": 1000},
                        "template_schema": [
                            {"id": "revenue", "label": "Doanh thu", "required": True},
                            {"id": "legal_basis", "label": "Căn cứ pháp lý", "required": True},
                        ],
                        "template_context": {"tax_year": year},
                        "period_start": f"{year}-01-01",
                        "period_end": f"{year}-12-31",
                    },
                )
                self.assertEqual(resp.status_code, 200)

    def test_explicit_allowlist_and_template_year_mismatch_still_block(self):
        settings.DRAFT_SUPPORTED_TAX_YEARS = ""
        mismatch_resp = self.client.post(
            "/api/v1/drafting/generate",
            json={
                "document_id": "doc-mismatch",
                "snapshot_data": {"revenue": 1000},
                "template_schema": [],
                "template_context": {"tax_year": 2025},
                "period_start": "2026-01-01",
                "period_end": "2026-12-31",
            },
        )
        self.assertEqual(mismatch_resp.status_code, 422)

        settings.DRAFT_SUPPORTED_TAX_YEARS = "2025,2026"
        disallowed_resp = self.client.post(
            "/api/v1/drafting/generate",
            json={
                "document_id": "doc-2024-blocked",
                "snapshot_data": {"revenue": 1000},
                "template_schema": [],
                "period_start": "2024-01-01",
                "period_end": "2024-12-31",
            },
        )
        self.assertEqual(disallowed_resp.status_code, 422)

        out_of_bounds_resp = self.client.post(
            "/api/v1/drafting/generate",
            json={
                "document_id": "doc-1899",
                "snapshot_data": {"revenue": 1000},
                "template_schema": [],
                "period_start": "1899-01-01",
                "period_end": "1899-12-31",
            },
        )
        self.assertEqual(out_of_bounds_resp.status_code, 400)


if __name__ == "__main__":
    unittest.main()
