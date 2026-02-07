"""Tests for graph analytics."""

import pytest

from .analytics import analyze_graph
from .test_fixtures import (
    camera,
    graph,
    make_device,
    make_port,
    monitor,
    router,
    studio_graph,
)


def test_device_count():
    g = studio_graph()
    devices = g["devices"]
    # studio_graph has 4 cameras + 1 router + 2 monitors = 7 devices
    assert len(devices) == 7


def test_connection_count():
    g = studio_graph()
    connections = g["connections"]
    # 4 camera->router + 2 router->monitor = 6 connections
    assert len(connections) == 6


def test_role_breakdown():
    g = studio_graph()
    devices = g["devices"]
    roles = {}
    for d in devices:
        role = d["role"]
        roles[role] = roles.get(role, 0) + 1
    assert roles.get("camera") == 4
    assert roles.get("monitor") == 2
    assert roles.get("router") == 1


def test_isolated_device():
    cam = camera("cam-001")
    orphan = make_device("orphan-001", "misc", [make_port("SDI", "Input", 1)])
    g = graph([cam, orphan], [])
    result = analyze_graph(g)
    orphan_warnings = [
        w for w in result.warnings
        if w.code == "ORPHAN_DEVICE" and w.deviceId == "orphan-001"
    ]
    assert len(orphan_warnings) == 1


def test_empty_graph():
    g = graph([], [])
    result = analyze_graph(g)
    assert result.warnings == []
