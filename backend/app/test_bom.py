"""Tests for the bill-of-materials engine."""

import pytest

from .bom import build_bom
from .device_registry import DeviceRegistry
from .test_fixtures import (
    camera,
    graph,
    make_connection,
    monitor,
    router,
    studio_graph,
)


def _get_test_registry() -> DeviceRegistry:
    """Return a DeviceRegistry instance for testing."""
    return DeviceRegistry()


def test_cable_count_matches_connections():
    g = studio_graph()
    registry = _get_test_registry()
    bom = build_bom(g, registry)
    total_cables = sum(entry["qty"] for entry in bom["cables"])
    assert total_cables == len(g["connections"])


def test_sdi_cable_type():
    cam = camera("cam-001", outputs=1)
    mon = monitor("mon-001", inputs=1)
    conn = make_connection("cam-001", "SDI Output 1", "mon-001", "SDI Input 1")
    g = graph([cam, mon], [conn])
    registry = _get_test_registry()
    bom = build_bom(g, registry)
    sdi_cables = [c for c in bom["cables"] if c["family"] == "SDI"]
    assert len(sdi_cables) == 1
    assert sdi_cables[0]["type"] == "sdi-coax"


def test_empty_connections():
    cam = camera("cam-001")
    g = graph([cam], [])
    registry = _get_test_registry()
    bom = build_bom(g, registry)
    assert bom["cables"] == []


def test_device_aggregation():
    g = studio_graph()
    registry = _get_test_registry()
    bom = build_bom(g, registry)
    # Devices list should exist and aggregate the 7 devices
    assert len(bom["devices"]) > 0
    total_device_qty = sum(d["qty"] for d in bom["devices"])
    assert total_device_qty == len(g["devices"])
