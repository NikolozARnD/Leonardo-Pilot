"""Graph validation engine for Leonardo."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Iterable, List, Tuple, Literal, Optional

from pydantic import BaseModel, Field, ValidationError


PortFamily = Literal["SDI", "IP", "AUDIO", "CONTROL"]
PortDirection = Literal["Input", "Output"]
GraphPolicy = Literal["mixed-allowed", "video-only", "audio-only"]


class Port(BaseModel):
    id: str = Field(..., min_length=1)
    family: PortFamily
    direction: PortDirection
    index: Optional[int] = None


class Device(BaseModel):
    id: str = Field(..., min_length=1)
    role: str = Field(..., min_length=1)
    ports: List[Port]


class Connection(BaseModel):
    fromDevice: str = Field(..., min_length=1)
    fromPort: str = Field(..., min_length=1)
    toDevice: str = Field(..., min_length=1)
    toPort: str = Field(..., min_length=1)
    family: Optional[PortFamily] = None


class Graph(BaseModel):
    devices: List[Device]
    connections: List[Connection]
    policy: GraphPolicy


@dataclass
class GraphContext:
    devices_by_id: Dict[str, Device]
    ports_by_device: Dict[Tuple[str, str], Port]


class GraphContextError(Exception):
    """Raised when building graph context encounters duplicates."""

    def __init__(self, errors: List[Dict[str, str]], context: GraphContext):
        super().__init__("Graph context failed to build")
        self.errors = errors
        self.context = context


def _format_path(path: Iterable[object]) -> str:
    """Convert a Pydantic error location into dotted notation."""

    parts: List[str] = []
    for item in path:
        if isinstance(item, int):
            if parts:
                parts[-1] = f"{parts[-1]}[{item}]"
            else:
                parts.append(f"[{item}]")
        else:
            parts.append(str(item))
    return ".".join(parts)


def _error(code: str, message: str, path: str) -> Dict[str, str]:
    return {"code": code, "message": message, "path": path}


def build_context(graph: Graph) -> GraphContext:
    """Build lookup dictionaries for graph validation."""

    devices_by_id: Dict[str, Device] = {}
    ports_by_device: Dict[Tuple[str, str], Port] = {}
    errors: List[Dict[str, str]] = []

    for device_index, device in enumerate(graph.devices):
        if device.id in devices_by_id:
            errors.append(
                _error(
                    "DUPLICATE_DEVICE",
                    f"Device '{device.id}' defined multiple times",
                    f"devices[{device_index}].id",
                )
            )
        else:
            devices_by_id[device.id] = device

        seen_ports: set[str] = set()
        for port_index, port in enumerate(device.ports):
            if port.id in seen_ports:
                errors.append(
                    _error(
                        "DUPLICATE_PORT",
                        f"Port '{port.id}' duplicated on device '{device.id}'",
                        f"devices[{device_index}].ports[{port_index}].id",
                    )
                )
            else:
                seen_ports.add(port.id)
                ports_by_device[(device.id, port.id)] = port

    context = GraphContext(devices_by_id=devices_by_id, ports_by_device=ports_by_device)
    if errors:
        raise GraphContextError(errors, context)
    return context


def validate_graph(graph_json: Dict) -> Tuple[bool, List[Dict[str, str]]]:
    """Validate a graph JSON payload."""

    errors: List[Dict[str, str]] = []

    try:
        graph = Graph.parse_obj(graph_json)
    except ValidationError as exc:  # pragma: no cover - defensive
        for err in exc.errors():
            location = err.get("loc", [])
            formatted = _format_path(location)
            path = f"graph.{formatted}" if formatted else "graph"
            errors.append(
                _error(
                    "INVALID_GRAPH",
                    err.get("msg", "Invalid graph structure"),
                    path,
                )
            )
        return False, errors

    try:
        context = build_context(graph)
    except GraphContextError as exc:
        errors.extend(exc.errors)
        context = exc.context

    devices_by_id = context.devices_by_id
    ports_by_device = context.ports_by_device

    for connection_index, connection in enumerate(graph.connections):
        base_path = f"connections[{connection_index}]"

        from_device = devices_by_id.get(connection.fromDevice)
        if from_device is None:
            errors.append(
                _error(
                    "MISSING_DEVICE",
                    f"Device '{connection.fromDevice}' not found",
                    f"{base_path}.fromDevice",
                )
            )

        to_device = devices_by_id.get(connection.toDevice)
        if to_device is None:
            errors.append(
                _error(
                    "MISSING_DEVICE",
                    f"Device '{connection.toDevice}' not found",
                    f"{base_path}.toDevice",
                )
            )

        from_port = ports_by_device.get((connection.fromDevice, connection.fromPort))
        if from_port is None:
            errors.append(
                _error(
                    "MISSING_PORT",
                    f"Port '{connection.fromPort}' not found on device '{connection.fromDevice}'",
                    f"{base_path}.fromPort",
                )
            )

        to_port = ports_by_device.get((connection.toDevice, connection.toPort))
        if to_port is None:
            errors.append(
                _error(
                    "MISSING_PORT",
                    f"Port '{connection.toPort}' not found on device '{connection.toDevice}'",
                    f"{base_path}.toPort",
                )
            )

        if from_port is not None and from_port.direction != "Output":
            errors.append(
                _error(
                    "INVALID_DIRECTION",
                    f"Port '{connection.fromPort}' on device '{connection.fromDevice}' must be an Output",
                    f"{base_path}.fromPort",
                )
            )

        if to_port is not None and to_port.direction != "Input":
            errors.append(
                _error(
                    "INVALID_DIRECTION",
                    f"Port '{connection.toPort}' on device '{connection.toDevice}' must be an Input",
                    f"{base_path}.toPort",
                )
            )

        if (
            from_port is not None
            and to_port is not None
            and from_port.family is not None
            and to_port.family is not None
            and from_port.family != to_port.family
        ):
            errors.append(
                _error(
                    "FAMILY_MISMATCH",
                    "Connection requires matching port families",
                    base_path,
                )
            )

    ok = not errors
    return ok, errors
