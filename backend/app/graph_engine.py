"""Graph validation utilities."""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, Iterable, List, Optional, Tuple, Literal

from pydantic import BaseModel, ValidationError


class Port(BaseModel):
    id: str
    family: Literal["SDI", "IP", "AUDIO"]
    direction: Literal["Input", "Output"]
    index: Optional[int] = None


class Device(BaseModel):
    id: str
    role: str
    ports: List[Port]


class Connection(BaseModel):
    fromDevice: str
    fromPort: str
    toDevice: str
    toPort: str
    family: Optional[Literal["SDI", "IP", "AUDIO"]] = None


class Graph(BaseModel):
    devices: List[Device]
    connections: List[Connection]
    policy: str


def _format_path(path: Iterable[object]) -> str:
    segments: List[str] = []
    for part in path:
        if isinstance(part, int):
            if not segments:
                segments.append(f"[{part}]")
            else:
                segments[-1] = f"{segments[-1]}[{part}]"
        else:
            segments.append(str(part))

    result = ""
    for segment in segments:
        if segment.startswith("["):
            result += segment
        else:
            if result:
                result += "."
            result += segment
    return result


def build_context(graph: Graph) -> Dict[str, object]:
    devices_by_id: Dict[str, Device] = {}
    ports_by_device: Dict[Tuple[str, str], Port] = {}
    outgoing: Dict[Tuple[str, str], List[Connection]] = defaultdict(list)
    incoming: Dict[Tuple[str, str], List[Connection]] = defaultdict(list)

    for device in graph.devices:
        devices_by_id[device.id] = device
        for port in device.ports:
            ports_by_device[(device.id, port.id)] = port

    for connection in graph.connections:
        outgoing[(connection.fromDevice, connection.fromPort)].append(connection)
        incoming[(connection.toDevice, connection.toPort)].append(connection)

    return {
        "devices_by_id": devices_by_id,
        "ports_by_device": ports_by_device,
        "outgoing": outgoing,
        "incoming": incoming,
    }


def _error(code: str, message: str, path: str) -> Dict[str, str]:
    return {"code": code, "message": message, "path": path}


def validate_graph(graph_json: Dict) -> Tuple[bool, List[Dict[str, str]]]:
    errors: List[Dict[str, str]] = []

    try:
        graph = Graph.parse_obj(graph_json)
    except ValidationError as exc:  # pragma: no cover - defensive
        for err in exc.errors():
            loc_path = _format_path(err.get("loc", []))
            path = f"graph.{loc_path}" if loc_path else "graph"
            errors.append(
                _error(
                    "GRAPH_PARSING_ERROR",
                    err.get("msg", "Invalid graph structure"),
                    path,
                )
            )
        return False, errors

    # Duplicate device ids
    devices_by_id: Dict[str, Device] = {}
    ports_by_device: Dict[Tuple[str, str], Port] = {}

    for idx, device in enumerate(graph.devices):
        if device.id in devices_by_id:
            errors.append(
                _error(
                    "DUPLICATE_DEVICE",
                    f"Device id '{device.id}' is duplicated",
                    f"devices[{idx}]",
                )
            )
        else:
            devices_by_id[device.id] = device

        seen_ports = set()
        for port_idx, port in enumerate(device.ports):
            if port.id in seen_ports:
                errors.append(
                    _error(
                        "DUPLICATE_PORT",
                        f"Port id '{port.id}' duplicated on device '{device.id}'",
                        f"devices[{idx}].ports[{port_idx}]",
                    )
                )
            else:
                seen_ports.add(port.id)
                ports_by_device[(device.id, port.id)] = port

    fan_out_tracker: Dict[Tuple[str, str], List[int]] = defaultdict(list)

    for conn_idx, connection in enumerate(graph.connections):
        path = f"connections[{conn_idx}]"
        from_device = devices_by_id.get(connection.fromDevice)
        to_device = devices_by_id.get(connection.toDevice)

        if from_device is None:
            errors.append(
                _error(
                    "MISSING_DEVICE",
                    f"Source device '{connection.fromDevice}' not found",
                    path,
                )
            )
        if to_device is None:
            errors.append(
                _error(
                    "MISSING_DEVICE",
                    f"Destination device '{connection.toDevice}' not found",
                    path,
                )
            )

        from_port = ports_by_device.get((connection.fromDevice, connection.fromPort))
        to_port = ports_by_device.get((connection.toDevice, connection.toPort))

        if from_port is None:
            errors.append(
                _error(
                    "MISSING_PORT",
                    f"Source port '{connection.fromPort}' not found on device '{connection.fromDevice}'",
                    path,
                )
            )
        if to_port is None:
            errors.append(
                _error(
                    "MISSING_PORT",
                    f"Destination port '{connection.toPort}' not found on device '{connection.toDevice}'",
                    path,
                )
            )

        if from_port is not None and from_port.direction != "Output":
            errors.append(
                _error(
                    "INVALID_DIRECTION",
                    f"Connection must start from an Output port (found '{from_port.direction}')",
                    path,
                )
            )
        if to_port is not None and to_port.direction != "Input":
            errors.append(
                _error(
                    "INVALID_DIRECTION",
                    f"Connection must terminate at an Input port (found '{to_port.direction}')",
                    path,
                )
            )

        if from_port and to_port:
            if from_port.family != to_port.family:
                errors.append(
                    _error(
                        "FAMILY_MISMATCH",
                        "Connection must link ports with the same family",
                        path,
                    )
                )
            if connection.family and (
                connection.family != from_port.family or connection.family != to_port.family
            ):
                errors.append(
                    _error(
                        "FAMILY_MISMATCH",
                        f"Connection family '{connection.family}' does not match port families",
                        path,
                    )
                )

        fan_out_tracker[(connection.fromDevice, connection.fromPort)].append(conn_idx)

    for port_ref, indices in fan_out_tracker.items():
        if len(indices) > 1:
            path = f"connections[{indices[0]}]"
            errors.append(
                _error(
                    "FAN_OUT",
                    f"Output port '{port_ref[1]}' on device '{port_ref[0]}' feeds {len(indices)} destinations",
                    path,
                )
            )

    ok = not errors
    return ok, errors
