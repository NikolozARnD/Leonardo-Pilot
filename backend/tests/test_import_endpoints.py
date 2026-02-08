"""Integration tests for the import API endpoints.

These tests require the backend application to be importable and USE_DB=1.
They are designed to skip gracefully if the environment is not available.
"""

import io
import json

import pytest
from openpyxl import Workbook

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_excel_file(rows):
    wb = Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


@pytest.fixture
def excel_file():
    return _make_excel_file([
        ["Supplier", "Manufacturer", "ModelCode", "Description", "Quantity"],
        ["TVC Solutions", "Sony", "HDC-3500", "4K System Camera", 2],
        ["TVC Solutions", "Blackmagic Design", "ATEM 4 M/E", "Production Switcher", 1],
    ])


# ---------------------------------------------------------------------------
# Client & Auth fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    try:
        from backend.app.main import app
    except Exception as exc:
        pytest.skip(f"Cannot import app: {exc}")
    return TestClient(app)


@pytest.fixture
def auth_headers():
    """Provide authentication headers for test requests.

    Uses the default test user ID. In a real deployment, the user is resolved via
    get_user(). We rely on the default seed user existing or fallback to skip.
    """
    try:
        from backend.app.users import list_users
        users = list_users()
        if users:
            return {"X-User-Id": users[0].id}
    except Exception:
        pass
    # Fallback: use a placeholder that may or may not work depending on env
    return {"X-User-Id": "test-user"}


# ---------------------------------------------------------------------------
# Parse Excel endpoint
# ---------------------------------------------------------------------------


class TestParseExcelEndpoint:
    """Tests for POST /api/sotdb/import/parse-excel"""

    def test_parse_valid_excel(self, client, auth_headers, excel_file):
        """Should parse a valid Excel file and return structured products."""
        resp = client.post(
            "/api/sotdb/import/parse-excel",
            files={"file": ("equipment.xlsx", excel_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            headers=auth_headers,
        )
        if resp.status_code == 503:
            pytest.skip("SoT-DB not available (USE_DB=0)")
        if resp.status_code == 401:
            pytest.skip("Auth not configured for test")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert data["total_rows"] == 2
        assert len(data["products"]) == 2
        assert data["products"][0]["manufacturer"] == "Sony"

    def test_parse_rejects_non_excel(self, client, auth_headers):
        """Should reject non-Excel files."""
        buf = io.BytesIO(b"not excel")
        resp = client.post(
            "/api/sotdb/import/parse-excel",
            files={"file": ("test.txt", buf, "text/plain")},
            headers=auth_headers,
        )
        if resp.status_code in (401, 503):
            pytest.skip("Auth/DB not configured for test")
        assert resp.status_code == 400

    def test_parse_requires_auth(self, client, excel_file):
        """Should require authentication."""
        resp = client.post(
            "/api/sotdb/import/parse-excel",
            files={"file": ("equipment.xlsx", excel_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert resp.status_code in (401, 403)


# ---------------------------------------------------------------------------
# AI Enrich endpoint
# ---------------------------------------------------------------------------


class TestAiEnrichEndpoint:
    """Tests for POST /api/sotdb/import/ai-enrich"""

    def test_enrich_empty_products(self, client, auth_headers):
        """Should reject empty product list."""
        resp = client.post(
            "/api/sotdb/import/ai-enrich",
            json={"products": []},
            headers={**auth_headers, "Content-Type": "application/json"},
        )
        if resp.status_code in (401, 503):
            pytest.skip("Auth/DB not configured for test")
        assert resp.status_code == 400


# ---------------------------------------------------------------------------
# Commit endpoint
# ---------------------------------------------------------------------------


class TestCommitEndpoint:
    """Tests for POST /api/sotdb/import/commit"""

    def test_commit_empty_products(self, client, auth_headers):
        """Should reject empty product list."""
        resp = client.post(
            "/api/sotdb/import/commit",
            json={"products": [], "site_id": None, "create_devices": False},
            headers={**auth_headers, "Content-Type": "application/json"},
        )
        if resp.status_code in (401, 503):
            pytest.skip("Auth/DB not configured for test")
        assert resp.status_code == 400

    def test_commit_creates_entities(self, client, auth_headers):
        """Should create manufacturers, roles, device types from enriched data."""
        products = [
            {
                "manufacturer": "Sony",
                "model_code": "HDC-3500",
                "description": "4K Camera",
                "ai_role": "camera",
                "ai_u_height": 0,
                "ai_ports": [{"name": "SDI Out 1", "type": "12gsdi", "direction": "output"}],
                "ai_manufacturer_normalized": "Sony",
                "ai_is_full_depth": False,
                "ai_description": "Sony HDC-3500 4K Camera",
                "quantity": 1,
            }
        ]
        resp = client.post(
            "/api/sotdb/import/commit",
            json={"products": products, "site_id": None, "create_devices": False},
            headers={**auth_headers, "Content-Type": "application/json"},
        )
        if resp.status_code in (401, 503):
            pytest.skip("Auth/DB not configured for test")
        assert resp.status_code == 200
        data = resp.json()
        assert data["created"]["device_types"] >= 1
        assert data["created"]["manufacturers"] >= 0  # may already exist
