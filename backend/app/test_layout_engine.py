"""Tests for the layout engine."""

import signal

import pytest

from .layout_engine import compute_layout
from .test_fixtures import (
    camera,
    graph,
    make_connection,
    make_device,
    make_port,
    monitor,
    router,
    switcher,
)


def test_linear_chain_positions():
    cam = camera("cam-001", outputs=1)
    sw = switcher("sw-001", inputs=1, outputs=1)
    mon = monitor("mon-001", inputs=1)
    connections = [
        make_connection("cam-001", "SDI Output 1", "sw-001", "SDI Input 1"),
        make_connection("sw-001", "SDI Output 1", "mon-001", "SDI Input 1"),
    ]
    g = graph([cam, sw, mon], connections)
    result = compute_layout(g)
    nodes = result["nodes"]
    assert len(nodes) == 3
    xs = {n["id"]: n["x"] for n in nodes}
    assert xs["cam-001"] < xs["sw-001"] < xs["mon-001"]


def test_disconnected_device_placed():
    cam = camera("cam-001")
    orphan = make_device("orphan-001", "misc", [])
    g = graph([cam, orphan], [])
    result = compute_layout(g)
    nodes = result["nodes"]
    ids = [n["id"] for n in nodes]
    assert "orphan-001" in ids
    orphan_node = next(n for n in nodes if n["id"] == "orphan-001")
    assert "x" in orphan_node
    assert "y" in orphan_node


def test_empty_graph():
    g = graph([], [])
    result = compute_layout(g)
    assert "nodes" in result
    assert result["nodes"] == []


def test_fan_out():
    rtr = router("rtr-001", inputs=1, outputs=4)
    mons = [monitor(f"mon-{i:03d}", inputs=1) for i in range(1, 5)]
    connections = [
        make_connection("rtr-001", f"SDI Output {i}", f"mon-{i:03d}", "SDI Input 1")
        for i in range(1, 5)
    ]
    g = graph([rtr] + mons, connections)
    result = compute_layout(g)
    nodes = result["nodes"]
    rtr_x = next(n["x"] for n in nodes if n["id"] == "rtr-001")
    for i in range(1, 5):
        mon_x = next(n["x"] for n in nodes if n["id"] == f"mon-{i:03d}")
        assert mon_x > rtr_x


def test_cyclic_graph_terminates():
    dev_a = make_device("a", "device", [
        make_port("SDI", "Output", 1),
        make_port("SDI", "Input", 1),
    ])
    dev_b = make_device("b", "device", [
        make_port("SDI", "Output", 1),
        make_port("SDI", "Input", 1),
    ])
    connections = [
        make_connection("a", "SDI Output 1", "b", "SDI Input 1"),
        make_connection("b", "SDI Output 1", "a", "SDI Input 1"),
    ]
    g = graph([dev_a, dev_b], connections)

    # Use alarm-based timeout to ensure compute_layout terminates
    def _timeout_handler(signum, frame):
        raise TimeoutError("compute_layout did not terminate")

    old_handler = signal.signal(signal.SIGALRM, _timeout_handler)
    signal.alarm(5)
    try:
        result = compute_layout(g)
        assert "nodes" in result
        assert len(result["nodes"]) == 2
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, old_handler)


def test_custom_spacing():
    cam = camera("cam-001", outputs=1)
    mon = monitor("mon-001", inputs=1)
    conn = make_connection("cam-001", "SDI Output 1", "mon-001", "SDI Input 1")
    g = graph([cam, mon], [conn])
    result = compute_layout(g, options={"horizontalSpacing": 500})
    nodes = result["nodes"]
    xs = sorted(n["x"] for n in nodes)
    assert len(xs) == 2
    assert xs[1] - xs[0] == 500
