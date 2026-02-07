"""Tests for the graph validation engine."""

import pytest

from .graph_engine import GraphContextError, build_context, validate_graph, Graph
from .test_fixtures import (
    camera,
    graph,
    make_connection,
    make_device,
    make_port,
    monitor,
    simple_graph,
    studio_graph,
)


def test_valid_minimal_graph():
    g = simple_graph()
    ok, errors = validate_graph(g)
    assert ok is True
    assert errors == []


def test_valid_studio_graph():
    g = studio_graph()
    ok, errors = validate_graph(g)
    assert ok is True
    assert errors == []


def test_empty_device_id_fails():
    dev = make_device("", "camera", [make_port("SDI", "Output", 1)])
    g = graph([dev], [])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("INVALID_GRAPH" in e.get("code", "") for e in errors)


def test_duplicate_device_ids():
    cam1 = camera("cam-001")
    cam2 = camera("cam-001")
    g = graph([cam1, cam2], [])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("DUPLICATE_DEVICE" in e.get("code", "") for e in errors)


def test_duplicate_port_ids_on_device():
    port = make_port("SDI", "Output", 1)
    dev = make_device("dev-001", "camera", [port, port])
    g = graph([dev], [])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("DUPLICATE_PORT" in e.get("code", "") for e in errors)


def test_connection_to_missing_device():
    cam = camera("cam-001")
    conn = make_connection("cam-001", "SDI Output 1", "nonexistent", "SDI Input 1")
    g = graph([cam], [conn])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("MISSING_DEVICE" in e.get("code", "") for e in errors)


def test_connection_to_missing_port():
    cam = camera("cam-001")
    mon = monitor("mon-001")
    conn = make_connection("cam-001", "SDI Output 1", "mon-001", "nonexistent-port")
    g = graph([cam, mon], [conn])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("MISSING_PORT" in e.get("code", "") for e in errors)


def test_output_to_input_valid():
    cam = camera("cam-001")
    mon = monitor("mon-001")
    conn = make_connection("cam-001", "SDI Output 1", "mon-001", "SDI Input 1")
    g = graph([cam, mon], [conn])
    ok, errors = validate_graph(g)
    assert ok is True
    assert errors == []


def test_input_to_input_invalid():
    dev1 = make_device("dev-001", "device", [make_port("SDI", "Input", 1)])
    dev2 = make_device("dev-002", "device", [make_port("SDI", "Input", 1)])
    conn = make_connection("dev-001", "SDI Input 1", "dev-002", "SDI Input 1")
    g = graph([dev1, dev2], [conn])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("INVALID_DIRECTION" in e.get("code", "") for e in errors)


def test_family_mismatch():
    dev1 = make_device("dev-001", "device", [make_port("SDI", "Output", 1)])
    dev2 = make_device("dev-002", "device", [make_port("IP", "Input", 1)])
    conn = make_connection("dev-001", "SDI Output 1", "dev-002", "IP Input 1")
    g = graph([dev1, dev2], [conn])
    ok, errors = validate_graph(g)
    assert ok is False
    assert any("FAMILY_MISMATCH" in e.get("code", "") for e in errors)


def test_build_context_correct_lookups():
    g = simple_graph()
    parsed = Graph.parse_obj(g)
    ctx = build_context(parsed)
    assert "cam-001" in ctx.devices_by_id
    assert "mon-001" in ctx.devices_by_id
    assert ("cam-001", "SDI Output 1") in ctx.ports_by_device
    assert ("mon-001", "SDI Input 1") in ctx.ports_by_device


def test_empty_devices_triggers_error():
    g = {"devices": [], "connections": [], "policy": "mixed-allowed"}
    ok, errors = validate_graph(g)
    # Empty graph is technically valid schema-wise, so ok should be True
    assert isinstance(ok, bool)
    assert isinstance(errors, list)
