"""Shared fixtures for integration tests."""

import os

import httpx
import pytest


TEST_USER_ID = "integration-test-user"


@pytest.fixture(scope="session")
def api_client():
    base_url = os.environ.get("LEONARDO_TEST_URL", "http://localhost:10001")
    with httpx.Client(base_url=base_url, timeout=30.0) as client:
        # Register a dedicated integration-test user (ignore 409 if already exists)
        client.post(
            "/api/users/register",
            json={
                "id": TEST_USER_ID,
                "email": "integration@test.local",
                "password": "IntegrationTest123!",
                "role": "admin",
            },
        )
        client.headers["X-User-Id"] = TEST_USER_ID
        yield client


@pytest.fixture
def valid_graph() -> dict:
    return {
        "devices": [
            {
                "id": "cam-001",
                "role": "camera",
                "ports": [
                    {"id": "SDI Output 1", "family": "SDI", "direction": "Output", "index": 1},
                ],
            },
            {
                "id": "mon-001",
                "role": "monitor",
                "ports": [
                    {"id": "SDI Input 1", "family": "SDI", "direction": "Input", "index": 1},
                ],
            },
        ],
        "connections": [
            {
                "fromDevice": "cam-001",
                "fromPort": "SDI Output 1",
                "toDevice": "mon-001",
                "toPort": "SDI Input 1",
                "family": "SDI",
            }
        ],
        "policy": "mixed-allowed",
    }


@pytest.fixture
def netbox_available():
    nb_url = os.environ.get("NETBOX_DIRECT_BASE")
    if not nb_url:
        pytest.skip("NETBOX_DIRECT_BASE not set")
    try:
        resp = httpx.get(f"{nb_url}/api/status/", timeout=5.0)
        if resp.status_code != 200:
            pytest.skip("NetBox not reachable")
    except Exception:
        pytest.skip("NetBox not reachable")
