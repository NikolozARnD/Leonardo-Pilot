"""Integration tests for the validate -> layout -> analytics -> bom pipeline."""

import pytest


@pytest.mark.integration
def test_validate_layout_analytics_bom(api_client, valid_graph):
    # Validate
    resp = api_client.post("/api/validate-graph", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True

    # Layout
    resp = api_client.post("/api/layout", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "layout" in data

    # Analytics
    resp = api_client.post("/api/analytics", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "analytics" in data

    # BOM
    resp = api_client.post("/api/bom", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "bom" in data
