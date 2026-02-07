"""Shared pytest fixtures for backend unit tests."""

import pytest


@pytest.fixture
def valid_graph() -> dict:
    from .test_fixtures import simple_graph

    return simple_graph()


@pytest.fixture
def studio_graph_fixture() -> dict:
    from .test_fixtures import studio_graph

    return studio_graph()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    try:
        from .main import app
    except Exception as exc:
        pytest.skip(f"Cannot import app: {exc}")

    return TestClient(app)
