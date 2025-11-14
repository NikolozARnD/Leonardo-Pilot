"""Bill-of-materials engine built on top of the device registry."""

from __future__ import annotations

from typing import Dict, Iterable, List, Tuple

from .device_registry import DeviceRegistry, RegistryDeviceType

# Simple mapping from signal family to cable type. Can be extended/configurable later.
FAMILY_TO_CABLE = {
    "SDI": "sdi-coax",
    "IP": "cat6",
    "AUDIO": "audio-pair",
    "CONTROL": "cat5",
}


def _select_device_type(device: dict, registry: DeviceRegistry) -> Tuple[str, str]:
    """Return (code, name) for the best matching device type."""

    identifiers = [
        device.get("code"),
        device.get("type"),
        device.get("deviceType"),
        device.get("device_type"),
    ]
    dtype: RegistryDeviceType | None = None
    for candidate in identifiers:
        if isinstance(candidate, str):
            dtype = registry.get_device_type(candidate)
            if dtype:
                break
    if dtype is None and isinstance(device.get("role"), str):
        role_candidates = registry.list_device_types(device["role"])
        if role_candidates:
            dtype = sorted(role_candidates, key=lambda item: item.code)[0]
    if dtype:
        return dtype.code, dtype.name
    role = device.get("role")
    fallback_code = str(identifiers[0] or role or device.get("id") or "unknown")
    fallback_name = str(role or identifiers[0] or "Unmapped Device")
    return fallback_code, fallback_name


def _build_device_counts(graph_devices: Iterable[dict], registry: DeviceRegistry) -> List[dict]:
    counts: Dict[str, dict] = {}
    for device in graph_devices or []:
        if not isinstance(device, dict):
            continue
        code, name = _select_device_type(device, registry)
        entry = counts.setdefault(code, {"code": code, "name": name, "qty": 0})
        entry["qty"] += 1
    return sorted(counts.values(), key=lambda item: item["code"])


def _infer_connection_family(connection: dict, ports: Dict[Tuple[str, str], dict]) -> str | None:
    family = connection.get("family")
    if isinstance(family, str) and family:
        return family
    from_port = ports.get((connection.get("fromDevice"), connection.get("fromPort")))
    if isinstance(from_port, dict):
        family = from_port.get("family")
        if isinstance(family, str) and family:
            return family
    to_port = ports.get((connection.get("toDevice"), connection.get("toPort")))
    if isinstance(to_port, dict):
        family = to_port.get("family")
        if isinstance(family, str) and family:
            return family
    return None


def _build_cable_counts(graph: dict) -> List[dict]:
    ports: Dict[Tuple[str, str], dict] = {}
    for device in graph.get("devices", []) or []:
        if not isinstance(device, dict):
            continue
        device_id = device.get("id")
        if not isinstance(device_id, str):
            continue
        for port in device.get("ports", []) or []:
            if isinstance(port, dict) and isinstance(port.get("id"), str):
                ports[(device_id, port["id"])] = port

    counts: Dict[Tuple[str, str], dict] = {}
    for connection in graph.get("connections", []) or []:
        if not isinstance(connection, dict):
            continue
        family = _infer_connection_family(connection, ports)
        if not family:
            continue
        normalized = family.upper()
        cable_type = FAMILY_TO_CABLE.get(normalized, FAMILY_TO_CABLE.get(family, "generic"))
        key = (normalized, cable_type)
        entry = counts.setdefault(key, {"family": normalized, "type": cable_type, "qty": 0})
        entry["qty"] += 1
    return sorted(counts.values(), key=lambda item: (item["family"], item["type"]))


def build_bom(graph: dict, registry: DeviceRegistry) -> dict:
    """Generate a BOM dictionary for a validated graph."""

    devices = _build_device_counts(graph.get("devices", []), registry)
    cables = _build_cable_counts(graph)
    return {"devices": devices, "cables": cables}
