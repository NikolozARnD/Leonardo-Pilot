"""Graph analytics helpers for identifying common topology issues."""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, Iterable, List, Tuple

from pydantic import BaseModel


class GraphWarning(BaseModel):
    code: str
    message: str
    deviceId: str | None = None
    portId: str | None = None
    connectionIndex: int | None = None


class GraphAnalytics(BaseModel):
    warnings: List[GraphWarning]


def _normalize_device_ports(devices: Iterable[dict]) -> Dict[str, Dict[str, dict]]:
    device_ports: Dict[str, Dict[str, dict]] = {}
    for device in devices or []:
        if not isinstance(device, dict):
            continue
        device_id = str(device.get("id") or "").strip()
        if not device_id:
            continue
        ports = {}
        for port in device.get("ports", []) or []:
            if not isinstance(port, dict):
                continue
            port_id = str(port.get("id") or "").strip()
            if not port_id:
                continue
            ports[port_id] = port
        device_ports[device_id] = ports
    return device_ports


def analyze_graph(graph: dict) -> GraphAnalytics:
    devices = graph.get("devices") or []
    connections = graph.get("connections") or []

    device_ports = _normalize_device_ports(devices)

    incoming_by_port: Dict[Tuple[str, str], int] = defaultdict(int)
    outgoing_by_port: Dict[Tuple[str, str], int] = defaultdict(int)
    device_stats: Dict[str, Dict[str, int]] = defaultdict(lambda: {"incoming": 0, "outgoing": 0})

    warnings: List[GraphWarning] = []

    for index, connection in enumerate(connections or []):
        if not isinstance(connection, dict):
            continue
        from_device = str(connection.get("fromDevice") or "").strip()
        to_device = str(connection.get("toDevice") or "").strip()
        from_port = str(connection.get("fromPort") or "").strip()
        to_port = str(connection.get("toPort") or "").strip()

        if from_device:
            device_stats[from_device]["outgoing"] += 1
            if from_port:
                outgoing_by_port[(from_device, from_port)] += 1
        if to_device:
            device_stats[to_device]["incoming"] += 1
            if to_port:
                incoming_by_port[(to_device, to_port)] += 1

        # Check for signal family mismatches using known port metadata
        from_port_info = device_ports.get(from_device, {}).get(from_port)
        to_port_info = device_ports.get(to_device, {}).get(to_port)
        families = []
        if from_port_info and from_port_info.get("family"):
            families.append(from_port_info["family"])
        if to_port_info and to_port_info.get("family"):
            families.append(to_port_info["family"])
        connection_family = connection.get("family")
        if connection_family:
            families.append(connection_family)
        families = [family for family in families if family]
        unique_families = sorted(set(families))
        if len(unique_families) > 1:
            warnings.append(
                GraphWarning(
                    code="FAMILY_MISMATCH",
                    message=(
                        f"Connection {from_device}:{from_port} → {to_device}:{to_port} mixes signal families "
                        f"({', '.join(unique_families)})."
                    ),
                    deviceId=from_device or to_device or None,
                    portId=from_port or to_port or None,
                    connectionIndex=index,
                )
            )

    for device in devices or []:
        if not isinstance(device, dict):
            continue
        device_id = str(device.get("id") or "").strip()
        if not device_id:
            continue
        stats = device_stats.get(device_id, {"incoming": 0, "outgoing": 0})
        if stats["incoming"] == 0 and stats["outgoing"] == 0:
            warnings.append(
                GraphWarning(
                    code="ORPHAN_DEVICE",
                    message=f"Device '{device_id}' has no connections.",
                    deviceId=device_id,
                )
            )

        ports = device_ports.get(device_id, {})
        for port_id, port in ports.items():
            direction = port.get("direction")
            key = (device_id, port_id)
            if direction == "Input" and incoming_by_port.get(key, 0) > 1:
                warnings.append(
                    GraphWarning(
                        code="OVERLOADED_INPUT",
                        message=(
                            f"Input port '{port_id}' on device '{device_id}' has "
                            f"{incoming_by_port[key]} incoming connections."
                        ),
                        deviceId=device_id,
                        portId=port_id,
                    )
                )
            if direction == "Output" and outgoing_by_port.get(key, 0) == 0:
                warnings.append(
                    GraphWarning(
                        code="UNUSED_OUTPUT",
                        message=f"Output port '{port_id}' on device '{device_id}' is unused.",
                        deviceId=device_id,
                        portId=port_id,
                    )
                )

    return GraphAnalytics(warnings=warnings)
