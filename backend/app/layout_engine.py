"""Simple layered layout engine used by the auto-layout endpoint."""

from __future__ import annotations

from collections import defaultdict, deque
from typing import Dict, List


DEFAULT_HORIZONTAL_SPACING = 320
DEFAULT_VERTICAL_SPACING = 140
DEFAULT_START_X = 120
DEFAULT_START_Y = 120


def _extract_devices(graph: dict) -> List[dict]:
    devices = graph.get("devices") or []
    if not isinstance(devices, list):
        return []
    return [device for device in devices if isinstance(device, dict)]


def _extract_connections(graph: dict) -> List[dict]:
    connections = graph.get("connections") or []
    if not isinstance(connections, list):
        return []
    return [connection for connection in connections if isinstance(connection, dict)]


def _initial_layers(device_ids: List[str], indegree: Dict[str, int]) -> List[str]:
    """Return a list of seed nodes for the BFS layering step."""

    seeds = [device_id for device_id in device_ids if indegree.get(device_id, 0) == 0]
    if seeds:
        return seeds
    # Cyclic graph – fall back to deterministic ordering of all nodes
    return sorted(device_ids)


def compute_layout(graph: dict, options: dict | None = None) -> dict:
    """Compute a simple layered layout for the supplied graph."""

    devices = _extract_devices(graph)
    connections = _extract_connections(graph)

    options = options or {}
    horizontal_spacing = int(options.get("horizontalSpacing", DEFAULT_HORIZONTAL_SPACING))
    vertical_spacing = int(options.get("verticalSpacing", DEFAULT_VERTICAL_SPACING))
    start_x = int(options.get("startX", DEFAULT_START_X))
    start_y = int(options.get("startY", DEFAULT_START_Y))

    device_order: Dict[str, int] = {}
    adjacency: Dict[str, List[str]] = {}
    indegree: Dict[str, int] = defaultdict(int)

    for index, device in enumerate(devices):
        device_id = str(device.get("id") or "").strip()
        if not device_id:
            continue
        device_order[device_id] = index
        adjacency.setdefault(device_id, [])
        indegree.setdefault(device_id, 0)

    for connection in connections:
        from_device = str(connection.get("fromDevice") or "").strip()
        to_device = str(connection.get("toDevice") or "").strip()
        if not from_device or not to_device:
            continue
        if from_device not in adjacency:
            adjacency[from_device] = []
        if to_device not in adjacency:
            adjacency[to_device] = []
        adjacency[from_device].append(to_device)
        indegree[to_device] += 1

    device_ids = list(adjacency.keys())
    if not device_ids:
        return {"nodes": []}

    seeds = _initial_layers(device_ids, indegree)
    layer_assignments: Dict[str, int] = {seed: 0 for seed in seeds}
    processed: set[str] = set()

    queue: deque[str] = deque(seeds)

    while queue:
        current = queue.popleft()
        current_layer = layer_assignments.get(current, 0)
        processed.add(current)

        for neighbor in adjacency.get(current, []):
            proposed = current_layer + 1
            if proposed > layer_assignments.get(neighbor, -1):
                layer_assignments[neighbor] = proposed
            indegree[neighbor] = max(0, indegree.get(neighbor, 0) - 1)
            if indegree[neighbor] == 0 and neighbor not in processed:
                queue.append(neighbor)

    if len(layer_assignments) < len(device_ids):
        max_layer = max(layer_assignments.values() or [0])
        fallback_layer = max_layer // 2 if max_layer > 0 else 0
        for device_id in device_ids:
            layer_assignments.setdefault(device_id, fallback_layer)

    layers: Dict[int, List[str]] = defaultdict(list)
    for device_id, layer in layer_assignments.items():
        layers[layer].append(device_id)

    for layer_devices in layers.values():
        layer_devices.sort(key=lambda device_id: device_order.get(device_id, float("inf")))

    nodes: List[dict] = []
    for layer_index in sorted(layers.keys()):
        layer_devices = layers[layer_index]
        for offset, device_id in enumerate(layer_devices):
            x = start_x + layer_index * horizontal_spacing
            y = start_y + offset * vertical_spacing
            nodes.append({"id": device_id, "x": x, "y": y})

    return {"nodes": nodes}
