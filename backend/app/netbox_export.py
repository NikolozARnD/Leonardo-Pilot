from __future__ import annotations

import logging
import re
from typing import Any, Dict, Iterable, List, Literal, Optional, Protocol, Tuple

from fastapi import HTTPException
from pydantic import BaseModel

from .graph_engine import Graph

logger = logging.getLogger("leonardo.netbox.export")


DEFAULT_INTERFACE_TYPES: Dict[str, str] = {
    "CONTROL": "virtual",
    "IP": "1000base-t",
    "AUDIO": "virtual",
    "SDI": "other",
}
CONNECTOR_REAR_TOKENS = {"bnc", "xlr", "aes", "sdi", "ref", "genlock"}
REAR_NAME_PATTERN = re.compile(r"\b(sdi|aes|xlr|bnc|ref|genlock)\b", re.IGNORECASE)
INTERFACE_NAME_PATTERN = re.compile(r"\b(eth|mgmt|bond|vlan)\b", re.IGNORECASE)


class PlannedDevice(BaseModel):
    name: str
    role: Optional[str]
    device_type: Optional[str]
    site: str
    location: Optional[str] = None
    source_graph_id: str
    exists: bool = False
    conflicts: List[str] = []


class PlannedPort(BaseModel):
    device_name: str
    name: str
    family: Optional[str] = None
    kind: Optional[str] = None  # Leonardo signal kind (video/audio/sync/etc.)
    type: Optional[str] = None
    direction: Optional[str] = None
    netbox_object_type: Optional[str] = None
    netbox_object_id: Optional[int] = None
    source: Optional[str] = None
    description: Optional[str] = None
    label: Optional[str] = None
    exists: bool = False
    conflicts: List[str] = []


class PlannedCable(BaseModel):
    key: str
    label: Optional[str]
    a_device: str
    a_port: str
    b_device: str
    b_port: str
    family: Optional[str] = None
    a_family: Literal["interface", "rear", "front"] = "interface"
    b_family: Literal["interface", "rear", "front"] = "interface"
    comments: Optional[str] = None
    exists: bool = False
    conflicts: List[str] = []


class ExportPlan(BaseModel):
    site: str
    location: Optional[str]
    devices: List[PlannedDevice]
    ports: List[PlannedPort]
    cables: List[PlannedCable]
    conflicts: List[str] = []


class NetBoxAdapter(Protocol):
    async def get_site(self, key: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_location(self, site_id: int, key: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_device(self, name: str, site: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        ...

    async def get_interface(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_rear_port(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_front_port(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_cable_by_label(self, label: str) -> Optional[Dict[str, Any]]:
        ...

    async def get_cable(self, cable_id: int) -> Optional[Dict[str, Any]]:
        ...

    async def list_cables(self, site_id: int, location_name: Optional[str]) -> List[Dict[str, Any]]:
        ...


def _render_device_name(template: Optional[str], index: int, graph_id: str) -> str:
    if not template:
        # Last resort: stable readable name; do NOT leak UUIDs into payload
        return f"device-{index + 1:02d}"
    context = {
        "index": index + 1,
        "id": graph_id,
        "graph_id": graph_id,
    }
    try:
        return template.format(**context)
    except Exception:  # pragma: no cover - defensive fallback
        try:
            return template.format(index=index + 1)
        except Exception:
            logger.warning(
                "Failed to render naming template", extra={"template": template, "graph_id": graph_id}
            )
            return f"device-{index + 1:02d}"


def _looks_like_uuid(value: Optional[str]) -> bool:
    if not value:
        return False
    return bool(re.match(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$", value))


def _normalize_str(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _norm_text(value: Any) -> str:
    return (str(value).strip() if value is not None else "")


def _norm_end(device: str, port: str) -> str:
    return f"{_norm_text(device).lower()}::{_norm_text(port).lower()}"


def _norm_pair(a_device: str, a_port: str, b_device: str, b_port: str) -> str:
    x = _norm_end(a_device, a_port)
    y = _norm_end(b_device, b_port)
    return f"{x}--{y}" if x <= y else f"{y}--{x}"


def _labels_equal(a: Any, b: Any) -> bool:
    aa = _norm_text(a)
    bb = _norm_text(b)
    return aa == bb


def _device_type_matches(existing_device_type: Dict[str, Any], planned: Optional[str]) -> bool:
    planned_norm = _normalize_str(planned)
    if not planned_norm:
        return True  # if no planned device_type, don't conflict
    planned_l = planned_norm.lower()

    slug = _normalize_str(existing_device_type.get("slug"))
    model = _normalize_str(existing_device_type.get("model"))
    name = _normalize_str(existing_device_type.get("name"))

    for candidate in (slug, model, name):
        if candidate and candidate.lower() == planned_l:
            return True
    return False


def _extract_label(connection: Dict[str, Any]) -> Optional[str]:
    label = connection.get("label")
    if label is None:
        return None
    return str(label).strip() or None


def _normalize_cable_family(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip().lower()
    if not text:
        return None
    if text in ("rear", "rear_port", "rear-port", "rearport"):
        return "rear"
    if text in ("front", "front_port", "front-port", "frontport"):
        return "front"
    if text in ("interface", "iface", "if"):
        return "interface"
    return None


LEONARDO_SIGNAL_KINDS = {"video", "audio", "sync", "communication", "ip", "fiber", "control", "power"}


def _normalize_netbox_port_family(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip().lower()
    if not text:
        return None
    if text in ("rear", "rear_port", "rear-port", "rearport"):
        return "rear_port"
    if text in ("front", "front_port", "front-port", "frontport"):
        return "front_port"
    if text in ("interface", "iface", "if"):
        return "interface"
    # Leonardo signal kinds are all stored as interfaces
    if text in LEONARDO_SIGNAL_KINDS:
        return "interface"
    return None


def _normalize_interface_type(explicit: Optional[str], port_family_hint: Optional[str]) -> Optional[str]:
    if explicit:
        normalized = str(explicit).strip().lower()
        if normalized in CONNECTOR_REAR_TOKENS:
            return "other"
        return normalized
    if port_family_hint:
        return DEFAULT_INTERFACE_TYPES.get(port_family_hint.upper())
    return None


def _has_speed_fields(raw_port: Dict[str, Any]) -> bool:
    for key in ("speed", "speed_in", "speed_out", "speedIn", "speedOut", "speed_in_mbps", "speed_out_mbps"):
        value = raw_port.get(key)
        if isinstance(value, (int, float)) and value > 0:
            return True
    return False


def _infer_family_fallback(raw_port: Dict[str, Any]) -> Optional[str]:
    name = _normalize_str(raw_port.get("name")) or _normalize_str(raw_port.get("label")) or ""
    port_type = _normalize_str(raw_port.get("type") or raw_port.get("connector")) or ""
    has_rear_ref = any(
        _normalize_str(raw_port.get(key))
        for key in ("rear_port", "rearPort", "rear_port_name", "rearPortName", "rear_port_id", "rearPortId")
    )

    if INTERFACE_NAME_PATTERN.search(name) or _has_speed_fields(raw_port):
        return "interface"
    if port_type.lower() in CONNECTOR_REAR_TOKENS or REAR_NAME_PATTERN.search(name):
        return "front_port" if has_rear_ref else "rear_port"
    return None


def _extract_patch_panel_pick(
    pick: Optional[Dict[str, Any]], mapping: Optional[Dict[str, Any]] = None
) -> Optional[Dict[str, Any]]:
    if not isinstance(pick, dict):
        return None
    row = pick.get("row")
    if row not in ("A", "B"):
        row = None
    index = pick.get("index") or pick.get("port")
    port_id = pick.get("netboxPortId") or pick.get("netbox_port_id")
    port_name = pick.get("netboxPortName") or pick.get("netbox_port_name")

    if mapping and isinstance(mapping, dict):
        row_map = mapping.get(row) if row else None
        if isinstance(row_map, list):
            if port_id is None and isinstance(index, int) and index > 0:
                entry = row_map[index - 1] if index - 1 < len(row_map) else None
                if isinstance(entry, dict):
                    port_id = entry.get("netboxPortId") or entry.get("netbox_port_id") or port_id
                    port_name = entry.get("netboxPortName") or entry.get("netbox_port_name") or port_name
            if port_id is not None and not port_name:
                for entry in row_map:
                    if isinstance(entry, dict) and entry.get("netboxPortId") == port_id:
                        port_name = entry.get("netboxPortName") or entry.get("netbox_port_name")
                        break

    return {
        "row": row,
        "index": index,
        "netboxPortId": port_id,
        "netboxPortName": port_name,
    }


def _infer_family_from_port_family(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    family = str(value).strip().upper()
    if family == "SDI":
        return "rear"
    if family in ("IP", "AUDIO", "CONTROL"):
        return "interface"
    return None


def _extract_endpoint_payload(raw_connection: Dict[str, Any], endpoint: str) -> Optional[Dict[str, Any]]:
    if endpoint in raw_connection and isinstance(raw_connection.get(endpoint), dict):
        return raw_connection.get(endpoint)  # type: ignore[return-value]
    fallback_key = "a" if endpoint == "from" else "b"
    if fallback_key in raw_connection and isinstance(raw_connection.get(fallback_key), dict):
        return raw_connection.get(fallback_key)  # type: ignore[return-value]
    return None


def _extract_endpoint_family(raw_connection: Dict[str, Any], endpoint: str) -> Optional[str]:
    payload = _extract_endpoint_payload(raw_connection, endpoint)
    if payload:
        for key in ("nbFamily", "portFamily", "portKind", "family"):
            normalized = _normalize_cable_family(payload.get(key))
            if normalized:
                return normalized
    for key in (
        f"{endpoint}Family",
        f"{endpoint}_family",
        f"{endpoint}PortFamily",
        f"{endpoint}PortKind",
        f"{endpoint}NbFamily",
    ):
        normalized = _normalize_cable_family(raw_connection.get(key))
        if normalized:
            return normalized
    return None


def _infer_termination_family(
    raw_connection: Dict[str, Any],
    endpoint: str,
    fallback_family: Optional[str],
) -> Literal["interface", "rear", "front"]:
    # Prefer explicit family hints, otherwise infer from port family (e.g. SDI -> rear). Defaults to interface.
    explicit = _extract_endpoint_family(raw_connection, endpoint)
    if explicit:
        return explicit  # type: ignore[return-value]
    inferred = _infer_family_from_port_family(fallback_family or raw_connection.get("family"))
    if inferred:
        return inferred  # type: ignore[return-value]
    return "interface"


def _build_cable_comments(
    *,
    label: Optional[str],
    a_device: str,
    a_port: str,
    b_device: str,
    b_port: str,
    graph_id: Optional[str],
) -> str:
    base = f"{a_device}:{a_port} -> {b_device}:{b_port}"
    if graph_id:
        base = f"{base} (graphId={graph_id})"
    if label:
        return f"Label: {label}. {base}"
    return base


def _append_conflict(target: List[str], message: str) -> None:
    if message not in target:
        target.append(message)


def _record_port(
    lookup: Dict[Tuple[str, str, str], Optional[Dict[str, Any]]],
    device: str,
    port: str,
    family: str,
    data: Optional[Dict[str, Any]],
) -> None:
    lookup[(device, port, family)] = data


def getCableTerminationKey(device: str, port: str, family: Optional[str]) -> str:
    device_key = (_normalize_str(device) or "").strip()
    port_key = (_normalize_str(port) or "").strip()
    family_key = (_normalize_str(family) or "").strip()
    return f"{device_key}::{port_key}::{family_key}"


def getCanonicalCableKey(
    *,
    label: Optional[str],
    a_device: str,
    a_port: str,
    a_family: Optional[str],
    b_device: str,
    b_port: str,
    b_family: Optional[str],
) -> str:
    if label:
        return label
    termination_a = getCableTerminationKey(a_device, a_port, a_family)
    termination_b = getCableTerminationKey(b_device, b_port, b_family)
    ordered = sorted([termination_a, termination_b])
    return f"{ordered[0]}<->{ordered[1]}"


def _cable_key(
    *,
    label: Optional[str],
    a_device: str,
    a_port: str,
    a_family: str,
    b_device: str,
    b_port: str,
    b_family: str,
) -> str:
    # Use endpoint-invariant keys to keep comparisons stable even if A/B are swapped.
    return getCanonicalCableKey(
        label=label,
        a_device=a_device,
        a_port=a_port,
        a_family=a_family,
        b_device=b_device,
        b_port=b_port,
        b_family=b_family,
    )


def _normalize_endpoint(device: str, port: str, family: str) -> Tuple[str, str, str]:
    return (
        (_normalize_str(device) or "").lower(),
        (_normalize_str(port) or "").lower(),
        (family or "").lower(),
    )


def _extract_device_port_from_payload(payload: Any) -> Tuple[Optional[str], Optional[str]]:
    if not isinstance(payload, dict):
        return None, None
    device_payload = payload.get("device") or payload.get("device_name") or payload.get("deviceName")
    if isinstance(device_payload, dict):
        device_name = _normalize_str(device_payload.get("name") or device_payload.get("slug"))
    else:
        device_name = _normalize_str(device_payload)
    port_name = _normalize_str(payload.get("name") or payload.get("label"))
    return device_name, port_name


def _infer_family_from_object_type(value: Any) -> Optional[str]:
    if isinstance(value, dict):
        value = value.get("value") or value.get("slug") or value.get("name")
    normalized = _normalize_cable_family(value)
    if normalized:
        return normalized
    if isinstance(value, str):
        lowered = value.lower()
        if "rear" in lowered:
            return "rear"
        if "front" in lowered:
            return "front"
        if "interface" in lowered:
            return "interface"
    return None


def _extract_termination_identity(termination: Any) -> Optional[Tuple[str, str, str]]:
    if not isinstance(termination, dict):
        return None

    for key, family in (("rear_port", "rear"), ("front_port", "front")):
        port_payload = termination.get(key)
        device_name, port_name = _extract_device_port_from_payload(port_payload)
        if device_name and port_name:
            return device_name, port_name, family

    device_name, port_name = _extract_device_port_from_payload(termination)
    if device_name and port_name:
        family = (
            _infer_family_from_object_type(
                termination.get("object_type") or termination.get("termination_type") or termination.get("type")
            )
            or "interface"
        )
        return device_name, port_name, family
    return None


def _extract_cable_endpoints(cable: Optional[Dict[str, Any]]) -> List[Tuple[str, str, str]]:
    if not cable:
        return []
    endpoints: List[Tuple[str, str, str]] = []
    for key in ("termination_a", "termination_b", "a_terminations", "b_terminations", "terminations"):
        value = cable.get(key)
        if isinstance(value, dict):
            value = [value]
        if not isinstance(value, list):
            continue
        for item in value:
            identity = _extract_termination_identity(item)
            if identity and identity not in endpoints:
                endpoints.append(identity)
    return endpoints


def _cable_matches_endpoints(
    cable: Optional[Dict[str, Any]],
    endpoint_a: Tuple[str, str, str],
    endpoint_b: Tuple[str, str, str],
) -> bool:
    endpoints = _extract_cable_endpoints(cable)
    if len(endpoints) < 2:
        return False
    normalized = {_normalize_endpoint(*endpoint) for endpoint in endpoints}
    return _normalize_endpoint(*endpoint_a) in normalized and _normalize_endpoint(*endpoint_b) in normalized


def _cable_peer_description(
    cable: Optional[Dict[str, Any]],
    endpoint: Tuple[str, str, str],
) -> str:
    endpoints = _extract_cable_endpoints(cable)
    endpoint_key = _normalize_endpoint(*endpoint)
    for item in endpoints:
        if _normalize_endpoint(*item) != endpoint_key:
            return f"{item[0]}:{item[1]} ({item[2]})"
    return "unknown endpoint"


async def build_export_plan(graph: Dict[str, Any], config: Dict[str, Any], nb_client: NetBoxAdapter) -> ExportPlan:
    site_key = _normalize_str(config.get("site"))
    if not site_key:
        raise HTTPException(status_code=400, detail="config.site is required")

    site_obj = await nb_client.get_site(site_key)
    if not site_obj:
        raise HTTPException(status_code=404, detail=f"Site not found: {site_key}")

    location_name = _normalize_str(config.get("location"))
    location_obj = None
    plan_conflicts: List[str] = []
    if location_name:
        try:
            location_obj = await nb_client.get_location(site_obj.get("id"), location_name)
        except HTTPException:
            raise
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning("Failed to resolve location", exc_info=exc)
            location_obj = None
        if location_obj is None:
            plan_conflicts.append(f"Location not found: {location_name}")

    naming_template = _normalize_str(config.get("namingTemplate"))
    role_default = _normalize_str(config.get("roleDefault"))

    graph_model = Graph.parse_obj(graph)
    raw_devices: List[Any] = graph.get("devices") or []
    raw_connections: List[Any] = graph.get("connections") or []

    planned_devices: List[PlannedDevice] = []
    planned_ports: List[PlannedPort] = []
    planned_cables: List[PlannedCable] = []

    device_name_map: Dict[str, str] = {}
    port_id_map: Dict[Tuple[str, str], str] = {}
    port_lookup: Dict[Tuple[str, str, str], Optional[Dict[str, Any]]] = {}
    cable_cache: Dict[int, Optional[Dict[str, Any]]] = {}
    existing_cables_by_pair: Dict[str, Dict[str, Any]] = {}
    patch_panel_port_cache: Dict[Tuple[str, str], Tuple[str, Optional[Dict[str, Any]]]] = {}

    for idx, device in enumerate(graph_model.devices):
        raw_device = raw_devices[idx] if idx < len(raw_devices) and isinstance(raw_devices[idx], dict) else {}
        ui_name = _normalize_str(
            raw_device.get("name")
            or raw_device.get("ui_name")
            or raw_device.get("display_name")
            or raw_device.get("uiName")
            or raw_device.get("displayName")
        )
        device_name = _normalize_str(ui_name) if ui_name else _render_device_name(naming_template, idx, device.id)
        role = _normalize_str(raw_device.get("role") or device.role or role_default)
        device_type = _normalize_str(
            raw_device.get("device_type")
            or raw_device.get("deviceType")
            or (raw_device.get("netbox") or {}).get("device_type")
        )

        planned_device = PlannedDevice(
            name=device_name,
            role=role,
            device_type=device_type,
            site=site_obj.get("slug") or site_obj.get("name") or site_key,
            location=location_name,
            source_graph_id=device.id,
        )

        try:
            existing_device = await nb_client.get_device(device_name, site_obj)
        except HTTPException:
            raise
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning("Failed to fetch device from NetBox", exc_info=exc)
            existing_device = None

        if existing_device:
            planned_device.exists = True
            existing_role = existing_device.get("role") or {}
            existing_role_value = _normalize_str(existing_role.get("slug") or existing_role.get("name"))
            if role and existing_role_value and existing_role_value != role.lower():
                _append_conflict(
                    planned_device.conflicts,
                    f"Existing device role '{existing_role_value}' differs from planned role '{role}'",
                )
            existing_device_type = existing_device.get("device_type") or {}
            if device_type and existing_device_type and not _device_type_matches(existing_device_type, device_type):
                existing_device_type_value = _normalize_str(
                    existing_device_type.get("slug") or existing_device_type.get("model")
                )
                _append_conflict(
                    planned_device.conflicts,
                    f"Existing device type '{existing_device_type_value}' differs from planned device type '{device_type}'",
                )

            existing_site = existing_device.get("site") or {}
            expected_site_id = site_obj.get("id")
            if expected_site_id and existing_site.get("id") and existing_site.get("id") != expected_site_id:
                _append_conflict(
                    planned_device.conflicts,
                    f"Device already assigned to site '{existing_site.get('slug') or existing_site.get('name')}'",
                )

            if location_obj:
                existing_location = existing_device.get("location") or {}
                if existing_location and existing_location.get("id") != location_obj.get("id"):
                    expected_loc = location_obj.get("name") or location_obj.get("slug") or location_name
                    current_loc = existing_location.get("name") or existing_location.get("slug") or "unknown"
                    _append_conflict(
                        planned_device.conflicts,
                        f"Device location '{current_loc}' differs from planned '{expected_loc}'",
                    )

        planned_devices.append(planned_device)
        device_name_map[device.id] = device_name

        raw_port_list = raw_device.get("ports") if isinstance(raw_device.get("ports"), list) else []

        if raw_port_list:
            for port_index, raw_port in enumerate(raw_port_list):
                if not isinstance(raw_port, dict):
                    continue
                kind_raw = _normalize_str(
                    raw_port.get("kind")
                    or raw_port.get("netboxObjectType")
                    or raw_port.get("netbox_object_type")
                )
                explicit_family = _normalize_netbox_port_family(
                    raw_port.get("family") or raw_port.get("nb_family") or raw_port.get("nbFamily")
                )
                kind_family = _normalize_netbox_port_family(kind_raw)
                resolved_family = explicit_family or kind_family or _infer_family_fallback(raw_port) or "interface"
                nb_family = _normalize_cable_family(resolved_family) or "interface"
                direction = (raw_port.get("direction") or "").upper() if raw_port.get("direction") else None
                if not direction:
                    inferred_desc = _normalize_str(raw_port.get("description")) or ""
                    if "dir=out" in inferred_desc:
                        direction = "OUT"
                    elif "dir=in" in inferred_desc:
                        direction = "IN"
                port_model = device.ports[port_index] if port_index < len(device.ports) else None
                port_name_candidates = (
                    _normalize_str(raw_port.get("name")),
                    _normalize_str(raw_port.get("label")),
                    _normalize_str(getattr(port_model, "name", None)),
                    _normalize_str(getattr(port_model, "label", None)),
                )
                name = None
                for candidate in port_name_candidates:
                    if candidate and not _looks_like_uuid(candidate):
                        name = candidate
                        break
                if not name:
                    name = f"port-{port_index + 1}"
                port_type = _normalize_str(raw_port.get("type") or raw_port.get("interface_type"))
                port_family_hint = _normalize_str(raw_port.get("family"))
                if _normalize_netbox_port_family(port_family_hint):
                    port_family_hint = None
                resolved_type = (
                    _normalize_interface_type(port_type, port_family_hint)
                    if resolved_family == "interface"
                    else port_type
                )

                # Resolve Leonardo signal kind from raw port data
                raw_signal_kind = _normalize_str(raw_port.get("kind") or raw_port.get("signalKind"))
                signal_kind = raw_signal_kind if raw_signal_kind in LEONARDO_SIGNAL_KINDS else None

                planned_port = PlannedPort(
                    device_name=device_name,
                    name=name,
                    family=resolved_family,
                    kind=signal_kind,
                    type=resolved_type,
                    direction=direction,
                    netbox_object_type=resolved_family,
                    netbox_object_id=raw_port.get("netboxTemplateId") or raw_port.get("netbox_object_id") or raw_port.get("netboxObjectId"),
                    source=_normalize_str(raw_port.get("source")),
                    description=raw_port.get("description"),
                    label=raw_port.get("label"),
                )

                port_graph_id = _normalize_str(getattr(port_model, "id", None))
                raw_port_id = _normalize_str(raw_port.get("id"))
                if port_graph_id:
                    port_id_map[(device.id, port_graph_id)] = name
                if raw_port_id:
                    port_id_map[(device.id, raw_port_id)] = name

                if existing_device and resolved_family == "interface":
                    try:
                        existing_interface = await nb_client.get_interface(existing_device["id"], name)
                    except HTTPException:
                        raise
                    except Exception as exc:  # pragma: no cover - defensive
                        logger.warning("Failed to fetch interface", exc_info=exc)
                        existing_interface = None

                    if existing_interface:
                        planned_port.exists = True
                        interface_type = _normalize_str(existing_interface.get("type"))
                        compare_type = _normalize_str(resolved_type) or port_type
                        if compare_type and interface_type and interface_type != compare_type.lower():
                            _append_conflict(
                                planned_port.conflicts,
                                f"Interface type '{interface_type}' differs from planned '{compare_type}'",
                            )
                    _record_port(port_lookup, device_name, name, "interface", existing_interface)
                else:
                    if existing_device and resolved_family == "rear_port":
                        try:
                            existing_port = await nb_client.get_rear_port(existing_device["id"], name)
                        except HTTPException:
                            raise
                        except Exception as exc:  # pragma: no cover - defensive
                            logger.warning("Failed to fetch rear port", exc_info=exc)
                            existing_port = None
                        if existing_port:
                            planned_port.exists = True
                        _record_port(port_lookup, device_name, name, "rear", existing_port)
                    elif existing_device and resolved_family == "front_port":
                        try:
                            existing_port = await nb_client.get_front_port(existing_device["id"], name)
                        except HTTPException:
                            raise
                        except Exception as exc:  # pragma: no cover - defensive
                            logger.warning("Failed to fetch front port", exc_info=exc)
                            existing_port = None
                        if existing_port:
                            planned_port.exists = True
                        _record_port(port_lookup, device_name, name, "front", existing_port)
                    else:
                        _record_port(port_lookup, device_name, name, nb_family, None)

                planned_ports.append(planned_port)
        else:
            for port_index, port in enumerate(device.ports):
                raw_port: Dict[str, Any] = {}
                if port_index < len(raw_port_list) and isinstance(raw_port_list[port_index], dict):
                    raw_port = raw_port_list[port_index]

                port_type = _normalize_interface_type(
                    _normalize_str(raw_port.get("type") or raw_port.get("interface_type")),
                    _normalize_str(port.family),
                )
                port_name_candidates = (
                    _normalize_str(getattr(port, "name", None)),
                    _normalize_str(getattr(port, "label", None)),
                )
                name = None
                for candidate in port_name_candidates:
                    if candidate and not _looks_like_uuid(candidate):
                        name = candidate
                        break
                if not name:
                    port_family = _normalize_str(port.family) or "port"
                    name = f"{port_family}-{port_index + 1:02d}"
                planned_port = PlannedPort(
                    device_name=device_name,
                    name=name,
                    family=port.family,
                    type=port_type,
                )

                port_graph_id = _normalize_str(getattr(port, "id", None))
                if port_graph_id:
                    port_id_map[(device.id, port_graph_id)] = name

                if existing_device:
                    try:
                        existing_interface = await nb_client.get_interface(existing_device["id"], name)
                    except HTTPException:
                        raise
                    except Exception as exc:  # pragma: no cover - defensive
                        logger.warning("Failed to fetch interface", exc_info=exc)
                        existing_interface = None

                    if existing_interface:
                        planned_port.exists = True
                        interface_type = _normalize_str(existing_interface.get("type"))
                        if port_type and interface_type and interface_type != port_type.lower():
                            _append_conflict(
                                planned_port.conflicts,
                                f"Interface type '{interface_type}' differs from planned '{port_type}'",
                            )
                    _record_port(port_lookup, device_name, name, "interface", existing_interface)
                else:
                    _record_port(port_lookup, device_name, name, "interface", None)

                planned_ports.append(planned_port)

    try:
        existing_cables = await nb_client.list_cables(site_obj.get("id"), location_name)
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("Failed to list existing cables", exc_info=exc)
        existing_cables = []

    for cable in existing_cables:
        pair_key = _norm_pair(cable.get("a_device"), cable.get("a_port"), cable.get("b_device"), cable.get("b_port"))
        if pair_key not in existing_cables_by_pair:
            existing_cables_by_pair[pair_key] = cable
            continue
        existing_label = _norm_text(existing_cables_by_pair[pair_key].get("label"))
        candidate_label = _norm_text(cable.get("label"))
        if not existing_label and candidate_label:
            existing_cables_by_pair[pair_key] = cable

    async def _resolve_patch_panel_port(
        device_name: str, port_name: str
    ) -> Tuple[str, Optional[Dict[str, Any]]]:
        cache_key = (device_name, port_name)
        if cache_key in patch_panel_port_cache:
            return patch_panel_port_cache[cache_key]
        device_obj = await nb_client.get_device(device_name, site_obj)
        if not device_obj or not device_obj.get("id"):
            patch_panel_port_cache[cache_key] = ("interface", None)
            return patch_panel_port_cache[cache_key]
        device_id = device_obj["id"]
        port_obj = await nb_client.get_interface(device_id, port_name)
        if port_obj:
            patch_panel_port_cache[cache_key] = ("interface", port_obj)
            return patch_panel_port_cache[cache_key]
        port_obj = await nb_client.get_rear_port(device_id, port_name)
        if port_obj:
            patch_panel_port_cache[cache_key] = ("rear", port_obj)
            return patch_panel_port_cache[cache_key]
        port_obj = await nb_client.get_front_port(device_id, port_name)
        if port_obj:
            patch_panel_port_cache[cache_key] = ("front", port_obj)
            return patch_panel_port_cache[cache_key]
        patch_panel_port_cache[cache_key] = ("interface", None)
        return patch_panel_port_cache[cache_key]

    for idx, connection in enumerate(graph_model.connections):
        raw_connection = (
            raw_connections[idx] if idx < len(raw_connections) and isinstance(raw_connections[idx], dict) else {}
        )
        label = _extract_label(raw_connection)
        a_device_name = device_name_map.get(connection.fromDevice)
        b_device_name = device_name_map.get(connection.toDevice)
        if not a_device_name or not b_device_name:
            plan_conflicts.append(
                f"Connection references unknown devices: {connection.fromDevice} -> {connection.toDevice}"
            )
            continue

        from_port_raw = _normalize_str(connection.fromPort)
        to_port_raw = _normalize_str(connection.toPort)

        if from_port_raw and _looks_like_uuid(from_port_raw):
            a_port_name = port_id_map.get((connection.fromDevice, from_port_raw))
        else:
            a_port_name = from_port_raw
        if not a_port_name:
            a_port_name = from_port_raw if from_port_raw and not _looks_like_uuid(from_port_raw) else "unknown-port"

        if to_port_raw and _looks_like_uuid(to_port_raw):
            b_port_name = port_id_map.get((connection.toDevice, to_port_raw))
        else:
            b_port_name = to_port_raw
        if not b_port_name:
            b_port_name = to_port_raw if to_port_raw and not _looks_like_uuid(to_port_raw) else "unknown-port"

        patch_panel = raw_connection.get("patchPanel") if isinstance(raw_connection, dict) else None
        if isinstance(patch_panel, dict) and patch_panel.get("enabled"):
            pp_device_name = _normalize_str(
                patch_panel.get("ppNetboxDeviceName") or patch_panel.get("netboxDeviceName")
            )
            mapping = patch_panel.get("mapping") if isinstance(patch_panel.get("mapping"), dict) else None
            in_pick = _extract_patch_panel_pick(
                patch_panel.get("in") if isinstance(patch_panel.get("in"), dict) else None,
                mapping,
            )
            out_pick = _extract_patch_panel_pick(
                patch_panel.get("out") if isinstance(patch_panel.get("out"), dict) else None,
                mapping,
            )
            pp_in_name = _normalize_str((in_pick or {}).get("netboxPortName"))
            pp_out_name = _normalize_str((out_pick or {}).get("netboxPortName"))
            if pp_device_name and pp_in_name and pp_out_name:
                a_family = _infer_termination_family(raw_connection, "from", connection.family)
                b_family = _infer_termination_family(raw_connection, "to", connection.family)
                pp_in_family, pp_in_port_obj = await _resolve_patch_panel_port(pp_device_name, pp_in_name)
                pp_out_family, pp_out_port_obj = await _resolve_patch_panel_port(pp_device_name, pp_out_name)

                _record_port(port_lookup, pp_device_name, pp_in_name, pp_in_family, pp_in_port_obj)
                _record_port(port_lookup, pp_device_name, pp_out_name, pp_out_family, pp_out_port_obj)

                graph_id = _normalize_str(raw_connection.get("id") or raw_connection.get("graphId"))
                comments_in = _build_cable_comments(
                    label=label,
                    a_device=a_device_name,
                    a_port=a_port_name,
                    b_device=pp_device_name,
                    b_port=pp_in_name,
                    graph_id=graph_id,
                )
                planned_cables.append(
                    PlannedCable(
                        key=_cable_key(
                            label=label,
                            a_device=a_device_name,
                            a_port=a_port_name,
                            a_family=a_family,
                            b_device=pp_device_name,
                            b_port=pp_in_name,
                            b_family=pp_in_family,
                        ),
                        label=label,
                        a_device=a_device_name,
                        a_port=a_port_name,
                        b_device=pp_device_name,
                        b_port=pp_in_name,
                        family=connection.family,
                        a_family=a_family,
                        b_family=pp_in_family,
                        comments=comments_in,
                    )
                )
                comments_out = _build_cable_comments(
                    label=label,
                    a_device=pp_device_name,
                    a_port=pp_out_name,
                    b_device=b_device_name,
                    b_port=b_port_name,
                    graph_id=graph_id,
                )
                planned_cables.append(
                    PlannedCable(
                        key=_cable_key(
                            label=label,
                            a_device=pp_device_name,
                            a_port=pp_out_name,
                            a_family=pp_out_family,
                            b_device=b_device_name,
                            b_port=b_port_name,
                            b_family=b_family,
                        ),
                        label=label,
                        a_device=pp_device_name,
                        a_port=pp_out_name,
                        b_device=b_device_name,
                        b_port=b_port_name,
                        family=connection.family,
                        a_family=pp_out_family,
                        b_family=b_family,
                        comments=comments_out,
                    )
                )
                continue
            if patch_panel.get("enabled"):
                plan_conflicts.append(
                    "Patch panel insertion missing device or port mapping for connection "
                    f"{connection.fromDevice} -> {connection.toDevice}"
                )

        a_family = _infer_termination_family(raw_connection, "from", connection.family)
        b_family = _infer_termination_family(raw_connection, "to", connection.family)
        graph_id = _normalize_str(raw_connection.get("id") or raw_connection.get("graphId"))
        comments = _build_cable_comments(
            label=label,
            a_device=a_device_name,
            a_port=a_port_name,
            b_device=b_device_name,
            b_port=b_port_name,
            graph_id=graph_id,
        )

        planned_cable = PlannedCable(
            key=_cable_key(
                label=label,
                a_device=a_device_name,
                a_port=a_port_name,
                a_family=a_family,
                b_device=b_device_name,
                b_port=b_port_name,
                b_family=b_family,
            ),
            label=label,
            a_device=a_device_name,
            a_port=a_port_name,
            b_device=b_device_name,
            b_port=b_port_name,
            family=connection.family,
            a_family=a_family,
            b_family=b_family,
            comments=comments,
        )

        planned_pair = _norm_pair(a_device_name, a_port_name, b_device_name, b_port_name)
        existing_pair_cable = existing_cables_by_pair.get(planned_pair)
        if existing_pair_cable:
            planned_cable.exists = True
            planned_cable.conflicts = []
            logger.info(
                "Reusing existing NetBox cable %s for planned %s",
                existing_pair_cable.get("id"),
                planned_pair,
            )
            planned_cables.append(planned_cable)
            continue

        async def _get_cable_detail(cable_ref: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
            if not isinstance(cable_ref, dict):
                return None
            cable_id = cable_ref.get("id")
            if not isinstance(cable_id, int):
                return cable_ref
            if cable_id in cable_cache:
                return cable_cache[cable_id]
            try:
                cable_cache[cable_id] = await nb_client.get_cable(cable_id)
            except HTTPException:
                raise
            except Exception as exc:  # pragma: no cover - defensive
                logger.warning("Failed to fetch cable detail", exc_info=exc)
                cable_cache[cable_id] = None
            return cable_cache[cable_id] or cable_ref

        existing_cable_by_label: Optional[Dict[str, Any]] = None
        if label and not existing_pair_cable:
            try:
                existing_cable_by_label = await nb_client.get_cable_by_label(label)
            except HTTPException:
                raise
            except Exception as exc:  # pragma: no cover - defensive
                logger.warning("Failed to fetch cable by label", exc_info=exc)
                existing_cable_by_label = None

        planned_endpoint_a = (a_device_name, a_port_name, a_family)
        planned_endpoint_b = (b_device_name, b_port_name, b_family)

        if existing_cable_by_label:
            existing_detail = await _get_cable_detail(existing_cable_by_label)
            if _cable_matches_endpoints(existing_detail, planned_endpoint_a, planned_endpoint_b):
                planned_cable.exists = True
            else:
                _append_conflict(
                    planned_cable.conflicts,
                    "Cable label points to different endpoints than planned",
                )

        a_port = port_lookup.get((a_device_name, a_port_name, a_family))
        b_port = port_lookup.get((b_device_name, b_port_name, b_family))

        a_cable = (a_port or {}).get("cable") if a_port else None
        b_cable = (b_port or {}).get("cable") if b_port else None

        a_cable_id = a_cable.get("id") if isinstance(a_cable, dict) else None
        b_cable_id = b_cable.get("id") if isinstance(b_cable, dict) else None

        if a_cable_id and b_cable_id and a_cable_id == b_cable_id:
            existing_detail = await _get_cable_detail(a_cable)
            if _cable_matches_endpoints(existing_detail, planned_endpoint_a, planned_endpoint_b):
                planned_cable.exists = True
            else:
                _append_conflict(
                    planned_cable.conflicts,
                    "Cable attached to both endpoints does not match planned endpoints",
                )
        elif a_cable_id and b_cable_id and a_cable_id != b_cable_id:
            a_detail = await _get_cable_detail(a_cable)
            b_detail = await _get_cable_detail(b_cable)
            _append_conflict(
                planned_cable.conflicts,
                "Each side is already connected to different cables",
            )
            _append_conflict(
                planned_cable.conflicts,
                (
                    f"A endpoint already connected: {a_device_name}:{a_port_name} ({a_family}) "
                    f"is connected to cable {(_normalize_str((a_detail or {}).get('label')) or a_cable_id)} "
                    f"leading to {_cable_peer_description(a_detail, planned_endpoint_a)}"
                ),
            )
            _append_conflict(
                planned_cable.conflicts,
                (
                    f"B endpoint already connected: {b_device_name}:{b_port_name} ({b_family}) "
                    f"is connected to cable {(_normalize_str((b_detail or {}).get('label')) or b_cable_id)} "
                    f"leading to {_cable_peer_description(b_detail, planned_endpoint_b)}"
                ),
            )
        elif a_cable_id and not b_cable_id:
            a_detail = await _get_cable_detail(a_cable)
            if _cable_matches_endpoints(a_detail, planned_endpoint_a, planned_endpoint_b):
                planned_cable.exists = True
            else:
                _append_conflict(
                    planned_cable.conflicts,
                    (
                        f"A endpoint already connected: {a_device_name}:{a_port_name} ({a_family}) "
                        f"is connected to cable {(_normalize_str((a_detail or {}).get('label')) or a_cable_id)} "
                        f"leading to {_cable_peer_description(a_detail, planned_endpoint_a)}"
                    ),
                )
        elif b_cable_id and not a_cable_id:
            b_detail = await _get_cable_detail(b_cable)
            if _cable_matches_endpoints(b_detail, planned_endpoint_a, planned_endpoint_b):
                planned_cable.exists = True
            else:
                _append_conflict(
                    planned_cable.conflicts,
                    (
                        f"B endpoint already connected: {b_device_name}:{b_port_name} ({b_family}) "
                        f"is connected to cable {(_normalize_str((b_detail or {}).get('label')) or b_cable_id)} "
                        f"leading to {_cable_peer_description(b_detail, planned_endpoint_b)}"
                    ),
                )

        if label and not existing_pair_cable:
            for cable_ref in (a_cable, b_cable, existing_cable_by_label):
                cable_detail = await _get_cable_detail(cable_ref)
                if not cable_detail:
                    continue
                existing_label = _normalize_str(cable_detail.get("label"))
                if existing_label and existing_label.lower() != label.lower():
                    _append_conflict(
                        planned_cable.conflicts,
                        f"Existing cable label '{existing_label}' differs from planned '{label}'",
                    )
                    break

        planned_cables.append(planned_cable)

    # Deterministic ordering keeps plan/diff stable across runs.
    planned_devices.sort(key=lambda d: (d.name or "").lower())
    planned_ports.sort(key=lambda p: ((p.device_name or "").lower(), (p.name or "").lower()))
    planned_cables.sort(
        key=lambda c: (
            getCanonicalCableKey(
                label=None,
                a_device=c.a_device,
                a_port=c.a_port,
                a_family=c.a_family,
                b_device=c.b_device,
                b_port=c.b_port,
                b_family=c.b_family,
            ),
            (c.label or ""),
        )
    )

    return ExportPlan(
        site=site_obj.get("slug") or site_obj.get("name") or site_key,
        location=location_name,
        devices=planned_devices,
        ports=planned_ports,
        cables=planned_cables,
        conflicts=plan_conflicts,
    )
