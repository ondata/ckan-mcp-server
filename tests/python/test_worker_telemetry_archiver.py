"""Tests for flatten() in scripts/worker_telemetry_archiver.py.

Run: uv run --no-project --with requests python -m unittest discover -s tests/python
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from worker_telemetry_archiver import FLAT_FIELDS, flatten  # noqa: E402


def event(source: dict) -> dict:
    return {
        "timestamp": 0,
        "$metadata": {"id": "evt"},
        "$workers": {"event": {"request": {"method": "POST"}}},
        "source": source,
    }


class FlattenSearchResultsTest(unittest.TestCase):
    def test_zero_results_with_omitted_lists_become_empty_lists(self):
        # The Observability API drops empty arrays from source
        flat = flatten(event({"tool": "ckan_package_search", "q": "x", "result_count": 0, "result_start": 0}))
        self.assertEqual(flat["result_count"], 0)
        self.assertEqual(flat["result_ids"], [])
        self.assertEqual(flat["result_names"], [])

    def test_non_empty_lists_are_kept(self):
        flat = flatten(event({
            "tool": "ckan_package_search",
            "q": "rifiuti",
            "result_count": 471,
            "result_start": 0,
            "result_ids": ["id-1", "id-2"],
            "result_names": ["rifiuti-2023", "rifiuti-2024"],
        }))
        self.assertEqual(flat["result_ids"], ["id-1", "id-2"])
        self.assertEqual(flat["result_names"], ["rifiuti-2023", "rifiuti-2024"])

    def test_non_search_event_keeps_null_lists(self):
        flat = flatten(event({"tool": "ckan_package_show", "id": "rifiuti-2024"}))
        self.assertIsNone(flat["result_count"])
        self.assertIsNone(flat["result_ids"])
        self.assertIsNone(flat["result_names"])

    def test_error_summary_is_kept(self):
        flat = flatten(event({
            "tool": "ckan_find_portals",
            "status": "error",
            "error_message": "Could not fetch portal list from datashades.info",
            "error_kind": "other",
        }))
        self.assertEqual(flat["outcome"], "error")
        self.assertEqual(flat["error_message"], "Could not fetch portal list from datashades.info")
        self.assertEqual(flat["error_kind"], "other")

    def test_call_parameters_are_kept(self):
        # Needed to tell a repeated call from a paged or filtered one (2026-11-04).
        flat = flatten(event({
            "tool": "ckan_datastore_search",
            "resource_id": "d0f6040e",
            "limit": 100,
            "offset": 200,
            "filters": '{"year":"2024"}',
            "fields": "year,value",
            "distinct": True,
        }))
        self.assertEqual(flat["offset"], 200)
        self.assertEqual(flat["filters"], '{"year":"2024"}')
        self.assertEqual(flat["fields"], "year,value")
        self.assertTrue(flat["distinct"])
        flat = flatten(event({"tool": "ckan_package_search", "q": "x", "rows": 5, "page": 2, "page_size": 5}))
        self.assertEqual((flat["rows"], flat["page"], flat["page_size"]), (5, 2, 5))

    def test_content_recent_and_accent_retry_are_kept(self):
        # Since 2026-12-15: how often searches are restricted to recent datasets, and
        # whether the accent-stripped retry of ckan_package_search ever finds anything.
        flat = flatten(event({
            "tool": "ckan_package_search",
            "q": "città",
            "content_recent": True,
            "content_recent_days": 7,
            "result_count": 0,
            "result_start": 0,
            "accent_retry": "empty",
        }))
        self.assertTrue(flat["content_recent"])
        self.assertEqual(flat["content_recent_days"], 7)
        self.assertEqual(flat["accent_retry"], "empty")
        flat = flatten(event({"tool": "ckan_package_search", "q": "x"}))
        self.assertIsNone(flat["accent_retry"])

    def test_every_flat_field_is_present(self):
        flat = flatten(event({"tool": "ckan_package_show", "id": "x"}))
        self.assertEqual(set(flat), set(FLAT_FIELDS))


if __name__ == "__main__":
    unittest.main()
