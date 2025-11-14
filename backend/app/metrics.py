"""Prometheus metrics registration and helpers."""

from __future__ import annotations

from typing import Any, Mapping

from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest

GRAPH_SIZE = Histogram("leonardo_graph_nodes", "Number of devices in a graph")
GRAPH_EDGES = Histogram("leonardo_graph_edges", "Number of connections in a graph")

VALIDATION_ERRORS = Counter(
    "leonardo_validation_errors_total",
    "Validation errors",
    labelnames=("type",),
)
EXPORT_ATTEMPTS = Counter(
    "leonardo_export_attempts_total",
    "NetBox export attempts",
    labelnames=("result",),
)
NETBOX_FAILURES = Counter(
    "leonardo_netbox_failures_total",
    "NetBox failures",
    labelnames=("operation",),
)


def observe_graph(graph: Mapping[str, Any] | None) -> None:
    """Record simple statistics about the submitted graph."""

    if not isinstance(graph, Mapping):
        return

    devices = graph.get("devices")
    connections = graph.get("connections")
    try:
        GRAPH_SIZE.observe(float(len(devices or [])))
        GRAPH_EDGES.observe(float(len(connections or [])))
    except Exception:
        # Metrics should never block request handling; ignore unexpected values.
        return


def get_metrics() -> bytes:
    return generate_latest()


__all__ = [
    "GRAPH_SIZE",
    "GRAPH_EDGES",
    "VALIDATION_ERRORS",
    "EXPORT_ATTEMPTS",
    "NETBOX_FAILURES",
    "observe_graph",
    "get_metrics",
    "CONTENT_TYPE_LATEST",
]
