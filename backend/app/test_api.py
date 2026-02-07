"""API contract tests using FastAPI TestClient."""

import pytest

from .test_fixtures import simple_graph


def test_health(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}


def test_validate_graph_valid(client, valid_graph):
    resp = client.post("/api/validate-graph", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True


def test_validate_graph_invalid(client):
    # Device with empty id triggers validation error
    invalid = {
        "devices": [{"id": "", "role": "camera", "ports": []}],
        "connections": [],
        "policy": "mixed-allowed",
    }
    resp = client.post("/api/validate-graph", json={"graph": invalid})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is False
    assert len(data["errors"]) > 0


def test_layout_valid(client, valid_graph):
    resp = client.post("/api/layout", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "layout" in data


def test_analytics_valid(client, valid_graph):
    resp = client.post("/api/analytics", json={"graph": valid_graph})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "analytics" in data


def test_catalog(client):
    resp = client.get("/api/catalog")
    assert resp.status_code == 200
    data = resp.json()
    assert "devices" in data


def test_metrics(client):
    resp = client.get("/metrics")
    assert resp.status_code == 200
    assert "leonardo_" in resp.text


# NOTE: /api/generate is not tested here because it requires an LLM model runner.
# Mocking the full generation pipeline is complex and fragile. These tests focus on
# the deterministic API endpoints.
