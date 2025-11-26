"""Deterministic rule-based generator for simple graph edits."""

from __future__ import annotations

import json
import re
from copy import deepcopy
from typing import Iterable, Optional

from .device_registry import DeviceRegistry, RegistryDeviceType, get_registry


def _norm_direction(direction: str | None) -> str:
    value = (direction or "").lower()
    if value in {"out", "output"}:
        return "Output"
    return "Input"


def _norm_family(family: str | None) -> str:
    value = (family or "").upper()
    if value in {"SDI", "IP", "AUDIO", "CONTROL"}:
        return value
    return "SDI"


def _normalize_devices(devices: Iterable[dict] | None) -> list[dict]:
    normalized: list[dict] = []
    for raw in devices or []:
        ports_raw = raw.get("ports") if isinstance(raw, dict) else None
        ports: list[dict] = []
        if isinstance(ports_raw, list):
            for idx, port in enumerate(ports_raw, start=1):
                if not isinstance(port, dict):
                    continue
                port_id = str(port.get("id") or port.get("name") or f"Port {idx}")
                ports.append(
                    {
                        "id": port_id,
                        "family": _norm_family(port.get("family") or port.get("type")),
                        "direction": _norm_direction(str(port.get("direction") or port.get("dir") or "Input")),
                        "index": port.get("index") if port.get("index") is not None else idx,
                    }
                )
        device_id = str(raw.get("id") or raw.get("name") or raw.get("type") or "device")
        role = str(raw.get("role") or raw.get("type") or raw.get("name") or "device")
        normalized.append({"id": device_id, "role": role, "ports": ports})
    return normalized


def _normalize_connections(conns: Iterable[dict] | None) -> list[dict]:
    normalized: list[dict] = []
    for conn in conns or []:
        if not isinstance(conn, dict):
            continue
        from_dev = conn.get("fromDevice") or conn.get("from_device")
        to_dev = conn.get("toDevice") or conn.get("to_device")
        from_port = conn.get("fromPort") or conn.get("from_port")
        to_port = conn.get("toPort") or conn.get("to_port")
        if not from_dev and isinstance(conn.get("from"), dict):
            from_dev = conn["from"].get("deviceId") or conn["from"].get("device")
            from_port = from_port or conn["from"].get("portName") or conn["from"].get("port")
        if not to_dev and isinstance(conn.get("to"), dict):
            to_dev = conn["to"].get("deviceId") or conn["to"].get("device")
            to_port = to_port or conn["to"].get("portName") or conn["to"].get("port")

        if not (from_dev and to_dev and from_port and to_port):
            continue
        family = conn.get("family")
        norm_family = _norm_family(family) if family else None
        payload = {
            "fromDevice": str(from_dev),
            "fromPort": str(from_port),
            "toDevice": str(to_dev),
            "toPort": str(to_port),
        }
        if norm_family:
            payload["family"] = norm_family
        normalized.append(payload)
    return normalized


def _base_graph(current: Optional[dict]) -> dict:
    graph = current or {}
    devices = _normalize_devices(graph.get("devices") if isinstance(graph, dict) else None)
    connections = _normalize_connections(graph.get("connections") if isinstance(graph, dict) else None)
    policy = graph.get("policy") if isinstance(graph, dict) else None
    if not isinstance(policy, str) or not policy:
        policy = "mixed-allowed"
    return {"devices": devices, "connections": connections, "policy": policy}


def _next_device_id(prefix: str, existing: set[str]) -> str:
    idx = 1
    while True:
        candidate = f"{prefix}-{idx:03d}"
        if candidate not in existing:
            return candidate
        idx += 1


def _template_for_role(registry: DeviceRegistry, role: str) -> Optional[RegistryDeviceType]:
    preferred_codes = {
        "camera": ["camera_multisdi", "camera_basic"],
        "router": ["router_sdi16"],
        "udx": ["udx_frame"],
        "converter": ["udx_frame"],
        "switch": ["ip_switch"],
        "vmix": ["vmix_ingest"],
    }
    role_lower = role.lower()
    for code in preferred_codes.get(role_lower, []):
        found = registry.get_device_type(code)
        if found:
            return found

    candidates = registry.list_device_types(role=role_lower)
    if candidates:
        return candidates[0]

    for device in registry.list_device_types():
        if device.role and device.role.lower() == role_lower:
            return device
    return None


def _clone_device(template: RegistryDeviceType, new_id: str) -> dict:
    return {
        "id": new_id,
        "role": template.role or template.code,
        "ports": [port.model_dump() for port in template.ports],
    }


_ADD_CAMERA_RE = re.compile(r"\badd\s+(?:(\d+)\s+)?camera(s)?\b", re.IGNORECASE)


def _parse_indices(text: str) -> list[int]:
    numbers = re.findall(r"\d+", text)
    result: list[int] = []
    for n in numbers:
        try:
            result.append(int(n))
        except ValueError:
            continue
    return result


def _device_by_role(devices: Iterable[dict], role: str, occurrence: int = 1) -> Optional[dict]:
    role_lower = role.lower()
    candidates = [d for d in devices if str(d.get("role", "")).lower().startswith(role_lower)]
    if not candidates or occurrence < 1:
        return None
    candidates.sort(key=lambda d: str(d.get("id", "")))
    if occurrence <= len(candidates):
        return candidates[occurrence - 1]
    return None


def _port_by_index(device: dict, *, family: str, direction: str, index: int) -> Optional[str]:
    desired_family = family.lower()
    desired_dir = direction.lower()
    for port in device.get("ports") or []:
        if str(port.get("family", "")).lower() != desired_family:
            continue
        if str(port.get("direction", "")).lower() != desired_dir:
            continue
        if port.get("index") == index:
            return port.get("id")
        # Fallback: infer index from trailing digits if not set
        m = re.search(r"(\d+)$", str(port.get("id", "")))
        if m and int(m.group(1)) == index:
            return port.get("id")
    return None


def _connect_sdi_outputs(
    graph: dict,
    source_role: str,
    source_ports: list[int],
    target_role: str,
    target_ports: list[int],
    source_occurrence: int = 1,
    target_occurrence: int = 1,
) -> Optional[dict]:
    if len(source_ports) != len(target_ports):
        return None

    source = _device_by_role(graph.get("devices", []), source_role, source_occurrence)
    target = _device_by_role(graph.get("devices", []), target_role, target_occurrence)
    if not source or not target:
        return None

    new_connections = []
    for sp, tp in zip(source_ports, target_ports):
        from_port = _port_by_index(source, family="SDI", direction="Output", index=sp)
        to_port = _port_by_index(target, family="SDI", direction="Input", index=tp)
        if not from_port or not to_port:
            return None
        new_connections.append(
            {
                "fromDevice": source.get("id"),
                "fromPort": from_port,
                "toDevice": target.get("id"),
                "toPort": to_port,
                "family": "SDI",
            }
        )

    updated = deepcopy(graph)
    updated.setdefault("connections", [])
    updated["connections"].extend(new_connections)
    return updated


_CONNECT_RE = re.compile(
    r"connect\s+(camera)(?:\s+(\d+))?.*?sdi\s+outputs?\s+([\d\s,and]+)\s+to\s+(udx|converter|router)(?:\s+(\d+))?.*?(?:inputs?)?\s+([\d\s,and]+)",
    re.IGNORECASE,
)


def apply_rule_based_generation(req) -> Optional[dict]:
    """Return a generated graph when a simple rule is matched."""

    instruction = (req.instruction or "").strip()
    if not instruction:
        return None

    registry = get_registry()
    graph = _base_graph(req.context.currentGraph if req.context else None)

    add_match = _ADD_CAMERA_RE.search(instruction)
    if add_match:
        count = int(add_match.group(1) or 1)
        template = _template_for_role(registry, "camera")
        if not template:
            return graph

        existing_ids = {str(d.get("id")) for d in graph.get("devices", [])}
        next_graph = deepcopy(graph)
        for _ in range(count):
            new_id = _next_device_id("cam", existing_ids)
            existing_ids.add(new_id)
            next_graph["devices"].append(_clone_device(template, new_id))
        return next_graph

    connect_match = _CONNECT_RE.search(instruction)
    if connect_match:
        src_role = connect_match.group(1)
        src_ports_raw = connect_match.group(3) or ""
        tgt_role = connect_match.group(4)
        tgt_ports_raw = connect_match.group(6) or ""
        src_ports = _parse_indices(src_ports_raw)
        tgt_ports = _parse_indices(tgt_ports_raw)
        src_occurrence = int(connect_match.group(2) or 1)
        tgt_occurrence = int(connect_match.group(5) or 1)
        updated = _connect_sdi_outputs(
            graph, src_role, src_ports, tgt_role, tgt_ports, src_occurrence, tgt_occurrence
        )
        if updated is not None:
            return updated

    return None


def run_rule_based_cli(instruction: str, current_graph: Optional[dict]) -> str:
    """Small helper used by the Test.py stub."""

    class _Req:
        def __init__(self, instruction: str, graph: Optional[dict]):
            self.instruction = instruction
            self.context = type("ctx", (), {"currentGraph": graph})

    graph = apply_rule_based_generation(_Req(instruction, current_graph))
    if graph is None:
        graph = _base_graph(current_graph)
    return json.dumps(graph)

