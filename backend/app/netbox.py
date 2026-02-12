# backend/app/netbox.py
from __future__ import annotations

import asyncio
import copy
import hashlib
import math
import functools
import logging
import os
import re
import time
import time as _time
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple
import ast
import json
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, root_validator
from sqlalchemy.exc import IntegrityError

from . import graph_engine
from .audit import AuditEntry, now_iso, write_audit
from .auth import get_current_user
from .db.engine import get_sessionmaker, is_db_enabled
from .db.repositories.netbox_registry import NetboxRegistryIntegrityError, NetboxRegistryRepository
from .metrics import EXPORT_ATTEMPTS, NETBOX_FAILURES, observe_graph
from .netbox_export import DEFAULT_INTERFACE_TYPES, ExportPlan, PlannedPort, build_export_plan
from .projects import _commit_project_change, load_project, save_project
from .users import User


logger = logging.getLogger("leonardo.netbox")

LEONARDO_PORT_MARKER = "[LEONARDO]"
_registry_repo = NetboxRegistryRepository()
_CANONICAL_DEVICE_CACHE: dict["CanonicalDeviceKey", Dict[str, Any]] = {}
CONNECTOR_REAR_TOKENS = {"bnc", "xlr", "aes", "sdi", "ref", "genlock"}
REAR_NAME_PATTERN = re.compile(r"\b(sdi|aes|xlr|bnc|ref|genlock)\b", re.IGNORECASE)
INTERFACE_NAME_PATTERN = re.compile(r"\b(eth|mgmt|bond|vlan)\b", re.IGNORECASE)
_DEVICE_PORTS_CACHE_TTL = 30.0  # seconds
_device_ports_cache: Dict[Tuple[int, str], Tuple[float, Dict[str, Any]]] = {}


class NetBoxError(HTTPException):
    """Consistent wrapper for NetBox-related upstream errors."""

    def __init__(self, *, status_code: int, detail: str, context: Optional[Dict[str, Any]] = None):
        super().__init__(status_code=status_code, detail=detail)
        self.context: Dict[str, Any] = context or {}


class InstalledBayInfo(BaseModel):
    parent_device_id: int
    parent_name: str | None = None
    bay_name: str | None = None
    bay_position: int | None = None


class ListParentDevicesResponse(BaseModel):
    devices: list[dict]
    installed_by_device_id: Dict[int, InstalledBayInfo] = Field(default_factory=dict)


class BaySummary(BaseModel):
    id: int
    name: str
    position: int | None = None
    type: str
    occupant_name: str | None = None
    occupant_id: int | None = None
    occupant_netbox_id: int | None = None
    occupant_device_id: str | None = None
    occupant_project_device_id: str | None = None


class GetBaysResponse(BaseModel):
    device_id: int
    bays: list[BaySummary]


class InstallBaysResponse(GetBaysResponse):
    created_device: Optional[Dict[str, Any]] = None
    child_device_id: int | None = None


class InstallChildDeviceRequest(BaseModel):
    project_id: UUID
    parent_device_id: int
    bay_id: int
    bay_type: str
    device_type_id: int | None = None
    module_type_id: int | None = None
    name: str
    device_role_id: int | None = None


class ImportNetboxDeviceRequest(BaseModel):
    project_id: UUID
    device_id: int | None = None
    device_ids: List[int] | None = None
    canvas_key: Optional[str] = None


class NetboxPortPlanItem(BaseModel):
    name_prefix: Optional[str] = Field(default=None, alias="namePrefix")
    name: Optional[str] = None
    count: int = 1
    type: Optional[str] = None
    direction: Optional[str] = None

    class Config:
        allow_population_by_field_name = True


class NetboxDevicePortsPlan(BaseModel):
    interfaces: List[NetboxPortPlanItem] = Field(default_factory=list)
    rear_ports: List[NetboxPortPlanItem] = Field(default_factory=list)
    front_ports: List[NetboxPortPlanItem] = Field(default_factory=list)
    power_ports: List[NetboxPortPlanItem] = Field(default_factory=list)


class DeviceLicensePlanItem(BaseModel):
    product_code: Optional[str] = None
    model: Optional[str] = None
    license_name: str


class CreateNetboxDeviceRequest(BaseModel):
    project_id: UUID
    name: str
    site_id: Optional[int] = None
    site: Optional[str] = None
    device_type_id: int
    device_role_id: int
    ports_plan: Optional[NetboxDevicePortsPlan] = Field(default=None, alias="portsPlan")
    licenses_plan: Optional[List[DeviceLicensePlanItem]] = Field(default=None, alias="licensesPlan")

    class Config:
        allow_population_by_field_name = True


def _log_mcp_used(route: str, tool: str) -> None:
    logger.info(
        "NetBox request served by MCP",
        extra={"event": "netbox.mcp_used", "route": route, "tool": tool},
    )


def _log_rest_fallback(route: str, reason: str = "") -> None:
    logger.info(
        "NetBox request falling back to REST",
        extra={"event": "netbox.rest_fallback", "route": route, "reason": reason},
    )


def _mark_description(text: Optional[str]) -> str:
    """Prefix descriptions so we can track Leonardo-managed records."""

    cleaned = (text or "").strip()
    if cleaned.startswith(LEONARDO_PORT_MARKER):
        return cleaned
    if cleaned:
        return f"{LEONARDO_PORT_MARKER} {cleaned}"
    return LEONARDO_PORT_MARKER


def _safe_slug(value: Any) -> str | None:
    slug = str(value or "").strip()
    return slug or None


def _normalize_site_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "name": row.get("name") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("name")),
    }


def _dedupe_sites(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Deduplicate sites by their unique NetBox ID."""
    seen: set[Any] = set()
    unique: List[Dict[str, Any]] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        site_id = row.get("id")
        if site_id in seen:
            continue
        seen.add(site_id)
        unique.append(row)
    return unique


def _normalize_location_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
    site_id = row.get("site_id") or (site_obj or {}).get("id")
    site_slug = _safe_slug(row.get("site_slug") or (site_obj or {}).get("slug"))
    site_name = (row.get("site_name") or (site_obj or {}).get("name") or None)
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "name": row.get("name") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("name")),
        "site_id": site_id,
        "site": {"id": site_id, "slug": site_slug, "name": site_name} if site_id or site_slug or site_name else None,
        "parent_id": row.get("parent") or row.get("parent_id"),
    }


def _dedupe_locations(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen: set[tuple[Any, Any]] = set()
    unique: List[Dict[str, Any]] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        key = (row.get("site_id"), row.get("id"))
        if key in seen:
            continue
        seen.add(key)
        unique.append(row)
    return unique


def _normalize_role_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    color = row.get("color") or row.get("colour")
    if isinstance(color, str) and color and not color.startswith("#") and len(color) == 6:
        color = f"#{color}"
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "name": row.get("name") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("name")),
        "color": color,
    }


def _normalize_manufacturer_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "name": row.get("name") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("name")),
    }


def _normalize_device_type_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    manufacturer = row.get("manufacturer") if isinstance(row.get("manufacturer"), dict) else None
    manufacturer_id = row.get("manufacturer_id") or (manufacturer or {}).get("id")
    subdevice_role = row.get("subdevice_role")
    if isinstance(subdevice_role, dict):
        subdevice_role = (
            subdevice_role.get("value")
            or subdevice_role.get("slug")
            or subdevice_role.get("name")
        )
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "model": row.get("model") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("model")),
        "manufacturer": {
            "id": manufacturer_id,
            "name": (manufacturer or {}).get("name"),
            "slug": _safe_slug((manufacturer or {}).get("slug")),
        } if manufacturer or manufacturer_id else None,
        "u_height": row.get("u_height"),
        "subdevice_role": subdevice_role,
    }


def _normalize_rack_payload(row: Any) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
    location_obj = row.get("location") if isinstance(row.get("location"), dict) else None
    site_id = row.get("site_id") or (site_obj or {}).get("id")
    site_slug = _safe_slug(row.get("site_slug") or (site_obj or {}).get("slug"))
    site_name = (row.get("site_name") or (site_obj or {}).get("name") or None)
    return {
        "id": row.get("id") or row.get("netbox_id"),
        "name": row.get("name") or row.get("slug"),
        "slug": _safe_slug(row.get("slug") or row.get("name")),
        "site_id": site_id,
        "location_id": row.get("location_id") or (location_obj or {}).get("id"),
        "u_height": row.get("u_height"),
        "site": {"id": site_id, "slug": site_slug, "name": site_name} if site_id or site_slug or site_name else None,
    }


def _dedupe_racks(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Deduplicate racks by their unique NetBox ID."""
    seen: set[Any] = set()
    unique: List[Dict[str, Any]] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        rack_id = row.get("id")
        if rack_id in seen:
            continue
        seen.add(rack_id)
        unique.append(row)
    return unique


def _normalize_payload_list(payload: Any, normalizer) -> Dict[str, Any]:
    if payload is None:
        return {"count": 0, "results": []}

    items: List[Any] = []
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        if isinstance(payload.get("results"), list):
            items = payload.get("results") or []
        elif isinstance(payload.get("data"), list):
            items = payload.get("data") or []
        elif isinstance(payload.get("items"), list):
            items = payload.get("items") or []

    normalized = [normalizer(item) for item in items if item is not None]
    normalized = [item for item in normalized if item.get("id") is not None]
    return {"count": len(normalized), "results": normalized}


def _try_cached_registry(loader, project_id: Optional[str] = None):
    if not is_db_enabled():
        return None
    try:
        session_factory = get_sessionmaker()
        with session_factory() as session:
            return loader(session, project_id)
    except Exception as exc:  # pragma: no cover - cache should never block requests
        logger.warning("Failed to read NetBox registry cache", exc_info=exc)
        return None


def _lookup_role_color_from_registry(role_id: Optional[int], project_id: Optional[str] = None) -> Optional[str]:
    """Look up a role's color from the cached registry by role ID."""
    if role_id is None:
        return None
    cached_roles = _try_cached_registry(
        lambda session, pid=None: _registry_repo.list_device_roles(session, pid), project_id
    )
    if not cached_roles:
        return None
    for role in cached_roles:
        if role.get("id") == role_id:
            color = role.get("color") or role.get("colour")
            if color:
                return color
    return None


def _infer_direction(description: Any) -> Optional[str]:
    """Best-effort direction inference from description text."""

    desc = str(description or "").lower()
    if "dir=out" in desc:
        return "OUT"
    if "dir=in" in desc:
        return "IN"
    return None


def _append_direction(description: Optional[str], direction: Optional[str]) -> str:
    text = str(description or "").strip()
    if direction:
        tag = f"dir={direction.lower()}"
        if tag.lower() not in text.lower():
            text = f"{tag} {text}".strip()
    return text


def _disambiguate_ports(
    entries: List[SyncRackPort],
    *,
    kind: str,
) -> List[tuple[SyncRackPort, str, str]]:
    """
    Return tuples of (entry, export_name, original_name).
    Ensures names are unique per kind, suffixing with direction when needed.
    """

    buckets: Dict[str, List[SyncRackPort]] = {}
    for entry in entries or []:
        base = (entry.name or "").strip() or f"{kind}-{len(buckets)+1}"
        buckets.setdefault(base, []).append(entry)

    disambiguated: List[tuple[SyncRackPort, str, str]] = []
    for base_name, items in buckets.items():
        if len(items) == 1:
            disambiguated.append((items[0], base_name, base_name))
            continue

        seen: Dict[str, int] = {}
        for entry in items:
            dir_label = (entry.direction or "").strip().upper() or "DIR"
            candidate = f"{base_name} ({dir_label})"
            seen[candidate] = seen.get(candidate, 0) + 1
            if seen[candidate] > 1:
                candidate = f"{candidate}-{seen[candidate]}"
            disambiguated.append((entry, candidate, base_name))

    return disambiguated


def _is_leonardo_managed(obj: Dict[str, Any]) -> bool:
    desc = str((obj or {}).get("description") or "")
    return LEONARDO_PORT_MARKER in desc


def _compute_rack_version(rack_obj: Dict[str, Any], devices: List[Dict[str, Any]]) -> str:
    """
    Simple rack versioning:
      - prefer NetBox provided last_updated/last_updated
      - otherwise hash rack placements (device id, position, face)
    """
    if not isinstance(rack_obj, dict):
        rack_obj = {}
    version = rack_obj.get("last_updated") or rack_obj.get("last_updated")
    if version:
        return str(version)

    placements = []
    for dev in devices or []:
        dev_id = dev.get("id")
        pos = dev.get("position")
        face = dev.get("face")
        if dev_id is None or pos is None:
            continue
        placements.append(f"{dev_id}:{pos}:{face or 'front'}")
    joined = "|".join(sorted(placements))
    return hashlib.sha1(joined.encode("utf-8")).hexdigest()


def _normalize_role(role: Any) -> Any:
    if not isinstance(role, dict):
        return role
    color = role.get("color") or role.get("colour")
    if isinstance(color, str) and color and len(color) == 6 and not color.startswith("#"):
        color = f"#{color}"
    normalized = dict(role)
    if color:
        normalized["color"] = color
    return normalized

router = APIRouter(prefix="/api/netbox", tags=["netbox"])

_SITE_ID_CACHE: Dict[str, Tuple[int, float]] = {}
_SITE_ID_TTL_SEC = 300

# ---- MCP bridge (preferred) ----
MCP_NETBOX_URL = os.getenv("MCP_NETBOX_URL", "http://mcp-netbox:8090/mcp")

# ---- Direct NetBox fallback (optional) ----
NETBOX_DIRECT_BASE = os.getenv("NETBOX_DIRECT_BASE")  # e.g. http://netbox-netbox-1:8080
NETBOX_TOKEN = os.getenv("NETBOX_TOKEN")              # API token


# ---------------------------
# Low-level helpers
# ---------------------------
async def mcp_invoke(method: str, payload: dict):
    base = os.environ.get("MCP_NETBOX_URL", "").rstrip("/")
    if not base:
        raise NetBoxError(status_code=502, detail="MCP_NETBOX_URL is not set")

    token = os.environ.get("MCP_NETBOX_TOKEN", "")
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    async with httpx.AsyncClient(timeout=10.0, verify=False) as client:
        res = await client.post(f"{base}/{method}", json=payload, headers=headers)
    if res.status_code >= 400:
        detail = f"MCP {method} -> {res.status_code}: {res.text[:400]}"
        raise NetBoxError(status_code=res.status_code, detail=detail, context={"method": method})
    return res.json()

async def mcp_get(path: str):
    """
    Simple GET to MCP REST endpoints (e.g., /mcp/server-info, /mcp/tools).
    """
    base = os.environ.get("MCP_NETBOX_URL", "").rstrip("/")
    if not base:
        raise NetBoxError(status_code=502, detail="MCP_NETBOX_URL is not set")

    token = os.environ.get("MCP_NETBOX_TOKEN", "")
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    # strip optional trailing "/mcp"
    # allow both ".../mcp" and ".../mcp/"
    url_base = base
    if url_base.endswith("/mcp"):
        url_base = url_base[:-4]
    if path.startswith("/"):
        url = f"{url_base}{path}"
    else:
        url = f"{url_base}/{path}"

    async with httpx.AsyncClient(timeout=10.0, verify=False) as client:
        res = await client.get(url, headers=headers)
    if res.status_code >= 400:
        detail = f"MCP GET {path} -> {res.status_code}: {res.text[:400]}"
        raise NetBoxError(status_code=res.status_code, detail=detail, context={"path": path})
    return res.json()

USE_MCP = os.getenv("USE_MCP_FOR_NETBOX", "false").lower() in ("1","true","yes","on")

async def mcp_call_tool(name: str, arguments: dict):
    # REST shape: POST /mcp/tools/{tool_name}  body={"arguments": {...}}
    return await mcp_invoke(f"tools/{name}", {"arguments": arguments or {}})

# naive in-memory TTL cache
__mcp_cache = {"ts": 0.0, "tools": None, "server_info": None}
__MCP_TTL = 5.0  # seconds

_METADATA_CACHE: Dict[Tuple[str, Tuple[Tuple[str, Any], ...]], Tuple[float, Any]] = {}
_METADATA_CACHE_TTL = 30.0

def unwrap_result(payload: Dict[str, Any]) -> Any:
    return payload.get("result", payload)


async def _mcp_patch(path: str, payload: Dict[str, Any]) -> Any:
    """Attempt a generic MCP write (PATCH) before falling back to REST."""

    try:
        data = await mcp_call_tool("netbox_write", {"method": "patch", "path": path, "payload": payload})
        _log_mcp_used(path, "netbox_write")
        return unwrap_result(data)
    except HTTPException as exc:
        raise exc


async def _mcp_post(path: str, payload: Dict[str, Any]) -> Any:
    """Attempt a generic MCP write (POST) before falling back to REST."""

    data = await mcp_call_tool("netbox_write", {"method": "post", "path": path, "payload": payload})
    _log_mcp_used(path, "netbox_write")
    return unwrap_result(data)

# ---- NetBox direct helpers with retry and better error reporting ----
_NETBOX_TIMEOUT = 10.0   # seconds
_NETBOX_RETRY   = 2      # retry count for 502/504/connect errors

async def nb_get(path: str, params: Dict[str, Any] | None = None) -> Any:
    base = os.environ.get("NETBOX_DIRECT_BASE", "").rstrip("/")
    token = os.environ.get("NETBOX_TOKEN", "")
    if not base or not token:
        raise NetBoxError(
            status_code=502,
            detail="NetBox direct not configured (NETBOX_DIRECT_BASE/TOKEN)",
            context={"path": path, "method": "POST"},
        )

    url = f"{base}{path}"
    headers = {"Authorization": f"Token {token}", "Accept": "application/json"}

    for attempt in range(_NETBOX_RETRY + 1):
        try:
            async with httpx.AsyncClient(timeout=_NETBOX_TIMEOUT, verify=False) as client:
                res = await client.get(url, params=params, headers=headers)
            if res.status_code >= 400:
                try:
                    body = res.json()
                    detail = str(body)
                except Exception:
                    detail = res.text
                logger.warning(
                    "NetBox GET returned error",
                    extra={
                        "event": "netbox.upstream_error",
                        "method": "GET",
                        "url": url,
                        "status_code": res.status_code,
                        "detail": detail,
                    },
                )
                raise NetBoxError(
                    status_code=res.status_code,
                    detail=f"NetBox GET {path} -> {res.status_code} :: {detail}",
                    context={"method": "GET", "url": url, "upstream_status": res.status_code},
                )
            return res.json()
        except (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
            logger.warning(
                "NetBox GET attempt failed",
                extra={
                    "event": "netbox.retry",
                    "method": "GET",
                    "url": url,
                    "attempt": attempt + 1,
                    "error": str(exc),
                },
            )
            if attempt < _NETBOX_RETRY:
                time.sleep(0.25 * (attempt + 1))
                continue
            raise NetBoxError(
                status_code=502,
                detail=f"NetBox GET failed (upstream): {exc}",
                context={"method": "GET", "url": url},
            ) from exc

async def nb_post(path: str, json: Dict[str, Any]) -> Any:
    base = os.environ.get("NETBOX_DIRECT_BASE", "").rstrip("/")
    token = os.environ.get("NETBOX_TOKEN", "")
    if not base or not token:
        raise NetBoxError(
            status_code=502,
            detail="NetBox direct not configured (NETBOX_DIRECT_BASE/TOKEN)",
            context={"path": path, "method": "GET"},
        )

    url = f"{base}{path}"
    headers = {
        "Authorization": f"Token {token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    for attempt in range(_NETBOX_RETRY + 1):
        try:
            async with httpx.AsyncClient(timeout=_NETBOX_TIMEOUT, verify=False) as client:
                res = await client.post(url, json=json, headers=headers)

            if res.status_code >= 400:
                text = res.text
                try:
                    body = res.json()
                    text = str(body)
                except Exception:
                    pass
                snippet = (text or "")[:1200]
                logger.warning(
                    "NetBox POST returned error",
                    extra={
                        "event": "netbox.upstream_error",
                        "method": "POST",
                        "url": url,
                        "status_code": res.status_code,
                        "detail": snippet,
                    },
                )
                raise NetBoxError(
                    status_code=res.status_code,
                    detail=f"NetBox POST {path} -> {res.status_code} :: {snippet}",
                    context={
                        "method": "POST",
                        "url": url,
                        "upstream_status": res.status_code,
                    },
                )
            return res.json()

        except (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
            logger.warning(
                "NetBox POST attempt failed",
                extra={
                    "event": "netbox.retry",
                    "method": "POST",
                    "url": url,
                    "attempt": attempt + 1,
                    "error": str(exc),
                },
            )
            if attempt < _NETBOX_RETRY:
                time.sleep(0.25 * (attempt + 1))
                continue
            raise NetBoxError(
                status_code=502,
                detail=f"NetBox POST failed (upstream): {exc}",
                context={"method": "POST", "url": url},
            ) from exc

async def nb_patch(path: str, json: Dict[str, Any]) -> Any:
    base = os.environ.get("NETBOX_DIRECT_BASE", "").rstrip("/")
    token = os.environ.get("NETBOX_TOKEN", "")
    if not base or not token:
        raise NetBoxError(
            status_code=502,
            detail="NetBox direct not configured (NETBOX_DIRECT_BASE/TOKEN)",
            context={"path": path, "method": "PATCH"},
        )

    url = f"{base}{path}"
    headers = {
        "Authorization": f"Token {token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    for attempt in range(_NETBOX_RETRY + 1):
        try:
            async with httpx.AsyncClient(timeout=_NETBOX_TIMEOUT, verify=False) as client:
                res = await client.patch(url, json=json, headers=headers)

            if res.status_code >= 400:
                text = res.text
                try:
                    body = res.json()
                    text = str(body)
                except Exception:
                    pass
                snippet = (text or "")[:1200]
                logger.warning(
                    "NetBox PATCH returned error",
                    extra={
                        "event": "netbox.upstream_error",
                        "method": "PATCH",
                        "url": url,
                        "status_code": res.status_code,
                        "detail": snippet,
                    },
                )
                raise NetBoxError(
                    status_code=res.status_code,
                    detail=f"NetBox PATCH {path} -> {res.status_code} :: {snippet}",
                    context={
                        "method": "PATCH",
                        "url": url,
                        "upstream_status": res.status_code,
                    },
                )
            return res.json()

        except (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
            logger.warning(
                "NetBox PATCH attempt failed",
                extra={
                    "event": "netbox.retry",
                    "method": "PATCH",
                    "url": url,
                    "attempt": attempt + 1,
                    "error": str(exc),
                },
            )
            if attempt < _NETBOX_RETRY:
                time.sleep(0.25 * (attempt + 1))
                continue
            raise NetBoxError(
                status_code=502,
                detail=f"NetBox PATCH failed (upstream): {exc}",
                context={"method": "PATCH", "url": url},
            ) from exc


async def nb_delete(path: str) -> None:
    base = os.environ.get("NETBOX_DIRECT_BASE", "").rstrip("/")
    token = os.environ.get("NETBOX_TOKEN", "")
    if not base or not token:
        raise NetBoxError(
            status_code=502,
            detail="NetBox direct not configured (NETBOX_DIRECT_BASE/TOKEN)",
            context={"path": path, "method": "DELETE"},
        )

    url = f"{base}{path}"
    headers = {"Authorization": f"Token {token}", "Accept": "application/json"}
    for attempt in range(_NETBOX_RETRY + 1):
        try:
            async with httpx.AsyncClient(timeout=_NETBOX_TIMEOUT, verify=False) as client:
                res = await client.delete(url, headers=headers)

            if res.status_code >= 400:
                snippet = (res.text or "")[:1200]
                raise NetBoxError(
                    status_code=res.status_code,
                    detail=f"NetBox DELETE failed: {snippet}",
                    context={"method": "DELETE", "url": url},
                )
            return
        except (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
            logger.warning(
                "NetBox DELETE attempt failed",
                extra={
                    "event": "netbox.retry",
                    "method": "DELETE",
                    "url": url,
                    "attempt": attempt + 1,
                    "error": str(exc),
                },
            )
            if attempt < _NETBOX_RETRY:
                time.sleep(0.25 * (attempt + 1))
                continue
            raise NetBoxError(
                status_code=502,
                detail=f"NetBox DELETE failed (upstream): {exc}",
                context={"method": "DELETE", "url": url},
            ) from exc

async def nb_options(path: str) -> Dict[str, Any]:
    if not NETBOX_DIRECT_BASE or not NETBOX_TOKEN:
        raise NetBoxError(
            status_code=502,
            detail="Direct NetBox fallback not configured (NETBOX_DIRECT_BASE / NETBOX_TOKEN).",
            context={"path": path, "method": "OPTIONS"},
        )
    url = NETBOX_DIRECT_BASE.rstrip("/") + path
    headers = {
        "Authorization": f"Token {NETBOX_TOKEN}",
        "Accept": "application/json",
    }
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.options(url, headers=headers)
    try:
        r.raise_for_status()
    except httpx.HTTPStatusError as e:
        raise NetBoxError(
            status_code=e.response.status_code,
            detail=e.response.text,
            context={"method": "OPTIONS", "url": url, "upstream_status": e.response.status_code},
        )
    return r.json()


def collect_netbox_diagnostics() -> Dict[str, Any]:
    """Return a snapshot of relevant NetBox integration settings for logging."""

    return {
        "netbox": {
            "use_mcp": USE_MCP,
            "mcp_url": MCP_NETBOX_URL,
            "direct_configured": bool(NETBOX_DIRECT_BASE and NETBOX_TOKEN),
            "direct_base": NETBOX_DIRECT_BASE,
        }
    }

# ---- small internal helpers (no conflicts with existing) ----
def _nb_slugify(s: str) -> str:
    s = (s or "").lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-") or "x"

async def _nb_list_results(path: str, params: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return .results list if present; otherwise wrap raw json into list."""
    data = await nb_get(path, params=params)
    if isinstance(data, dict) and "results" in data:
        return data.get("results") or []
    # Some NetBox endpoints can return a single object; normalize to list
    if isinstance(data, list):
        return data
    return []


async def _mcp_or_rest_list(route: str, tool: str | None, path: str, params: Dict[str, Any]) -> List[Dict[str, Any]]:
    if tool:
        try:
            data = await mcp_call_tool(tool, params)
            _log_mcp_used(route, tool)
            return ExportPlannerClient._extract_results(unwrap_result(data))
        except Exception as exc:
            _log_rest_fallback(route, str(getattr(exc, "detail", exc)))
    return await _nb_list_results(path, params)


class ExportPlannerClient:
    """Thin async helper used by the export planner/diff/apply endpoints."""

    def __init__(self) -> None:
        self.site_cache: Dict[str, Dict[str, Any]] = {}
        self.location_cache: Dict[Tuple[int, str], Dict[str, Any]] = {}
        self.device_cache: Dict[Tuple[Optional[int], str], Dict[str, Any]] = {}
        self.interface_list_cache: Dict[int, List[Dict[str, Any]]] = {}
        self.interface_cache: Dict[Tuple[int, str], Optional[Dict[str, Any]]] = {}
        self.rear_port_list_cache: Dict[int, List[Dict[str, Any]]] = {}
        self.front_port_list_cache: Dict[int, List[Dict[str, Any]]] = {}
        self.rear_port_cache: Dict[Tuple[int, str], Optional[Dict[str, Any]]] = {}
        self.front_port_cache: Dict[Tuple[int, str], Optional[Dict[str, Any]]] = {}
        self.cable_label_cache: Dict[str, Dict[str, Any]] = {}
        self.cable_cache: Dict[int, Optional[Dict[str, Any]]] = {}

    async def get_site(self, key: str) -> Optional[Dict[str, Any]]:
        normalized = (key or "").strip()
        if not normalized:
            return None
        cached = self.site_cache.get(normalized)
        if cached is not None:
            return cached
        for params in ({"slug": normalized}, {"name": normalized}):
            lookup = await self._try_lookup("netbox_get_sites", "/api/dcim/sites/", params)
            if lookup:
                site = lookup[0]
                self._cache_site(site, normalized)
                return site
        return None

    async def get_location(self, site_id: int, key: str) -> Optional[Dict[str, Any]]:
        if not site_id:
            return None
        normalized = (key or "").strip()
        if not normalized:
            return None
        cache_key = (site_id, normalized.lower())
        if cache_key in self.location_cache:
            return self.location_cache[cache_key]
        params_list = [
            {"site_id": site_id, "slug": normalized, "limit": 1},
            {"site_id": site_id, "name": normalized, "limit": 1},
        ]
        for params in params_list:
            try:
                rows = await _nb_list_results("/api/dcim/locations/", params)
            except HTTPException as exc:
                status = getattr(exc, "status_code", None)
                if status in (400, 404):
                    continue
                raise
            if rows:
                location = rows[0]
                self.location_cache[cache_key] = location
                return location
        return None

    async def get_device(self, name: str, site: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        normalized = (name or "").strip()
        if not normalized:
            return None
        site_id = site.get("id") if isinstance(site, dict) else None
        site_slug = (site.get("slug") or site.get("name")) if isinstance(site, dict) else None

        cache_keys = []
        if site_id is not None:
            cache_keys.append((site_id, normalized))
        cache_keys.append((None, normalized))
        for cache_key in cache_keys:
            if cache_key in self.device_cache:
                return self.device_cache[cache_key]

        params_candidates = []
        if site_id is not None:
            params_candidates.append({"name": normalized, "site_id": site_id, "limit": 1})
        if site_slug:
            params_candidates.append({"name": normalized, "site": site_slug, "limit": 1})
        params_candidates.append({"name": normalized, "limit": 1})

        for params in params_candidates:
            try:
                rows = await self._try_lookup("netbox_get_devices", "/api/dcim/devices/", params)
            except HTTPException as exc:
                status = getattr(exc, "status_code", None)
                if status in (400, 404):
                    continue
                raise
            if rows:
                device = rows[0]
                if site_id is not None:
                    self.device_cache[(site_id, normalized)] = device
                self.device_cache[(None, normalized)] = device
                return device
        return None

    async def get_interfaces(self, device_id: int) -> List[Dict[str, Any]]:
        if device_id in self.interface_list_cache:
            return self.interface_list_cache[device_id]
        params = {"device_id": device_id, "limit": 2000}
        try:
            rows = await self._try_lookup("netbox_get_interfaces", "/api/dcim/interfaces/", params)
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        self.interface_list_cache[device_id] = rows
        for interface in rows:
            name = (interface.get("name") or "").strip()
            if name:
                self.interface_cache[(device_id, name)] = interface
        return rows

    async def get_interface(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        normalized = (name or "").strip()
        if not normalized:
            return None
        cache_key = (device_id, normalized)
        if cache_key in self.interface_cache:
            return self.interface_cache[cache_key]
        rows = await self.get_interfaces(device_id)
        for interface in rows:
            if (interface.get("name") or "").strip() == normalized:
                self.interface_cache[cache_key] = interface
                return interface
        self.interface_cache[cache_key] = None
        return None

    async def get_rear_ports(self, device_id: int) -> List[Dict[str, Any]]:
        if device_id in self.rear_port_list_cache:
            return self.rear_port_list_cache[device_id]
        params = {"device_id": device_id, "limit": 2000}
        try:
            rows = await self._try_lookup("netbox_get_rear_ports", "/api/dcim/rear-ports/", params)
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        self.rear_port_list_cache[device_id] = rows
        for port in rows:
            name = (port.get("name") or "").strip()
            if name:
                self.rear_port_cache[(device_id, name)] = port
        return rows

    async def get_rear_port(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        normalized = (name or "").strip()
        if not normalized:
            return None
        cache_key = (device_id, normalized)
        if cache_key in self.rear_port_cache:
            return self.rear_port_cache[cache_key]
        rows = await self.get_rear_ports(device_id)
        for port in rows:
            if (port.get("name") or "").strip() == normalized:
                self.rear_port_cache[cache_key] = port
                return port
        self.rear_port_cache[cache_key] = None
        return None

    async def get_front_ports(self, device_id: int) -> List[Dict[str, Any]]:
        if device_id in self.front_port_list_cache:
            return self.front_port_list_cache[device_id]
        params = {"device_id": device_id, "limit": 2000}
        try:
            rows = await self._try_lookup("netbox_get_front_ports", "/api/dcim/front-ports/", params)
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        self.front_port_list_cache[device_id] = rows
        for port in rows:
            name = (port.get("name") or "").strip()
            if name:
                self.front_port_cache[(device_id, name)] = port
        return rows

    async def get_front_port(self, device_id: int, name: str) -> Optional[Dict[str, Any]]:
        normalized = (name or "").strip()
        if not normalized:
            return None
        cache_key = (device_id, normalized)
        if cache_key in self.front_port_cache:
            return self.front_port_cache[cache_key]
        rows = await self.get_front_ports(device_id)
        for port in rows:
            if (port.get("name") or "").strip() == normalized:
                self.front_port_cache[cache_key] = port
                return port
        self.front_port_cache[cache_key] = None
        return None

    async def get_cable_by_label(self, label: str) -> Optional[Dict[str, Any]]:
        normalized = (label or "").strip()
        if not normalized:
            return None
        if normalized in self.cable_label_cache:
            return self.cable_label_cache[normalized]
        try:
            rows = await self._try_lookup("netbox_get_cables", "/api/dcim/cables/", {"label": normalized, "limit": 1})
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        if rows:
            cable = rows[0]
            self.cable_label_cache[normalized] = cable
            return cable
        return None

    async def get_cable(self, cable_id: int) -> Optional[Dict[str, Any]]:
        if not cable_id:
            return None
        if cable_id in self.cable_cache:
            return self.cable_cache[cable_id]
        try:
            rows = await self._try_lookup("netbox_get_cables", "/api/dcim/cables/", {"id": cable_id, "limit": 1})
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        if rows:
            self.cable_cache[cable_id] = rows[0]
            return rows[0]
        try:
            data = await nb_get(f"/api/dcim/cables/{cable_id}/")
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            data = None
        if isinstance(data, dict) and data.get("id"):
            self.cable_cache[cable_id] = data
            return data
        self.cable_cache[cable_id] = None
        return None

    async def list_cables(self, site_id: int, location_name: Optional[str]) -> List[Dict[str, Any]]:
        if not site_id:
            return []

        location_id: Optional[int] = None
        if location_name:
            rows = await _nb_list_results(
                "/api/dcim/locations/", {"site_id": site_id, "slug": location_name, "limit": 1}
            )
            if not rows:
                rows = await _nb_list_results(
                    "/api/dcim/locations/", {"site_id": site_id, "name": location_name, "limit": 1}
                )
            if rows:
                location_id = rows[0].get("id")

        device_params: Dict[str, Any] = {"site_id": site_id, "limit": 2000}
        if location_id is not None:
            device_params["location_id"] = location_id
        devices = await _nb_list_results("/api/dcim/devices/", device_params)
        device_map = {d.get("name"): d.get("id") for d in devices if d.get("name") and d.get("id") is not None}
        device_ids = {d_id for d_id in device_map.values() if d_id is not None}
        if not device_ids:
            return []

        cables = await _nb_list_results("/api/dcim/cables/", {"limit": 2000})
        results: List[Dict[str, Any]] = []
        for cable in cables or []:
            endpoints = _extract_cable_endpoints(cable)
            if len(endpoints) < 2:
                continue
            (a_name, a_port, a_id), (b_name, b_port, b_id) = endpoints[0], endpoints[1]
            a_lookup = a_id or (device_map.get(a_name) if a_name else None)
            b_lookup = b_id or (device_map.get(b_name) if b_name else None)
            if (a_lookup not in device_ids) and (b_lookup not in device_ids):
                continue

            results.append(
                {
                    "id": cable.get("id"),
                    "label": cable.get("label"),
                    "a_device": a_name or (str(a_id) if a_id is not None else "unknown-device"),
                    "a_port": a_port or "unknown-port",
                    "b_device": b_name or (str(b_id) if b_id is not None else "unknown-device"),
                    "b_port": b_port or "unknown-port",
                }
            )

        return results

    async def get_port_by_id(self, kind: str, object_id: int) -> Optional[Dict[str, Any]]:
        if not kind or not object_id:
            return None
        normalized = str(kind).lower()
        if "rear" in normalized:
            tool = "netbox_get_rear_ports"
            path = "/api/dcim/rear-ports/"
        elif "front" in normalized:
            tool = "netbox_get_front_ports"
            path = "/api/dcim/front-ports/"
        else:
            tool = "netbox_get_interfaces"
            path = "/api/dcim/interfaces/"
        try:
            rows = await self._try_lookup(tool, path, {"id": object_id, "limit": 1})
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status not in (400, 404):
                raise
            rows = []
        return rows[0] if rows else None

    async def _try_lookup(self, tool: str, path: str, params: Dict[str, Any]) -> List[Dict[str, Any]]:
        params = {**params}
        if "limit" not in params:
            params["limit"] = 1
        rows = await self._try_mcp_list(tool, params)
        if rows:
            return rows
        return await self._try_rest_list(path, params)

    async def _try_mcp_list(self, tool: str, params: Dict[str, Any]) -> List[Dict[str, Any]]:
        if not tool:
            return []
        try:
            data = await mcp_call_tool(tool, params)
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status in (400, 404):
                return []
            raise
        except Exception:
            return []
        payload = unwrap_result(data)
        return self._extract_results(payload)

    async def _try_rest_list(self, path: str, params: Dict[str, Any]) -> List[Dict[str, Any]]:
        try:
            return await _nb_list_results(path, params)
        except HTTPException as exc:
            status = getattr(exc, "status_code", None)
            if status in (400, 404):
                return []
            raise

    def _cache_site(self, site: Dict[str, Any], key: str) -> None:
        aliases = {key}
        aliases.add(site.get("slug"))
        aliases.add(site.get("name"))
        for alias in aliases:
            if alias:
                self.site_cache[str(alias)] = site

    @staticmethod
    def _extract_results(payload: Any) -> List[Dict[str, Any]]:
        if isinstance(payload, dict):
            if isinstance(payload.get("results"), list):
                return payload.get("results") or []
            inner = payload.get("result")
            if isinstance(inner, dict) and isinstance(inner.get("results"), list):
                return inner.get("results") or []
        elif isinstance(payload, list):
            return payload
        return []

async def _nb_resolve_site_id(site_key: str) -> int:
    """Resolve Site by slug or name to id."""
    key = site_key.strip()
    now = time.time()
    cached = _SITE_ID_CACHE.get(key)
    if cached and now - cached[1] < _SITE_ID_TTL_SEC:
        return cached[0]

    rows = await _nb_list_results("/api/dcim/sites/", {"slug": key, "limit": 1})
    if rows:
        _SITE_ID_CACHE[key] = (rows[0]["id"], now)
        return rows[0]["id"]

    rows = await _nb_list_results("/api/dcim/sites/", {"name": key, "limit": 1})
    if rows:
        _SITE_ID_CACHE[key] = (rows[0]["id"], now)
        return rows[0]["id"]

    raise HTTPException(404, f"Site not found: {site_key}")

async def _nb_resolve_manufacturer_id(key: str) -> Optional[int]:
    """Resolve Manufacturer by name or slug; return None if not found."""
    rows = await _nb_list_results("/api/dcim/manufacturers/", {"name": key, "limit": 1})
    if rows:
        return rows[0]["id"]
    rows = await _nb_list_results("/api/dcim/manufacturers/", {"slug": key, "limit": 1})
    if rows:
        return rows[0]["id"]
    return None

async def _nb_resolve_device_id(name_or_id: Any) -> int:
    """Return device id from numeric id or from name (case-sensitive by NetBox)."""
    if isinstance(name_or_id, int):
        return name_or_id
    key = (name_or_id or "").strip()
    # name
    rows = await _nb_list_results("/api/dcim/devices/", {"name": key, "limit": 1})
    if rows:
        return rows[0]["id"]
    # slug (fallback)
    rows = await _nb_list_results("/api/dcim/devices/", {"slug": key, "limit": 1})
    if rows:
        return rows[0]["id"]
    raise HTTPException(404, f"Device not found: {key}")

async def _nb_find_port(device_id: int, family: str, port_name: str, device_key: Optional[str] = None) -> Dict[str, Any]:
    """
    family in {"interface","rear","front"} -> returns {"id": <int>, "ctype": "<ct>"} where
    ctype is one of: "dcim.interface", "dcim.rearport", "dcim.frontport"
    """
    name = (port_name or "").strip()
    fam = (family or "").strip().lower()
    if fam == "interface":
        rows = await _nb_list_results("/api/dcim/interfaces/", {"device_id": device_id, "name": name, "limit": 1})
        if not rows:
            detail = {"detail": "Interface not found", "device": device_key or device_id, "family": fam, "port": name}
            logger.warning("Termination not found", extra={"event": "netbox.termination_missing", **detail})
            raise HTTPException(404, detail)
        return {"id": rows[0]["id"], "ctype": "dcim.interface"}
    if fam == "rear":
        rows = await _nb_list_results("/api/dcim/rear-ports/", {"device_id": device_id, "name": name, "limit": 1})
        if not rows:
            detail = {"detail": "Rear port not found", "device": device_key or device_id, "family": fam, "port": name}
            logger.warning("Termination not found", extra={"event": "netbox.termination_missing", **detail})
            raise HTTPException(404, detail)
        return {"id": rows[0]["id"], "ctype": "dcim.rearport"}
    if fam == "front":
        rows = await _nb_list_results("/api/dcim/front-ports/", {"device_id": device_id, "name": name, "limit": 1})
        if not rows:
            detail = {"detail": "Front port not found", "device": device_key or device_id, "family": fam, "port": name}
            logger.warning("Termination not found", extra={"event": "netbox.termination_missing", **detail})
            raise HTTPException(404, detail)
        return {"id": rows[0]["id"], "ctype": "dcim.frontport"}
    detail = {"detail": "Unknown port family", "device": device_key or device_id, "family": fam, "port": name}
    logger.warning("Unknown termination family", extra={"event": "netbox.termination_family_unknown", **detail})
    raise HTTPException(400, detail)

# ---------------------------
# Readers (sites, roles, manufacturers, device types)
# ---------------------------
def _page_params(limit: int, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    p = {"limit": limit}
    if extra:
        p.update({k: v for k, v in extra.items() if v is not None})
    return p


def _freeze_cache_value(value: Any) -> Any:
    if isinstance(value, dict):
        return tuple(sorted((k, _freeze_cache_value(v)) for k, v in value.items()))
    if isinstance(value, (list, tuple)):
        return tuple(_freeze_cache_value(v) for v in value)
    return value


def _metadata_cache_key(name: str, params: Dict[str, Any]) -> Tuple[str, Tuple[Tuple[str, Any], ...]]:
    normalized = tuple(sorted((k, _freeze_cache_value(v)) for k, v in (params or {}).items()))
    return (name, normalized)


def _metadata_cache_get(key: Tuple[str, Tuple[Tuple[str, Any], ...]]):
    entry = _METADATA_CACHE.get(key)
    if not entry:
        return None
    ts, payload = entry
    if _time.time() - ts > _METADATA_CACHE_TTL:
        _METADATA_CACHE.pop(key, None)
        return None
    return copy.deepcopy(payload)


def _metadata_cache_set(key: Tuple[str, Tuple[Tuple[str, Any], ...]], value: Any) -> None:
    _METADATA_CACHE[key] = (_time.time(), copy.deepcopy(value))


def _project_from_request(request: Request, explicit: Optional[str] = None) -> Optional[str]:
    if explicit:
        return explicit
    if request:
        header_val = request.headers.get("X-Project-Id")
        if header_val:
            return header_val
    return None


def _extract_project_netbox_device_ids(project: Dict[str, Any]) -> List[int]:
    state = project.get("state") if isinstance(project, dict) else None
    devices = (state or {}).get("devices") if isinstance(state, dict) else None
    if not isinstance(devices, list):
        return []
    ids: List[int] = []
    seen: set[int] = set()
    for device in devices:
        if not isinstance(device, dict):
            continue
        candidate = device.get("netboxDeviceId") or device.get("netbox_device_id") or None
        try:
            nb_id = int(candidate) if candidate is not None else None
        except Exception:
            nb_id = None
        if nb_id is None or nb_id in seen:
            continue
        seen.add(nb_id)
        ids.append(nb_id)
    return ids


def _clear_registry(project_id: Optional[str]) -> None:
    if not project_id or not is_db_enabled():
        return
    try:
        session_factory = get_sessionmaker()
        with session_factory() as session:
            _registry_repo.clear_project(session, project_id)
    except Exception as exc:  # pragma: no cover - cache should never break requests
        logger.warning("Failed to clear NetBox registry cache", exc_info=exc)


def _upsert_registry(kind: str, rows: List[Dict[str, Any]], project_id: Optional[str] = None) -> None:
    if not rows or not is_db_enabled():
        return

    target = "roles" if kind == "device_roles" else kind
    session_factory = get_sessionmaker()
    with session_factory() as session:
        try:
            if target == "sites":
                _registry_repo.upsert_sites(session, rows, project_id=project_id)
            elif target == "locations":
                _registry_repo.upsert_locations(session, rows, project_id=project_id)
            elif target == "racks":
                _registry_repo.upsert_racks(session, rows, project_id=project_id)
            elif target == "manufacturers":
                _registry_repo.upsert_manufacturers(session, rows, project_id=project_id)
            elif target == "roles":
                logger.info("Caching %s NetBox device roles", len(rows))
                _registry_repo.upsert_device_roles(session, rows, project_id=project_id)
            elif target == "device_types":
                cleaned_rows: List[Dict[str, Any]] = []
                for row in rows:
                    subdevice_role = row.get("subdevice_role")
                    if isinstance(subdevice_role, dict):
                        subdevice_role = subdevice_role.get("value") or None
                    cleaned_rows.append({**row, "subdevice_role": subdevice_role})
                _registry_repo.upsert_device_types(session, cleaned_rows, project_id=project_id)
            else:
                logger.warning("Unknown NetBox registry kind '%s' (len=%s)", kind, len(rows))
            session.commit()
        except NetboxRegistryIntegrityError as exc:
            session.rollback()
            logger.error(
                "Failed to upsert NetBox registry cache (integrity error)",
                extra={
                    "event": "netbox.registry.upsert_failed",
                    "kind": exc.kind,
                    "netbox_id": exc.netbox_id,
                    "slug": exc.slug,
                    "name": exc.name,
                    "constraint": exc.constraint,
                    "error": exc.detail,
                },
                exc_info=exc.__cause__ or exc,
            )
            detail = f"Failed to update NetBox registry cache for {exc.kind} netbox_id={exc.netbox_id}"
            raise HTTPException(status_code=500, detail=detail) from exc
        except IntegrityError as exc:
            session.rollback()
            logger.error(
                "Failed to upsert NetBox registry cache (integrity error)",
                exc_info=exc,
                extra={"event": "netbox.registry.upsert_failed", "kind": kind},
            )
            raise HTTPException(
                status_code=500,
                detail="Failed to update NetBox registry cache (integrity error)",
            ) from exc
        except Exception:
            session.rollback()
            logger.error(
                "Failed to upsert NetBox registry cache",
                exc_info=True,
                extra={"event": "netbox.registry.upsert_failed", "kind": kind},
            )
            raise

@router.get("/mcp/tools")
async def mcp_tools():
    """
    Proxy MCP tools list for the UI. Cached for a few seconds.
    """
    now = _time.time()
    if __mcp_cache["tools"] and now - __mcp_cache["ts"] < __MCP_TTL:
        return __mcp_cache["tools"]
    # MCP REST endpoint is /mcp/tools
    data = await mcp_get("/mcp/tools")
    __mcp_cache["tools"] = data
    __mcp_cache["ts"] = now
    return data


@router.get("/mcp/health")
async def mcp_health():
    """
    Quick "is MCP alive" check + discover tools.
    Returns: { ok, server, tools_count, sample }
    """
    try:
        server = await mcp_get("/mcp/server-info")
    except HTTPException as e:
        # Bubble upstream failure for the GUI
        raise
    except Exception:
        # MCP server unreachable (e.g. no NetBox configured)
        return {"ok": False, "server": None, "tools_count": 0, "sample": [], "error": "MCP server unreachable"}

    try:
        tools = await mcp_tools()
        names = [t.get("name") for t in tools.get("tools", []) if isinstance(t, dict)]
    except Exception:
        names = []

    return {
        "ok": True,
        "server": server,               # includes name/version from mcp_netbox_server.py
        "tools_count": len(names),
        "sample": names[:10],           # show first few
    }


async def _pick_mcp_tool(*names: str) -> str | None:
    try:
        tools = await mcp_tools()
        available = {
            t.get("name") for t in tools.get("tools", []) if isinstance(t, dict) and t.get("name")
        }
        for name in names:
            if name in available:
                return name
    except Exception as exc:  # pragma: no cover - defensive
        logger.info(
            "Unable to inspect MCP tools", extra={"event": "netbox.mcp_tool_probe_failed", "error": str(exc)}
        )
    return None

@router.get("/sites")
async def list_sites(
    request: Request,
    limit: int = 200,
    name_ic: Optional[str] = None,
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    """
    MCP-first: try 'netbox_get_sites', then fall back to direct NetBox REST.
    By default, read from the persisted cache unless `source=netbox` is provided.
    """
    project_id = _project_from_request(request, project_id)
    params = _page_params(limit, {"name__ic": name_ic})
    cache_key = _metadata_cache_key("sites", {**params, "project_id": project_id or "global"})

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(lambda session, pid=None: _registry_repo.list_sites(session, pid), project_id)
        if cached_db is not None:
            deduped_cached = _dedupe_sites(cached_db)
            payload = {"count": len(deduped_cached), "results": deduped_cached}
            _metadata_cache_set(cache_key, payload)
            return payload

    try:
        data = await mcp_call_tool("netbox_get_sites", params)
        _log_mcp_used("/api/netbox/sites[GET]", "netbox_get_sites")
        result_raw = unwrap_result(data)
    except Exception as e:  # fallback on any MCP error (HTTP/network/parse)
        try:
            _log_rest_fallback("/api/netbox/sites[GET]", str(e))
            result_raw = await nb_get("/api/dcim/sites/", params=params)
        except Exception:
            if isinstance(e, HTTPException):
                raise e
            raise

    normalized = _normalize_payload_list(result_raw, _normalize_site_payload)
    deduped = _dedupe_sites(normalized.get("results") or [])
    payload = {"count": len(deduped), "results": deduped}
    _upsert_registry("sites", payload.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, payload)
    return payload


@router.post("/sites")
async def create_site(body: Dict[str, Any]):
    """
    Create (or ensure) a NetBox Site.

    Tries MCP tool first; falls back to direct NetBox REST if configured.
    If the site already exists (name/slug conflict), returns the existing site.

    Body: {"name": "HQ", "slug": "hq"}  (slug optional)
    """
    name = (body.get("name") or "").strip()
    slug = (body.get("slug") or "").strip()

    if not name:
        raise HTTPException(400, "name is required")

    # simple slugify if missing
    if not slug:
        s = name.lower().strip()
        s = re.sub(r"[^a-z0-9]+", "-", s)
        slug = s.strip("-") or "site"

    # 1) Try MCP create if available
    try:
        created = await mcp_call_tool("netbox_create_site", {"name": name, "slug": slug})
        _log_mcp_used("/api/netbox/sites[POST]", "netbox_create_site")
        return unwrap_result(created)
    except Exception as e:
        _log_rest_fallback("/api/netbox/sites[POST]", str(e))
        pass  # fall through to REST

    # 2) REST create via NetBox API
    try:
        return await nb_post("/api/dcim/sites/", json={"name": name, "slug": slug})
    except HTTPException as e:
        # If duplicate or validation error, try to "ensure" by fetching existing
        status = getattr(e, "status_code", 400)
        if status in (400, 409):
            # try by slug first, then by name
            try:
                res = await nb_get("/api/dcim/sites/", params={"slug": slug, "limit": 1})
                if (res.get("results") or []):
                    return res["results"][0]
            except Exception:
                pass
            try:
                res = await nb_get("/api/dcim/sites/", params={"name": name, "limit": 1})
                if (res.get("results") or []):
                    return res["results"][0]
            except Exception:
                pass
        # otherwise rethrow original
        raise

@router.get("/roles")
async def list_device_roles(
    request: Request,
    limit: int = 200,
    name_ic: Optional[str] = None,
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    params = _page_params(limit, {"name__ic": name_ic})
    project_id = _project_from_request(request, project_id)
    cache_key = _metadata_cache_key("device_roles", {**params, "project_id": project_id or "global"})

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(
            lambda session, pid=None: _registry_repo.list_device_roles(session, pid), project_id
        )
        if cached_db is not None:
            payload = {"count": len(cached_db), "results": cached_db}
            _metadata_cache_set(cache_key, payload)
            return payload

    try:
        data = await mcp_call_tool("netbox_get_device_roles", params)
        result_raw = unwrap_result(data)
    except HTTPException as e:
        try:
            result_raw = await nb_get("/api/dcim/device-roles/", params=params)
        except Exception:
            raise e

    normalized = _normalize_payload_list(result_raw, _normalize_role_payload)
    _upsert_registry("roles", normalized.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, normalized)
    return normalized


@router.get("/device-role-colors")
async def list_device_role_colors():
    """Return allowed color choices for device roles."""

    try:
        opts = await nb_options("/api/dcim/device-roles/")
        actions = (opts or {}).get("actions") or {}
        post = actions.get("POST") or {}
        color_field = post.get("color") or {}
        choices = color_field.get("choices") or []
        values = [c.get("value") for c in choices if c.get("value")]
        if values:
            return values
    except Exception as exc:
        logger.warning(
            "Falling back to hardcoded device-role colors", extra={"event": "netbox.colors.fallback", "error": str(exc)}
        )

    # Fallback palette copied from NetBox ColorChoices (v4.x)
    return [
        "9e9e9e",
        "607d8b",
        "3f51b5",
        "2196f3",
        "4caf50",
        "009688",
        "00bcd4",
        "e91e63",
        "9c27b0",
        "673ab7",
        "795548",
        "f44336",
        "ff9800",
        "ffc107",
        "ffeb3b",
    ]

@router.get("/manufacturers")
async def list_manufacturers(
    request: Request,
    limit: int = 200,
    name_ic: Optional[str] = None,
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    params = _page_params(limit, {"name__ic": name_ic})
    project_id = _project_from_request(request, project_id)
    cache_key = _metadata_cache_key("manufacturers", {**params, "project_id": project_id or "global"})

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(
            lambda session, pid=None: _registry_repo.list_manufacturers(session, pid), project_id
        )
        if cached_db is not None:
            payload = {"count": len(cached_db), "results": cached_db}
            _metadata_cache_set(cache_key, payload)
            return payload

    try:
        data = await mcp_call_tool("netbox_get_manufacturers", params)
        result_raw = unwrap_result(data)
    except HTTPException as e:
        try:
            result_raw = await nb_get("/api/dcim/manufacturers/", params=params)
        except Exception:
            raise e

    normalized = _normalize_payload_list(result_raw, _normalize_manufacturer_payload)
    _upsert_registry("manufacturers", normalized.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, normalized)
    return normalized

@router.get("/device-types")
async def list_device_types(
    request: Request,
    limit: int = 200,
    manufacturer: Optional[str] = None,
    model_ic: Optional[str] = None,
    include_bays: bool = Query(False),
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    params = _page_params(limit, {"manufacturer": manufacturer, "model__ic": model_ic})
    project_id = _project_from_request(request, project_id)
    cache_key = _metadata_cache_key("device_types", {**params, "project_id": project_id or "global"})

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(
            lambda session, pid=None: _registry_repo.list_device_types(session, manufacturer=manufacturer, project_id=pid),
            project_id,
        )
        if cached_db is not None:
            payload = {"count": len(cached_db), "results": cached_db}
            _metadata_cache_set(cache_key, payload)
            return payload

    try:
        data = await mcp_call_tool("netbox_get_device_types", params)
        result_raw = unwrap_result(data)
    except HTTPException as e:
        try:
            result_raw = await nb_get("/api/dcim/device-types/", params=params)
        except Exception:
            raise e

    normalized = _normalize_payload_list(result_raw, _normalize_device_type_payload)
    if include_bays:
        results = normalized.get("results") or []
        for row in results:
            device_type_id = row.get("id")
            if not device_type_id:
                continue
            try:
                row["device_bays"] = await _nb_list_results(
                    "/api/dcim/device-bay-templates/", {"device_type_id": device_type_id, "limit": 2000}
                )
            except Exception:
                row["device_bays"] = []
            try:
                row["module_bays"] = await _nb_list_results(
                    "/api/dcim/module-bay-templates/", {"device_type_id": device_type_id, "limit": 2000}
                )
            except Exception:
                row["module_bays"] = []
    _upsert_registry("device_types", normalized.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, normalized)
    return normalized


@router.get("/module-types")
async def list_module_types(
    limit: int = Query(200),
    manufacturer: Optional[str] = Query(None),
):
    """
    List NetBox module types (lightweight passthrough).
    """
    params: Dict[str, Any] = {"limit": limit}
    if manufacturer:
        params["manufacturer"] = manufacturer

    mcp_tool = await _pick_mcp_tool("netbox_get_module_types", "get_module_types")
    rows = await _mcp_or_rest_list("/api/netbox/module-types[GET]", mcp_tool, "/api/dcim/module-types/", params)
    payload = _normalize_payload_list(rows, _normalize_device_type_payload)
    return payload


async def _fetch_device_bays(device_id: int) -> List[Dict[str, Any]]:
    params = {"device_id": device_id, "limit": 2000}
    tool = await _pick_mcp_tool("netbox_get_device_bays", "get_device_bays")
    return await _mcp_or_rest_list(
        f"/api/netbox/bays/{device_id}[device_bays]",
        tool,
        "/api/dcim/device-bays/",
        params,
    )


async def _fetch_module_bays(device_id: int) -> List[Dict[str, Any]]:
    params = {"device_id": device_id, "limit": 2000}
    tool = await _pick_mcp_tool("netbox_get_module_bays", "get_module_bays")
    return await _mcp_or_rest_list(
        f"/api/netbox/bays/{device_id}[module_bays]",
        tool,
        "/api/dcim/module-bays/",
        params,
    )


def _summarize_bays(
    device_id: int,
    device_bays: List[Dict[str, Any]],
    module_bays: List[Dict[str, Any]],
    netbox_device_map: Optional[Dict[int, str]] = None,
) -> GetBaysResponse:
    summaries: List[BaySummary] = []
    for bay in device_bays or []:
        installed = bay.get("installed_device") if isinstance(bay.get("installed_device"), dict) else None
        occupant_netbox_id = (installed or {}).get("id")
        occupant_device_id = None
        if netbox_device_map and occupant_netbox_id is not None:
            occupant_device_id = netbox_device_map.get(int(occupant_netbox_id))
        occupant_project_device_id = occupant_device_id
        summaries.append(
            BaySummary(
                id=int(bay.get("id")),
                name=str(bay.get("name") or bay.get("label") or bay.get("id")),
                position=bay.get("position"),
                type="device",
                occupant_name=(installed or {}).get("name"),
                occupant_id=(installed or {}).get("id"),
                occupant_netbox_id=occupant_netbox_id,
                occupant_device_id=occupant_device_id,
                occupant_project_device_id=occupant_project_device_id,
            )
        )
    for bay in module_bays or []:
        installed = bay.get("installed_module") if isinstance(bay.get("installed_module"), dict) else None
        occupant_netbox_id = (installed or {}).get("id")
        summaries.append(
            BaySummary(
                id=int(bay.get("id")),
                name=str(bay.get("name") or bay.get("label") or bay.get("id")),
                position=bay.get("position"),
                type="module",
                occupant_name=(installed or {}).get("name"),
                occupant_id=(installed or {}).get("id"),
                occupant_netbox_id=occupant_netbox_id,
            )
        )
    return GetBaysResponse(device_id=device_id, bays=summaries)


def _compute_bay_occupancy(device_bays: List[Dict[str, Any]], module_bays: List[Dict[str, Any]]) -> Dict[str, int]:
    device_total = len(device_bays or [])
    module_total = len(module_bays or [])
    device_used = sum(1 for bay in device_bays or [] if bay.get("installed_device"))
    module_used = sum(1 for bay in module_bays or [] if bay.get("installed_module"))
    return {
        "device_bays_total": device_total,
        "device_bays_used": device_used,
        "module_bays_total": module_total,
        "module_bays_used": module_used,
    }


async def _fetch_device_detail(device_id: int) -> Dict[str, Any]:
    try:
        res = await mcp_call_tool("netbox_get_devices", {"id": device_id, "limit": 1})
        _log_mcp_used(f"/api/netbox/devices/{device_id}[GET]", "netbox_get_devices")
        rows = ExportPlannerClient._extract_results(unwrap_result(res))
    except Exception as exc:
        _log_rest_fallback(f"/api/netbox/devices/{device_id}[GET]", str(getattr(exc, "detail", exc)))
        rows = await _nb_list_results("/api/dcim/devices/", {"id": device_id, "limit": 1})
    if not rows:
        raise HTTPException(404, f"Device not found: {device_id}")
    return rows[0]


@router.get("/bays/parents", response_model=ListParentDevicesResponse)
async def list_parent_devices(
    request: Request,
    project_id: Optional[str] = Query(None),
):
    """
    Return NetBox devices belonging to this project that have parent-type device types.
    """
    project_id = _project_from_request(request, project_id)
    if not project_id:
        raise HTTPException(status_code=400, detail="Missing project id")
    project = load_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    device_ids = _extract_project_netbox_device_ids(project)
    if not device_ids:
        return ListParentDevicesResponse(devices=[])

    parent_type_ids: set[int] = set()
    cached_types = _try_cached_registry(lambda session, pid=None: _registry_repo.list_device_types(session, project_id=pid), project_id)
    if cached_types:
        for dtype in cached_types:
            if (dtype or {}).get("subdevice_role") == "parent" and dtype.get("id") is not None:
                parent_type_ids.add(int(dtype["id"]))

    if not parent_type_ids:
        params = {"subdevice_role": "parent", "limit": 2000}
        mcp_tool = await _pick_mcp_tool("netbox_get_device_types", "get_device_types")
        rows = await _mcp_or_rest_list("/api/netbox/device-types[GET]", mcp_tool, "/api/dcim/device-types/", params)
        parent_type_ids = {
            int(row["id"])
            for row in rows
            if isinstance(row, dict) and row.get("id") is not None
        }

    if not parent_type_ids:
        return ListParentDevicesResponse(devices=[])

    devices: List[Dict[str, Any]] = []
    chunk_size = 200
    mcp_tool = await _pick_mcp_tool("netbox_get_devices", "get_devices")
    for i in range(0, len(device_ids), chunk_size):
        chunk = device_ids[i : i + chunk_size]
        params = {"id": chunk, "limit": len(chunk)}
        rows = await _mcp_or_rest_list("/api/netbox/bays/parents[GET]", mcp_tool, "/api/dcim/devices/", params)
        devices.extend(rows or [])

    parent_devices = [
        dev
        for dev in devices
        if isinstance(dev, dict)
        and isinstance(dev.get("device_type"), dict)
        and dev["device_type"].get("id") in parent_type_ids
    ]

    async def _hydrate_parent(dev: Dict[str, Any]) -> Dict[str, Any]:
        dev_id = dev.get("id")
        if not isinstance(dev_id, int):
            return dev
        device_bays, module_bays = await asyncio.gather(
            _fetch_device_bays(dev_id),
            _fetch_module_bays(dev_id),
        )
        return {
            **dev,
            "bay_occupancy": _compute_bay_occupancy(device_bays, module_bays),
            "device_bays": device_bays,
            "module_bays": module_bays,
        }

    hydrated = await asyncio.gather(*[_hydrate_parent(dev) for dev in parent_devices])
    installed_by_device_id: Dict[int, InstalledBayInfo] = {}
    for dev in hydrated:
        parent_id = dev.get("id")
        if not isinstance(parent_id, int):
            continue
        parent_name = dev.get("name")
        for bay in dev.get("device_bays") or []:
            if not isinstance(bay, dict):
                continue
            installed = bay.get("installed_device") if isinstance(bay.get("installed_device"), dict) else None
            child_id = (installed or {}).get("id")
            if child_id is None:
                continue
            try:
                child_id_int = int(child_id)
            except Exception:
                continue
            installed_by_device_id[child_id_int] = InstalledBayInfo(
                parent_device_id=parent_id,
                parent_name=parent_name,
                bay_name=str(bay.get("name") or bay.get("label") or bay.get("id")),
                bay_position=bay.get("position"),
            )
    return ListParentDevicesResponse(devices=hydrated, installed_by_device_id=installed_by_device_id)


@router.get("/bays/{device_id}", response_model=GetBaysResponse)
async def get_bays_for_parent(
    device_id: int,
    request: Request,
    project_id: Optional[str] = Query(None),
):
    """
    Return device bays and module bays for the given parent device, including occupancy.
    """
    project_id = _project_from_request(request, project_id)
    if not project_id:
        raise HTTPException(status_code=400, detail="Missing project id")
    device_bays, module_bays = await asyncio.gather(
        _fetch_device_bays(device_id),
        _fetch_module_bays(device_id),
    )
    netbox_device_map: Dict[int, str] = {}
    if project_id:
        project = load_project(project_id)
        if project:
            netbox_device_map = _project_netbox_device_map(project)
    return _summarize_bays(device_id, device_bays, module_bays, netbox_device_map)


@router.post("/bays/install", response_model=InstallBaysResponse)
async def install_child_device(req: InstallChildDeviceRequest, request: Request):
    """
    Create a child device or module and install it in the given bay.
    """
    bay_type = (req.bay_type or "").lower()
    if bay_type not in {"device", "module"}:
        raise HTTPException(status_code=400, detail="Invalid bay type")

    parent_device = await _fetch_device_detail(req.parent_device_id)
    site_obj = parent_device.get("site") or {}
    rack_obj = parent_device.get("rack") or {}
    location_obj = parent_device.get("location") or {}
    role_obj = parent_device.get("role") or {}
    tenant_obj = parent_device.get("tenant") or {}

    created_project_device: Optional[Dict[str, Any]] = None
    child_device_id: int | None = None

    if bay_type == "device":
        if req.device_type_id is None:
            raise HTTPException(status_code=400, detail="Missing device_type_id")
        device_payload: Dict[str, Any] = {
            "name": req.name,
            "device_type": req.device_type_id,
            "site": site_obj.get("id"),
            "rack": rack_obj.get("id"),
            "location": location_obj.get("id"),
            "role": role_obj.get("id"),
            "tenant": tenant_obj.get("id"),
        }
        if req.device_role_id is not None:
            device_payload["device_role"] = req.device_role_id
            device_payload["role"] = req.device_role_id
        device_payload = {k: v for k, v in device_payload.items() if v is not None}
        logger.debug(
            "Creating NetBox child device via MCP",
            extra={
                "payload": device_payload,
                "parent_id": req.parent_device_id,
                "bay_id": req.bay_id,
            },
        )
        try:
            created = await mcp_call_tool("netbox_create_device", {"payload": device_payload})
            _log_mcp_used("/api/netbox/bays/install[POST]", "netbox_create_device")
            created_device = unwrap_result(created)
        except Exception as exc:
            _log_rest_fallback("/api/netbox/bays/install[POST]", str(getattr(exc, "detail", exc)))
            created_device = await nb_post("/api/dcim/devices/", json=device_payload)

        device_id = created_device.get("id")
        if device_id is None:
            raise HTTPException(status_code=502, detail="Failed to create child device")
        child_device_id = int(device_id)
        try:
            await _mcp_patch(f"/dcim/device-bays/{req.bay_id}/", {"installed_device": device_id})
        except Exception:
            await nb_patch(f"/api/dcim/device-bays/{req.bay_id}/", json={"installed_device": device_id})
        try:
            nb_device = await _fetch_device_detail(int(device_id))
            created_project_device = await _import_netbox_device_to_project(str(req.project_id), nb_device)
        except Exception as exc:
            logger.warning(
                "Failed to import NetBox child device into project",
                extra={"event": "netbox.bay_child.import_failed", "device_id": device_id, "error": str(exc)},
            )
    else:
        if req.module_type_id is None:
            raise HTTPException(status_code=400, detail="Missing module_type_id")
        module_payload = {
            "module_bay": req.bay_id,
            "module_type": req.module_type_id,
        }
        try:
            created_module = await _mcp_post("/dcim/modules/", module_payload)
        except Exception as exc:
            _log_rest_fallback("/api/netbox/bays/install[POST]", str(getattr(exc, "detail", exc)))
            created_module = await nb_post("/api/dcim/modules/", json=module_payload)
        module_id = created_module.get("id")
        if module_id is None:
            raise HTTPException(status_code=502, detail="Failed to create module")
        try:
            await _mcp_patch(f"/dcim/module-bays/{req.bay_id}/", {"installed_module": module_id})
        except Exception:
            await nb_patch(f"/api/dcim/module-bays/{req.bay_id}/", json={"installed_module": module_id})

    device_bays, module_bays = await asyncio.gather(
        _fetch_device_bays(req.parent_device_id),
        _fetch_module_bays(req.parent_device_id),
    )
    netbox_device_map: Dict[int, str] = {}
    project = load_project(str(req.project_id))
    if project:
        netbox_device_map = _project_netbox_device_map(project)
    summary = _summarize_bays(req.parent_device_id, device_bays, module_bays, netbox_device_map)
    return {**summary.dict(), "created_device": created_project_device, "child_device_id": child_device_id}


@router.post("/devices/import")
async def import_device_to_project(req: ImportNetboxDeviceRequest, request: Request):
    project_id = _project_from_request(request, str(req.project_id))
    if not project_id:
        raise HTTPException(status_code=400, detail="Missing project id")
    device_ids: List[int] = []
    if req.device_id is not None:
        device_ids.append(int(req.device_id))
    if req.device_ids:
        device_ids.extend(int(device_id) for device_id in req.device_ids)
    if not device_ids:
        raise HTTPException(status_code=400, detail="Missing device id")

    created_devices: List[Dict[str, Any]] = []

    nb_devices: List[Dict[str, Any]] = []
    try:
        params = {"id": device_ids, "limit": max(len(device_ids), 1)}
        data = await mcp_call_tool("netbox_get_devices", params)
        _log_mcp_used("/api/netbox/devices/import[POST]", "netbox_get_devices")
        nb_devices = ExportPlannerClient._extract_results(unwrap_result(data))
    except Exception as exc:
        _log_rest_fallback("/api/netbox/devices/import[POST]", str(getattr(exc, "detail", exc)))
        nb_devices = await _nb_list_results("/api/dcim/devices/", {"id": device_ids, "limit": max(len(device_ids), 1)})

    nb_device_map: Dict[int, Dict[str, Any]] = {}
    for nb_device in nb_devices:
        nb_id = nb_device.get("id")
        if nb_id is None:
            continue
        try:
            nb_device_map[int(nb_id)] = nb_device
        except Exception:
            continue

    for device_id in device_ids:
        nb_device = nb_device_map.get(device_id)
        if not nb_device:
            nb_device = await _fetch_device_detail(device_id)
        created_device = await _import_netbox_device_to_project(project_id, nb_device, canvas_key=req.canvas_key)
        if not created_device:
            raise HTTPException(status_code=502, detail="Failed to import NetBox device into project")
        created_devices.append(created_device)

    project = load_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"project": project, "devices": created_devices}


class NetboxSyncBody(BaseModel):
    siteSlugs: Optional[List[str]] = Field(default=None, alias="siteSlugs")
    includeDevices: bool = True
    includeCables: bool = True
    projectId: Optional[str] = Field(default=None, alias="projectId")

    class Config:
        allow_population_by_field_name = True


@router.post("/sync")
async def sync_netbox_registry(
    request: Request, body: NetboxSyncBody = Body(default_factory=NetboxSyncBody)
):
    if not is_db_enabled():
        raise HTTPException(status_code=503, detail="Database caching is disabled; enable USE_DB to sync NetBox registry")

    project_id = _project_from_request(request, body.projectId)
    site_filter = {str(s).strip().lower() for s in (body.siteSlugs or []) if str(s).strip()}

    if project_id:
        _clear_registry(project_id)

    synced_at = datetime.now(timezone.utc).isoformat()
    summary: Dict[str, Any] = {"synced_at": synced_at}
    allowed_site_ids: set[int] = set()
    tasks = [
        ("manufacturers", "netbox_get_manufacturers", _normalize_manufacturer_payload, {"limit": 1000}),
        ("device_types", "netbox_get_device_types", _normalize_device_type_payload, {"limit": 1000}),
        ("device_roles", "netbox_get_device_roles", _normalize_role_payload, {"limit": 1000}),
        ("sites", "netbox_get_sites", _normalize_site_payload, {"limit": 1000}),
        ("locations", "netbox_get_locations", _normalize_location_payload, {"limit": 1000}),
        ("racks", "netbox_get_racks", _normalize_rack_payload, {"limit": 1000}),
    ]

    for key, tool, normalizer, params in tasks:
        try:
            data = await mcp_call_tool(tool, params)
            _log_mcp_used("/api/netbox/sync", tool)
            normalized = _normalize_payload_list(unwrap_result(data), normalizer)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Failed to sync {key}: {exc}") from exc

        rows = normalized.get("results") or []
        if site_filter:
            if key == "sites":
                rows = [
                    r
                    for r in rows
                    if ((r.get("slug") or r.get("name") or "")).strip().lower() in site_filter
                ]
                allowed_site_ids = {r.get("id") for r in rows if r.get("id") is not None}
            elif key == "locations":
                rows = [
                    r
                    for r in rows
                    if (
                        ((r.get("site") or {}).get("slug") or "").strip().lower() in site_filter
                        or (allowed_site_ids and r.get("site_id") in allowed_site_ids)
                    )
                ]
            elif key == "racks":
                rows = [r for r in rows if not allowed_site_ids or r.get("site_id") in allowed_site_ids]
        filtered_payload = {"count": len(rows), "results": rows}
        _upsert_registry(key, rows, project_id)
        summary[key] = len(rows)

        # Prime metadata cache with fresh values
        cache_key = _metadata_cache_key(key, {**(params or {}), "project_id": project_id or "global"})
        _metadata_cache_set(cache_key, filtered_payload)

    return summary


@router.get("/preview-sync")
async def preview_sync(
    request: Request,
    project_id: Optional[str] = Query(None),
) -> Dict[str, Any]:
    project_id = _project_from_request(request, project_id)

    async def _fetch(tool: str, path: str, normalizer) -> List[Dict[str, Any]]:
        params = {"limit": 1000}
        try:
            data = await mcp_call_tool(tool, params)
            _log_mcp_used("/api/netbox/preview-sync", tool)
            normalized = _normalize_payload_list(unwrap_result(data), normalizer)
            return normalized.get("results") or []
        except Exception as exc:
            try:
                raw = await nb_get(path, params=params)
                normalized = _normalize_payload_list(raw, normalizer)
                return normalized.get("results") or []
            except Exception:
                raise HTTPException(status_code=502, detail=f"Failed to preview {path}: {exc}")

    sites = await _fetch("netbox_get_sites", "/api/dcim/sites/", _normalize_site_payload)
    locations = await _fetch("netbox_get_locations", "/api/dcim/locations/", _normalize_location_payload)
    racks = await _fetch("netbox_get_racks", "/api/dcim/racks/", _normalize_rack_payload)
    manufacturers = await _fetch(
        "netbox_get_manufacturers", "/api/dcim/manufacturers/", _normalize_manufacturer_payload
    )
    roles = await _fetch("netbox_get_device_roles", "/api/dcim/device-roles/", _normalize_role_payload)
    device_types = await _fetch(
        "netbox_get_device_types", "/api/dcim/device-types/", _normalize_device_type_payload
    )

    try:
        devices = await _nb_list_results("/api/dcim/devices/", {"limit": 2000})
    except Exception:
        devices = []
    try:
        cables = await _nb_list_results("/api/dcim/cables/", {"limit": 2000})
    except Exception:
        cables = []

    # Build device_id -> site mapping for cable site lookups
    # (NetBox cable terminations only include device ID, not full site info)
    device_id_to_site: Dict[int, Dict[str, Any]] = {}
    for dev in devices:
        if not isinstance(dev, dict):
            continue
        dev_id = dev.get("id")
        dev_site = dev.get("site")
        if dev_id is not None and dev_site:
            device_id_to_site[dev_id] = dev_site

    # Build site_map with both integer and string keys for robust lookup
    site_map: Dict[Any, Dict[str, Any]] = {}
    site_by_slug: Dict[str, Dict[str, Any]] = {}
    site_by_name: Dict[str, Dict[str, Any]] = {}
    for s in sites:
        if not isinstance(s, dict):
            continue
        sid = s.get("id")
        slug = s.get("slug")
        name = s.get("name")
        site_info = {"id": sid, "slug": slug, "name": name}
        if sid is not None:
            site_map[sid] = site_info
            # Also store with string key for robustness
            site_map[str(sid)] = site_info
        if slug:
            site_by_slug[str(slug).lower()] = site_info
        if name:
            site_by_name[str(name).lower()] = site_info

    def _canonical_site(obj: Any) -> Optional[Dict[str, Any]]:
        # Handle case where site is just an integer ID
        if isinstance(obj, (int, float)):
            cached = site_map.get(int(obj)) or site_map.get(str(int(obj)))
            if cached:
                return {"id": cached.get("id"), "slug": cached.get("slug"), "name": cached.get("name")}
            return {"id": int(obj), "slug": None, "name": None}
        # Handle case where site is a string (could be slug, name, or stringified ID)
        if isinstance(obj, str):
            obj_lower = obj.strip().lower()
            # Try slug lookup first
            if obj_lower in site_by_slug:
                cached = site_by_slug[obj_lower]
                return {"id": cached.get("id"), "slug": cached.get("slug"), "name": cached.get("name")}
            # Try name lookup
            if obj_lower in site_by_name:
                cached = site_by_name[obj_lower]
                return {"id": cached.get("id"), "slug": cached.get("slug"), "name": cached.get("name")}
            # Try as ID
            try:
                sid = int(obj)
                cached = site_map.get(sid)
                if cached:
                    return {"id": cached.get("id"), "slug": cached.get("slug"), "name": cached.get("name")}
            except ValueError:
                pass
            return {"id": None, "slug": obj, "name": None}
        if not isinstance(obj, dict):
            return None
        sid = obj.get("id")
        # Try ID lookup with both int and string keys
        cached = None
        if sid is not None:
            cached = site_map.get(sid) or site_map.get(str(sid))
            if sid != int(sid) if isinstance(sid, float) else False:
                pass
            elif isinstance(sid, str):
                try:
                    cached = cached or site_map.get(int(sid))
                except ValueError:
                    pass
        slug = obj.get("slug") or (cached or {}).get("slug")
        name = obj.get("name") or (cached or {}).get("name")
        # If no slug/name from object, try lookup by slug/name in our maps
        if not slug and not name and sid is None:
            return None
        if sid is None and cached:
            sid = cached.get("id")
        return {"id": sid, "slug": slug, "name": name}

    def _site_key(site_obj: Any) -> Optional[str]:
        # If already a canonical dict with slug/name/id, extract key directly
        if isinstance(site_obj, dict):
            key = site_obj.get("slug") or site_obj.get("name") or site_obj.get("id")
            if key is not None:
                return str(key).strip().lower() or None
        # Otherwise canonicalize first
        canonical = _canonical_site(site_obj)
        if not canonical:
            return None
        key = canonical.get("slug") or canonical.get("name") or canonical.get("id")
        if key is None:
            return None
        # Normalize to lowercase for consistent matching
        return str(key).strip().lower() or None

    by_site: Dict[str, Dict[str, Any]] = {}
    for s in sites:
        canonical = _canonical_site(s)
        if not canonical:
            continue
        key = _site_key(canonical)
        if not key:
            continue
        by_site[key] = {
            "site": canonical,
            "counts": {"locations": 0, "racks": 0, "devices": 0, "cables": 0},
            "locations": [],
        }

    def _ensure_bucket(obj: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        site_obj = obj.get("site") if isinstance(obj, dict) else None
        canonical = _canonical_site(site_obj)
        if not canonical:
            return None
        key = _site_key(canonical)
        if not key:
            return None
        bucket = by_site.get(key)
        if not bucket:
            bucket = {
                "site": canonical,
                "counts": {"locations": 0, "racks": 0, "devices": 0, "cables": 0},
                "locations": [],
            }
            by_site[key] = bucket
        return bucket

    for loc in locations or []:
        bucket = None
        if loc.get("site"):
            canonical_site = _canonical_site(loc.get("site"))
            if canonical_site:
                bucket = _ensure_bucket({"site": canonical_site})
        elif loc.get("site_id"):
            bucket = _ensure_bucket({"site": {"id": loc.get("site_id")}})
        if bucket:
            bucket["counts"]["locations"] += 1
            bucket["locations"].append(loc)

    for rack in racks or []:
        bucket = None
        if rack.get("site"):
            canonical_site = _canonical_site(rack.get("site"))
            if canonical_site:
                bucket = _ensure_bucket({"site": canonical_site})
        elif rack.get("site_id"):
            bucket = _ensure_bucket({"site": {"id": rack.get("site_id")}})
        if bucket:
            bucket["counts"]["racks"] += 1

    for dev in devices or []:
        if not isinstance(dev, dict):
            continue
        bucket = _ensure_bucket(dev)
        if bucket:
            bucket["counts"]["devices"] += 1

    for cable in cables or []:
        if not isinstance(cable, dict):
            continue
        # NetBox cable terminations have nested structure:
        # termination.object.device.site or termination.object.site
        # Note: Nested device objects often don't include full site info,
        # so we use device_id_to_site map built from the full device list
        terminations = cable.get("a_terminations") or cable.get("terminations") or cable.get("b_terminations") or []
        site_obj = None
        if terminations and isinstance(terminations, list):
            for term in terminations:
                if not isinstance(term, dict):
                    continue
                obj = term.get("object") or {}
                if isinstance(obj, dict):
                    device = obj.get("device") or {}
                    if isinstance(device, dict):
                        # First try to get site directly from nested device
                        if device.get("site"):
                            site_obj = device.get("site")
                            break
                        # If not present, look up device by ID in our pre-fetched devices
                        device_id = device.get("id")
                        if device_id is not None and device_id in device_id_to_site:
                            site_obj = device_id_to_site[device_id]
                            break
                    # Or directly from object.site (for some termination types)
                    if obj.get("site"):
                        site_obj = obj.get("site")
                        break
                # Fallback: try termination.site directly
                if term.get("site"):
                    site_obj = term.get("site")
                    break
        if site_obj:
            bucket = _ensure_bucket({"site": site_obj})
            if bucket:
                bucket["counts"]["cables"] += 1

    # Get SoT DB (local database) counts
    sot_db_totals = {
        "sites": 0,
        "locations": 0,
        "racks": 0,
        "manufacturers": 0,
        "roles": 0,
        "device_types": 0,
        "devices": 0,
        "cables": 0,
    }
    if is_db_enabled():
        SessionLocal = get_sessionmaker()
        if SessionLocal:
            with SessionLocal() as session:
                sot_db_totals["sites"] = _registry_repo.count_sites(session, project_id)
                sot_db_totals["locations"] = _registry_repo.count_locations(session, project_id)
                sot_db_totals["racks"] = _registry_repo.count_racks(session, project_id)
                sot_db_totals["manufacturers"] = _registry_repo.count_manufacturers(session, project_id)
                sot_db_totals["roles"] = _registry_repo.count_device_roles(session, project_id)
                sot_db_totals["device_types"] = _registry_repo.count_device_types(session, project_id)

    # Count devices and cables from project state
    if project_id:
        project = load_project(project_id)
        if project and project.get("state"):
            state = project["state"]
            sot_db_totals["devices"] = len(state.get("devices") or [])
            sot_db_totals["cables"] = len(state.get("cables") or [])

    return {
        "project_id": project_id,
        "sites": list(by_site.values()),
        "totals": {
            "sites": len(sites),
            "locations": len(locations),
            "racks": len(racks),
            "manufacturers": len(manufacturers),
            "roles": len(roles),
            "device_types": len(device_types),
            "devices": len(devices),
            "cables": len(cables),
        },
        "sot_db_totals": sot_db_totals,
    }


async def _fetch_device_type_templates(kind: str, device_type_id: int) -> List[Dict[str, Any]]:
    tool_map = {
        "interface": "netbox_get_interface_templates",
        "rear_port": "netbox_get_rear_port_templates",
        "front_port": "netbox_get_front_port_templates",
        "power_port": "netbox_get_power_port_templates",
    }
    rest_map = {
        "interface": "/api/dcim/interface-templates/",
        "rear_port": "/api/dcim/rear-port-templates/",
        "front_port": "/api/dcim/front-port-templates/",
        "power_port": "/api/dcim/power-port-templates/",
    }

    params = {"device_type_id": device_type_id, "limit": 2000}
    tool = tool_map.get(kind)
    if tool:
        try:
            data = await mcp_call_tool(tool, params)
            _log_mcp_used(f"device-type-{kind}-templates", tool)
            payload = unwrap_result(data)
            if isinstance(payload, dict):
                if "results" in payload:
                    return payload.get("results") or []
                if "data" in payload and isinstance(payload.get("data"), list):
                    return payload.get("data") or []
            if isinstance(payload, list):
                return payload
        except HTTPException:
            pass

    rest_path = rest_map.get(kind)
    if rest_path:
        try:
            return await _nb_list_results(rest_path, params)
        except Exception as exc:
            logger.debug("Failed REST fetch for templates", extra={"event": "netbox.templates.rest_fallback", "error": str(exc), "kind": kind})
            return []
    return []


def _normalize_template_row(row: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(row, dict):
        return {}
    raw_desc = row.get("description")
    direction = _infer_direction(raw_desc)
    return {
        "id": row.get("id"),
        "name": row.get("name"),
        "type": _template_type(row.get("type")),
        "description": raw_desc,
        "label": row.get("label"),
        "direction": direction,
        "rear_port": row.get("rear_port"),
        "rear_port_template": row.get("rear_port_template") or row.get("rear_port"),
    }


@router.get("/device-type-components/{device_type_id}")
async def get_device_type_components(device_type_id: int):
    interfaces = await _fetch_device_type_templates("interface", device_type_id)
    rear_ports = await _fetch_device_type_templates("rear_port", device_type_id)
    front_ports = await _fetch_device_type_templates("front_port", device_type_id)
    power_ports = await _fetch_device_type_templates("power_port", device_type_id)

    return {
        "interfaces": [_normalize_template_row(r) for r in interfaces or []],
        "rear_ports": [_normalize_template_row(r) for r in rear_ports or []],
        "front_ports": [_normalize_template_row(r) for r in front_ports or []],
        "power_ports": [_normalize_template_row(r) for r in power_ports or []],
    }


@router.delete("/device-type-components/{component_id}")
async def delete_device_type_component(component_id: int):
    paths = [
        f"/api/dcim/interface-templates/{component_id}/",
        f"/api/dcim/rear-port-templates/{component_id}/",
        f"/api/dcim/front-port-templates/{component_id}/",
        f"/api/dcim/power-port-templates/{component_id}/",
    ]
    last_error: Optional[Exception] = None
    for path in paths:
        try:
            await nb_delete(path)
            logger.info(
                "Deleted device type component",
                extra={"event": "netbox.device_type_component.delete", "component_id": component_id, "path": path},
            )
            return {"ok": True, "deleted": component_id, "path": path}
        except Exception as exc:
            last_error = exc
            continue
    if last_error:
        raise last_error
    raise HTTPException(502, "Unable to delete component")


async def fetch_device_types(limit: int = 200, manufacturer: Optional[str] = None, model_ic: Optional[str] = None):
    """Helper for internal callers needing the raw device type list."""

    payload = await list_device_types(limit=limit, manufacturer=manufacturer, model_ic=model_ic)
    if isinstance(payload, dict):
        for key in ("results", "result", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                return value
        return []
    if isinstance(payload, list):
        return payload
    return []

async def _fetch_device_ports(dev_id: int) -> tuple[list[Dict[str, Any]], list[Dict[str, Any]], list[Dict[str, Any]]]:
    try:
        ints = unwrap_result(
            await mcp_call_tool("netbox_get_interfaces", {"device_id": dev_id, "all": True})
        ).get("results", [])
    except HTTPException:
        ints = await _nb_list_results("/api/dcim/interfaces/", {"device_id": dev_id, "limit": 2000})

    try:
        fps = unwrap_result(
            await mcp_call_tool("netbox_get_front_ports", {"device_id": dev_id, "all": True})
        ).get("results", [])
    except HTTPException:
        fps = await _nb_list_results("/api/dcim/front-ports/", {"device_id": dev_id, "limit": 2000})

    try:
        rps = unwrap_result(
            await mcp_call_tool("netbox_get_rear_ports", {"device_id": dev_id, "all": True})
        ).get("results", [])
    except HTTPException:
        rps = await _nb_list_results("/api/dcim/rear-ports/", {"device_id": dev_id, "limit": 2000})

    return ints, fps, rps


def _port_direction(description: Any, default: str = "IN") -> str:
    direction = _infer_direction(description)
    if direction:
        return direction
    return default


def _port_type(raw: Any) -> str:
    if isinstance(raw, dict):
        raw = raw.get("value") or raw.get("slug") or raw.get("name") or raw.get("label")
    return (str(raw or "GEN").strip() or "GEN").upper()


def _template_type(raw: Any) -> str:
    if isinstance(raw, dict):
        raw = raw.get("value") or raw.get("slug") or raw.get("name") or raw.get("label")
    return (str(raw or "").strip() or "").lower()


def _natural_sort_key(name: str) -> tuple:
    """
    Extract sorting key from port name for natural ordering.
    "SDI 1" -> ("SDI ", 1), "SDI 24" -> ("SDI ", 24), "ETH 10" -> ("ETH ", 10)
    This ensures numeric suffixes are sorted numerically (1 < 2 < 10 < 24).
    """
    match = re.match(r'^(.*?)(\d+)\s*$', name or "")
    if match:
        prefix = match.group(1)
        number = int(match.group(2))
        return (prefix, number)
    return (name or "", 0)


def _map_nb_ports(
    interfaces: list[Dict[str, Any]],
    front_ports: list[Dict[str, Any]],
    rear_ports: list[Dict[str, Any]],
) -> list[Dict[str, Any]]:
    ports: list[Dict[str, Any]] = []

    for iface in interfaces or []:
        pid = iface.get("id") or iface.get("name") or f"iface-{len(ports)+1}"
        ports.append(
            {
                "id": f"if-{pid}",
                "name": iface.get("name") or str(pid),
                "type": _port_type(iface.get("type")),
                "direction": _port_direction(iface.get("description")),
            }
        )

    for rp in rear_ports or []:
        pid = rp.get("id") or rp.get("name") or f"rear-{len(ports)+1}"
        ports.append(
            {
                "id": f"rp-{pid}",
                "name": rp.get("name") or str(pid),
                "type": _port_type(rp.get("type")),
                "direction": _port_direction(rp.get("description")),
            }
        )

    for fp in front_ports or []:
        pid = fp.get("id") or fp.get("name") or f"front-{len(ports)+1}"
        ports.append(
            {
                "id": f"fp-{pid}",
                "name": fp.get("name") or str(pid),
                "type": _port_type(fp.get("type")),
                "direction": _port_direction(fp.get("description")),
            }
        )

    # Sort ports by direction (IN before OUT) and then by natural numeric order.
    # This ensures port numbering goes 1, 2, 3... from top to bottom on the device box.
    direction_order = {"IN": 0, "OUT": 1}
    ports.sort(key=lambda p: (direction_order.get(p.get("direction"), 2), _natural_sort_key(p.get("name", ""))))

    return ports


def _normalize_nb_role(role: Any) -> Optional[Dict[str, Any]]:
    if role is None:
        return None
    if isinstance(role, dict):
        name = role.get("name") or role.get("slug") or role.get("label") or role.get("display")
        slug = role.get("slug") or role.get("name")
        color = role.get("color") or role.get("colour")
        return {**role, "name": name, "slug": slug, "color": color}
    if isinstance(role, str):
        return {"name": role, "slug": role}
    if isinstance(role, int):
        return {"id": role}
    return None


def _normalize_nb_manufacturer(manufacturer: Any) -> Optional[Dict[str, Any]]:
    if manufacturer is None:
        return None
    if isinstance(manufacturer, dict):
        name = manufacturer.get("name") or manufacturer.get("slug") or manufacturer.get("label") or manufacturer.get("display")
        slug = manufacturer.get("slug") or manufacturer.get("name")
        return {**manufacturer, "name": name, "slug": slug}
    if isinstance(manufacturer, str):
        return {"name": manufacturer, "slug": manufacturer}
    if isinstance(manufacturer, int):
        return {"id": manufacturer}
    return None


def _normalize_nb_device_type(device_type: Any) -> Optional[Dict[str, Any]]:
    if device_type is None:
        return None
    if isinstance(device_type, dict):
        model = device_type.get("model") or device_type.get("name") or device_type.get("slug") or device_type.get("display")
        slug = device_type.get("slug") or device_type.get("model") or device_type.get("name")
        name = device_type.get("name") or model or slug
        return {**device_type, "model": model, "slug": slug, "name": name}
    if isinstance(device_type, str):
        return {"model": device_type, "name": device_type, "slug": device_type}
    if isinstance(device_type, int):
        return {"id": device_type}
    return None


def _ensure_unique_device_id(existing_ids: set[str], base_id: str) -> str:
    base = base_id.strip() or "netbox-device"
    candidate = base
    suffix = 2
    while candidate in existing_ids:
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def _project_netbox_device_map(project: Dict[str, Any]) -> Dict[int, str]:
    state = project.get("state") if isinstance(project, dict) else None
    devices = (state or {}).get("devices") if isinstance(state, dict) else None
    if not isinstance(devices, list):
        return {}
    mapping: Dict[int, str] = {}
    for device in devices:
        nb_id = _extract_netbox_device_id(device)
        if nb_id is None or nb_id in mapping:
            continue
        mapping[nb_id] = str(device.get("id"))
    return mapping


def _extract_netbox_device_id(device: Any) -> Optional[int]:
    if not isinstance(device, dict):
        return None
    for key in ("netboxDeviceId", "netbox_device_id"):
        candidate = device.get(key)
        if candidate is not None:
            try:
                return int(candidate)
            except Exception:
                return None
    netbox = device.get("netbox")
    if isinstance(netbox, dict) and netbox.get("id") is not None:
        try:
            return int(netbox.get("id"))
        except Exception:
            return None
    return None


def _find_device_by_netbox_id(devices: List[Dict[str, Any]], netbox_id: Optional[int]) -> Optional[Dict[str, Any]]:
    if netbox_id is None:
        return None
    for device in devices:
        nb_id = _extract_netbox_device_id(device)
        if nb_id == netbox_id:
            return device
    return None


async def _import_netbox_device_to_project(
    project_id: str,
    nb_device: Dict[str, Any],
    canvas_key: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    project = load_project(project_id)
    if not project:
        return None

    state = project.setdefault("state", {})
    state_devices = state.get("devices")
    if not isinstance(state_devices, list):
        state_devices = []
        state["devices"] = state_devices
    graphs = state.get("graphsByCanvas")
    if not isinstance(graphs, dict):
        graphs = {}
        state["graphsByCanvas"] = graphs
    master_graph = graphs.get("master")
    if not isinstance(master_graph, dict):
        master_graph = {"devices": []}
        graphs["master"] = master_graph
    master_devices = master_graph.get("devices")
    if not isinstance(master_devices, list):
        master_devices = []
        master_graph["devices"] = master_devices
    effective_canvas_key = canvas_key or "master"
    target_graph = master_graph
    target_path = "graphsByCanvas.master"
    if effective_canvas_key != "master":
        layers_graphs = graphs.get("layers")
        if not isinstance(layers_graphs, dict):
            layers_graphs = {}
            graphs["layers"] = layers_graphs
        target_graph = layers_graphs.get(effective_canvas_key)
        if not isinstance(target_graph, dict):
            target_graph = {"devices": [], "connections": []}
            layers_graphs[effective_canvas_key] = target_graph
        target_path = f"graphsByCanvas.layers.{effective_canvas_key}"
    target_devices = target_graph.get("devices")
    if not isinstance(target_devices, list):
        target_devices = []
        target_graph["devices"] = target_devices

    devices_for_lookup = master_devices or state_devices
    if devices_for_lookup is None:
        devices_for_lookup = []
    existing_ids = {
        str(d.get("id")) for d in devices_for_lookup if isinstance(d, dict) and d.get("id")
    }

    nb_id = nb_device.get("id")
    nb_id_int = None
    try:
        nb_id_int = int(nb_id) if nb_id is not None else None
    except Exception:
        nb_id_int = None

    existing = _find_device_by_netbox_id(devices_for_lookup, nb_id_int)
    base_name = str(nb_device.get("name") or nb_device.get("display") or f"netbox-{nb_id}").strip()
    device_id = existing.get("id") if existing else _ensure_unique_device_id(existing_ids, base_name)

    role = _normalize_nb_role(nb_device.get("role") or nb_device.get("device_role"))
    device_type = _normalize_nb_device_type(nb_device.get("device_type"))
    manufacturer = _normalize_nb_manufacturer(nb_device.get("manufacturer") or (device_type or {}).get("manufacturer"))
    role_color = (role or {}).get("color") or (role or {}).get("colour")
    if not role_color and isinstance(nb_device.get("role"), dict):
        role_color = (nb_device.get("role") or {}).get("color") or (nb_device.get("role") or {}).get("colour")
    # Fallback: look up role color from registry if not in device detail
    if not role_color:
        role_id = (role or {}).get("id")
        if role_id is not None:
            role_color = _lookup_role_color_from_registry(int(role_id), project_id)
    parent_device = nb_device.get("parent_device") if isinstance(nb_device.get("parent_device"), dict) else None
    site = nb_device.get("site") if isinstance(nb_device.get("site"), dict) else None
    location = nb_device.get("location") if isinstance(nb_device.get("location"), dict) else None
    rack = nb_device.get("rack") if isinstance(nb_device.get("rack"), dict) else None
    if not site and isinstance((parent_device or {}).get("site"), dict):
        site = (parent_device or {}).get("site")
    if not location and isinstance((parent_device or {}).get("location"), dict):
        location = (parent_device or {}).get("location")
    if not rack and isinstance((parent_device or {}).get("rack"), dict):
        rack = (parent_device or {}).get("rack")
    site_id = nb_device.get("site_id") or (site or {}).get("id")
    location_id = nb_device.get("location_id") or (location or {}).get("id")
    rack_id = nb_device.get("rack_id") or (rack or {}).get("id")
    u_height = (device_type or {}).get("u_height")
    if u_height is None:
        u_height = nb_device.get("u_height")
    try:
        u_height = int(u_height) if u_height is not None else None
    except Exception:
        u_height = (
            (device_type or {}).get("u_height")
            if (device_type or {}).get("u_height") is not None
            else nb_device.get("u_height")
        )

    ports = nb_device.get("ports")
    if ports is None and nb_id_int is not None:
        try:
            ints, fps, rps = await _fetch_device_ports(nb_id_int)
            ports = _map_nb_ports(ints, fps, rps)
        except Exception:
            ports = None

    device_payload = dict(existing or {})
    device_payload.update(
        {
            "id": device_id,
            "name": base_name,
            "customName": base_name,
            "type": (role or {}).get("slug")
            or (role or {}).get("name")
            or (device_type or {}).get("model")
            or (device_type or {}).get("name")
            or "device",
            "netboxDeviceId": nb_id_int,
            "netbox_device_id": nb_id_int,
            "role": (role or {}).get("slug") or (role or {}).get("name") or device_payload.get("role"),
            "manufacturer": (manufacturer or {}).get("name")
            or (manufacturer or {}).get("slug")
            or device_payload.get("manufacturer"),
            "model": (device_type or {}).get("model") or (device_type or {}).get("name") or device_payload.get("model"),
            "deviceTypeId": (device_type or {}).get("id") or device_payload.get("deviceTypeId"),
            "uHeight": u_height if u_height is not None else device_payload.get("uHeight"),
            "u_height": u_height if u_height is not None else device_payload.get("u_height"),
            "color": device_payload.get("color") or role_color or device_payload.get("netboxRoleColor"),
            "netboxRoleColor": role_color or device_payload.get("netboxRoleColor"),
            "netbox": {
                **(device_payload.get("netbox") or {}),
                "id": nb_id_int,
                "name": base_name,
                "role": role,
                "deviceRoleId": (role or {}).get("id"),
                "manufacturer": manufacturer,
                "manufacturerId": (manufacturer or {}).get("id"),
                "deviceType": device_type,
                "deviceTypeId": (device_type or {}).get("id"),
                "site": site,
                "siteId": site_id,
                "location": location,
                "locationId": location_id,
                "rack": rack,
                "rackId": rack_id,
                "parentDevice": parent_device,
                "deviceBay": nb_device.get("device_bay"),
            },
        }
    )
    if ports is not None:
        device_payload["ports"] = ports

    if parent_device and device_payload.get("parentDeviceId") is None:
        parent_netbox_id = parent_device.get("id")
        parent_netbox_id_int = None
        try:
            parent_netbox_id_int = int(parent_netbox_id) if parent_netbox_id is not None else None
        except Exception:
            parent_netbox_id_int = None
        parent_match = _find_device_by_netbox_id(devices_for_lookup, parent_netbox_id_int)
        if parent_match:
            device_payload["parentDeviceId"] = parent_match.get("id")
        else:
            parent_name = parent_device.get("name")
            if parent_name:
                device_payload["parentDeviceId"] = str(parent_name)
            else:
                device_payload["parentDeviceId"] = str(parent_device.get("id") or "")

    parent_bay = nb_device.get("device_bay") or {}
    if parent_bay and device_payload.get("parentBayId") is None:
        device_payload["parentBayId"] = str(parent_bay.get("id") or parent_bay.get("name") or "")

    def _has_number(value: Any) -> bool:
        return isinstance(value, (int, float)) and not math.isnan(value)

    target_match = any(str(item.get("id")) == str(device_id) for item in target_devices)
    needs_placement = not target_match or not all(
        _has_number(device_payload.get(key)) for key in ("x", "y", "w", "h")
    )
    if needs_placement:
        index = len(existing_ids)
        col = index % 4
        row = index // 4
        device_payload.setdefault("x", 60 + col * 260)
        device_payload.setdefault("y", 60 + row * 160)
        device_payload.setdefault("w", 200)
        device_payload.setdefault("h", 100)
        device_payload.setdefault("ports", ports or [])

    def _upsert(devices_list: List[Dict[str, Any]]) -> None:
        for idx, item in enumerate(devices_list):
            if str(item.get("id")) == str(device_id):
                devices_list[idx] = device_payload
                return
        devices_list.append(device_payload)

    before_len = len(state_devices)
    _upsert(state_devices)
    _upsert(master_devices)
    _upsert(target_devices)
    logger.info(
        "NetBox import: project=%s nb_id=%s name=%s device_id=%s existing=%s needs_placement=%s devices_before=%d devices_after=%d canvas_key=%s target_path=%s master_count_after=%d target_count_after=%d",
        project_id,
        nb_id_int,
        base_name,
        device_id,
        bool(existing),
        needs_placement,
        before_len,
        len(state_devices),
        effective_canvas_key,
        target_path,
        len(master_devices),
        len(target_devices),
    )

    _commit_project_change(project, bump_version=True, snapshot=True)
    return device_payload


@router.get("/devices-by-site")
async def list_devices_by_site(
    site: str,
    limit: int = 200,
    include_ports: bool = False,
    lazy_ports: bool = True,
):
    """
    Get devices for a site.

    Args:
        site: Site ID or slug
        limit: Max devices to return
        include_ports: Whether to include port data
        lazy_ports: If True (default), return device list without ports (ports fetched
                    separately per device via /device/{id}/ports). When False, fetch
                    ports for all devices upfront (can cause large payloads / 413 errors).
    """
    try:
        params = _page_params(limit, {"site": site})
        data = await mcp_call_tool("netbox_get_devices", params)
        payload: Any = unwrap_result(data)
    except HTTPException as e:
        try:
            params = _page_params(limit, {"site": site})
            payload = await nb_get("/api/dcim/devices/", params=params)
        except Exception:
            raise e

    if not include_ports:
        return payload

    results = []
    container: Dict[str, Any]
    if isinstance(payload, dict):
        for key in ("results", "result", "data"):
            if isinstance(payload.get(key), list):
                results = payload[key]
                break
        container = payload
    elif isinstance(payload, list):
        results = payload
        container = {"results": payload}
    else:
        # unknown shape; return as-is
        return payload

    # Lazy loading mode: return devices without ports (frontend fetches ports on-demand)
    if lazy_ports:
        logger.info(
            "Returning %d devices without ports (lazy loading enabled)",
            len(results),
            extra={"event": "netbox.devices_by_site_lazy", "device_count": len(results)},
        )
        for dev in results:
            if isinstance(dev, dict):
                dev["ports"] = None  # Signal that ports need to be fetched separately
        return container

    # Non-lazy mode: fetch all ports upfront (original behavior, can cause 413 errors)
    logger.info(
        "Fetching ports for %d devices (lazy_ports=False)",
        len(results),
        extra={"event": "netbox.devices_by_site_eager", "device_count": len(results)},
    )

    for dev in results:
        if not isinstance(dev, dict):
            continue
        dev_id = dev.get("id") if isinstance(dev, dict) else None
        if not isinstance(dev_id, int):
            dev["ports"] = []
            continue
        try:
            ints, fps, rps = await _fetch_device_ports(dev_id)
            dev["ports"] = _map_nb_ports(ints, fps, rps)
            logger.debug(
                "Fetched ports for device %s (%s)",
                dev.get("name") or dev_id,
                dev_id,
                extra={
                    "event": "netbox.device_ports",
                    "device_id": dev_id,
                    "device": dev.get("name"),
                    "interfaces": len(ints),
                    "front_ports": len(fps),
                    "rear_ports": len(rps),
                },
            )
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning(
                "Failed to fetch ports for device %s (%s): %s",
                dev.get("name") or dev_id,
                dev_id,
                exc,
                extra={"event": "netbox.device_ports_failed", "device_id": dev_id},
            )
            dev["ports"] = []

        try:
            dev["device_bays"] = await _nb_list_results(
                "/api/dcim/device-bays/", {"device_id": dev_id, "limit": 2000}
            )
        except Exception:
            dev["device_bays"] = []

        try:
            dev["module_bays"] = await _nb_list_results(
                "/api/dcim/module-bays/", {"device_id": dev_id, "limit": 2000}
            )
        except Exception:
            dev["module_bays"] = []

    return container


@router.get("/device/{device_id}/ports")
async def get_device_ports(device_id: int):
    """
    Fetch ports for a single device on-demand (lazy loading).
    Called when user adds device to canvas from master view.

    Returns:
        device_id: The device ID
        ports: List of ports (interfaces + front_ports + rear_ports) in Leonardo format
    """
    try:
        ints, fps, rps = await _fetch_device_ports(device_id)
        ports = _map_nb_ports(ints, fps, rps)

        logger.info(
            "Fetched %d ports for device %d (lazy load)",
            len(ports),
            device_id,
            extra={
                "event": "netbox.device_ports_lazy",
                "device_id": device_id,
                "port_count": len(ports),
                "interfaces": len(ints),
                "front_ports": len(fps),
                "rear_ports": len(rps),
            },
        )

        return {"device_id": device_id, "ports": ports}

    except HTTPException:
        raise
    except Exception as exc:
        logger.error(
            "Failed to fetch ports for device %d: %s",
            device_id,
            exc,
            extra={"event": "netbox.device_ports_lazy_failed", "device_id": device_id},
        )
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch ports for device {device_id}: {str(exc)}",
        )


@router.get("/locations")
async def list_locations(
    request: Request,
    site: Optional[str] = Query(None, description="Site slug or name"),
    limit: Optional[int] = Query(None, ge=1, le=1000),
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    """
    List locations for a given site (site can be slug or name).
    Returns a flat list to match the frontend expectation.
    """
    project_id = _project_from_request(request, project_id)
    site_key = (site or "").strip()
    resolved_limit = limit or 500
    cache_key = _metadata_cache_key(
        "locations", {"site": site_key or "*", "limit": resolved_limit, "project_id": project_id or "global"}
    )

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(
            lambda session, pid=None: _registry_repo.list_locations(session, site_key or None, project_id=pid),
            project_id,
        )
        if cached_db is not None:
            deduped_cached = _dedupe_locations(cached_db)
            payload = {"count": len(deduped_cached), "results": deduped_cached}
            _metadata_cache_set(cache_key, payload)
            return payload

    if not site_key:
        if source == "netbox":
            logger.warning(
                "Missing site param for NetBox locations",
                extra={"event": "netbox.locations_missing_site", "site": site},
            )
            raise HTTPException(status_code=400, detail="site is required")
        # If fetching directly from cache failed but we are allowed to hit NetBox, bail gracefully
        return {"count": 0, "results": []}

    try:
        site_id = await _nb_resolve_site_id(site_key)
    except HTTPException as exc:
        if getattr(exc, "status_code", 400) == 404:
            return []
        raise

    rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "limit": resolved_limit})
    normalized = _normalize_payload_list(rows, _normalize_location_payload)
    deduped = _dedupe_locations(normalized.get("results") or [])
    payload = {"count": len(deduped), "results": deduped}
    _upsert_registry("locations", payload.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, payload)
    return payload


async def _fetch_racks_from_netbox(site: str, site_id: int, location_id: Optional[int], limit: int) -> Dict[str, Any]:
    params: Dict[str, Any] = {"site_id": site_id, "limit": limit}
    if location_id is not None:
        params["location_id"] = location_id

    try:
        data = await mcp_call_tool("netbox_get_racks", {**params, "site": site})
        normalized = _normalize_payload_list(unwrap_result(data), _normalize_rack_payload)
        _log_mcp_used("/api/netbox/racks[GET]", "netbox_get_racks")
    except Exception as exc:
        _log_rest_fallback("/api/netbox/racks[GET]", str(exc))
        try:
            rows = await _nb_list_results("/api/dcim/racks/", params)
            normalized = _normalize_payload_list(rows, _normalize_rack_payload)
        except Exception as err:
            raise HTTPException(status_code=502, detail=f"Failed to fetch racks: {err}") from err
    return normalized


@router.get("/racks")
async def list_racks(
    request: Request,
    site: str = Query(..., description="Site slug or name"),
    location_id: Optional[int] = Query(None, description="Location ID"),
    limit: int = Query(200, ge=1, le=1000),
    source: str = Query("cache"),
    project_id: Optional[str] = Query(None),
):
    """
    List racks for a site (optionally filtered by location).
    This is used by frontend fetchNetboxRacks.
    """
    project_id = _project_from_request(request, project_id)
    cache_key = _metadata_cache_key(
        "racks", {"site": site, "location_id": location_id, "limit": limit, "project_id": project_id or "global"}
    )

    if source != "netbox":
        cached = _metadata_cache_get(cache_key)
        if cached is not None:
            return cached
        cached_db = _try_cached_registry(
            lambda session, pid=None: _registry_repo.list_racks(session, site, location_id, project_id=pid),
            project_id,
        )
        if cached_db:
            deduped_cached = _dedupe_racks(cached_db)
            payload = {"count": len(deduped_cached), "results": deduped_cached}
            _metadata_cache_set(cache_key, payload)
            return payload

    try:
        site_id = await _nb_resolve_site_id(site)
    except HTTPException as exc:
        if getattr(exc, "status_code", 400) == 404:
            return []
        raise

    normalized = await _fetch_racks_from_netbox(site, site_id, location_id, limit)
    deduped = _dedupe_racks(normalized.get("results") or [])
    payload = {"count": len(deduped), "results": deduped}
    _upsert_registry("racks", payload.get("results") or [], project_id)
    if source != "netbox":
        _metadata_cache_set(cache_key, payload)
    return payload

@router.post("/locations")
async def create_location(body: Dict[str, Any]):
    """
    Create (or ensure) a NetBox Location.
    Body: { "site": "<slug-or-name>", "name": "AUDIO RACK", "slug": "<optional>", "parent_id": <optional> }
    """
    site_key = (body.get("site") or "").strip()
    name = (body.get("name") or "").strip()
    slug = (body.get("slug") or "").strip()
    parent_id = body.get("parent_id")

    if not site_key:
        raise HTTPException(400, "site is required")
    if not name:
        raise HTTPException(400, "name is required")

    if not slug:
        slug = _nb_slugify(name)

    site_id = await _nb_resolve_site_id(site_key)

    # MCP first (if you have a tool; safe to fail)
    mcp_tool = await _pick_mcp_tool("netbox_create_location", "create_location")
    if mcp_tool:
        try:
            created = await mcp_call_tool(
                mcp_tool,
                {
                    "site_id": site_id,
                    "name": name,
                    "slug": slug,
                    "parent": parent_id,
                },
            )
            _log_mcp_used("/api/netbox/locations[POST]", mcp_tool)
            return unwrap_result(created)
        except HTTPException as exc:
            _log_rest_fallback("/api/netbox/locations[POST]", str(exc))

    # REST fallback + ensure behavior
    payload = {"site": site_id, "name": name, "slug": slug}
    if parent_id:
        payload["parent"] = parent_id

    try:
        return await nb_post("/api/dcim/locations/", json=payload)
    except HTTPException as e:
        if getattr(e, "status_code", 400) in (400, 409):
            # return existing if it already exists
            rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "slug": slug, "limit": 1})
            if rows:
                return rows[0]
            rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "name": name, "limit": 1})
            if rows:
                return rows[0]
        raise


@router.post("/racks")
async def create_rack(body: RackCreateBody):
    """
    Create a rack in NetBox.
    This is used by frontend createNetboxRack.
    """
    site_key = (body.site or "").strip()
    name = (body.name or "").strip()

    if not site_key:
        raise HTTPException(400, "site is required")
    if not name:
        raise HTTPException(400, "name is required")

    site_id = await _nb_resolve_site_id(site_key)

    payload = {"site": site_id, "name": name}
    if body.status:
        payload["status"] = body.status
    if body.slug:
        payload["slug"] = body.slug
    if body.location_id is not None:
        payload["location"] = body.location_id

    try:
        data = await mcp_call_tool("netbox_create_rack", {"payload": payload})
        return unwrap_result(data)
    except HTTPException:
        pass

    return await nb_post("/api/dcim/racks/", json=payload)


@router.patch("/racks/{rack_id}")
async def patch_rack(rack_id: int, body: Dict[str, Any]):
    """Update rack metadata only (no device validation)."""

    payload: Dict[str, Any] = {}
    if "name" in body:
        payload["name"] = (body.get("name") or "").strip() or None
    if "status" in body and body.get("status"):
        payload["status"] = body.get("status")
    if "u_height" in body:
        u_height = body.get("u_height")
        if u_height is None:
            raise HTTPException(400, "u_height is required when updating height")
        payload["u_height"] = u_height
    if "site" in body and body.get("site"):
        site_val = body.get("site")
        if isinstance(site_val, int):
            payload["site"] = site_val
        else:
            payload["site"] = await _nb_resolve_site_id(str(site_val))
    if "location" in body:
        payload["location"] = body.get("location")

    if not payload:
        return await nb_get(f"/api/dcim/racks/{rack_id}/")

    try:
        updated = await _mcp_patch(f"/dcim/racks/{rack_id}/", payload)
    except HTTPException:
        updated = await nb_patch(f"/api/dcim/racks/{rack_id}/", json=payload)
    return updated


@router.get("/racks/{rack_id}/devices")
async def list_rack_devices(rack_id: int):
    """
    List devices mounted in a rack (including placement metadata).
    Used by the frontend to import a rack layout from NetBox.
    """
    def _is_unknown_tool(exc: Exception) -> bool:
        detail = getattr(exc, "detail", None)
        status = getattr(exc, "status_code", None)
        if status != 404:
            return False
        detail_str = str(detail or exc)
        return "Unknown tool" in detail_str

    async def _fetch_rack_metadata(rack: int) -> Dict[str, Any]:
        try:
            return await nb_get(f"/api/dcim/racks/{rack}/")
        except Exception as exc:
            _log_rest_fallback(f"/api/netbox/racks/{rack}/devices[GET]", str(exc))
            raise

    async def _mcp_or_rest_devices(rack: int) -> List[Dict[str, Any]]:
        params = {"rack_id": rack, "limit": 2000}
        try:
            data = await mcp_call_tool("netbox_get_devices", params)
            _log_mcp_used(f"/api/netbox/racks/{rack}/devices[GET]", "netbox_get_devices")
            return ExportPlannerClient._extract_results(unwrap_result(data))
        except Exception as exc:
            _log_rest_fallback(f"/api/netbox/racks/{rack}/devices[GET]", str(exc))
        return await _nb_list_results("/api/dcim/devices/", params)

    async def _fetch_device_components(dev_id: int) -> Dict[str, List[Dict[str, Any]]]:
        async def _fetch_list(tool: str, rest_path: str, *, skip_mcp: bool = False) -> List[Dict[str, Any]]:
            params = {"device_id": dev_id, "limit": 2000, "all": True}
            if not skip_mcp:
                try:
                    data = await mcp_call_tool(tool, params)
                    _log_mcp_used(f"/api/netbox/devices/{dev_id}/{tool}", tool)
                    return ExportPlannerClient._extract_results(unwrap_result(data))
                except Exception as exc:
                    reason = str(getattr(exc, "detail", exc))
                    if _is_unknown_tool(exc):
                        reason = f"{tool} missing in MCP: {reason}"
                    _log_rest_fallback(f"/api/netbox/devices/{dev_id}/{tool}", reason)
            try:
                return await _nb_list_results(rest_path, params)
            except HTTPException as exc:
                status = getattr(exc, "status_code", None)
                if status in (400, 404):
                    return []
                raise
            except Exception:
                return []

        interfaces, front_ports, rear_ports, power_ports = await asyncio.gather(
            _fetch_list("netbox_get_interfaces", "/api/dcim/interfaces/"),
            _fetch_list("netbox_get_front_ports", "/api/dcim/front-ports/"),
            _fetch_list("netbox_get_rear_ports", "/api/dcim/rear-ports/"),
            _fetch_list("netbox_get_power_ports", "/api/dcim/power-ports/", skip_mcp=True),
        )

        return {
            "interfaces": interfaces or [],
            "front_ports": front_ports or [],
            "rear_ports": rear_ports or [],
            "power_ports": power_ports or [],
            "cables": [],  # TODO: add cable fetch when available
        }

    async def _fetch_child_devices(parent_ids: List[int]) -> List[Dict[str, Any]]:
        if not parent_ids:
            return []
        tool = await _pick_mcp_tool("netbox_get_devices", "get_devices")

        async def _fetch_for_parent(parent_id: int) -> List[Dict[str, Any]]:
            params = {"parent_device_id": parent_id, "limit": 2000}
            return await _mcp_or_rest_list(
                f"/api/netbox/racks/{rack_id}/devices[children]",
                tool,
                "/api/dcim/devices/",
                params,
            )

        tasks = [_fetch_for_parent(pid) for pid in parent_ids]
        results = await asyncio.gather(*tasks)
        combined: List[Dict[str, Any]] = []
        for rows in results:
            combined.extend(rows or [])
        return combined

    rack_obj = await _fetch_rack_metadata(rack_id)
    devices_raw = await _mcp_or_rest_devices(rack_id)

    # Filter devices to ensure they actually belong to this rack
    # This guards against API inconsistencies where devices from other racks might slip in
    devices = []
    for dev in devices_raw:
        if not isinstance(dev, dict):
            continue
        dev_rack = dev.get("rack")
        if dev_rack:
            dev_rack_id = dev_rack.get("id") if isinstance(dev_rack, dict) else dev_rack
            if dev_rack_id is not None and dev_rack_id != rack_id:
                # Device belongs to a different rack, skip it
                continue
        devices.append(dev)

    parent_ids = [dev.get("id") for dev in devices if isinstance(dev, dict) and isinstance(dev.get("id"), int)]
    child_devices = await _fetch_child_devices(parent_ids)
    if child_devices:
        seen_ids = {dev.get("id") for dev in devices if isinstance(dev, dict)}
        for child in child_devices:
            if not isinstance(child, dict):
                continue
            child_id = child.get("id")
            if child_id is None or child_id in seen_ids:
                continue
            # Filter out child devices that belong to a different rack
            # Only include children that are in this rack or have no rack assignment
            child_rack = child.get("rack")
            if child_rack:
                child_rack_id = child_rack.get("id") if isinstance(child_rack, dict) else child_rack
                if child_rack_id is not None and child_rack_id != rack_id:
                    # This child device is mounted in a different rack, skip it
                    continue
            devices.append(child)
            seen_ids.add(child_id)

    async def _enrich_device(dev: Dict[str, Any]) -> Dict[str, Any]:
        device_type = dev.get("device_type") or {}
        manufacturer = dev.get("manufacturer") or device_type.get("manufacturer") or {}
        site = dev.get("site") or rack_obj.get("site")
        location = dev.get("location") or rack_obj.get("location")
        rack_ref = dev.get("rack") or {"id": rack_obj.get("id"), "name": rack_obj.get("name")}
        role = _normalize_role(dev.get("role") or {})
        face_raw = dev.get("face") or "front"
        face = str(face_raw).lower() if isinstance(face_raw, str) else "front"
        u_height = device_type.get("u_height")
        if u_height is None:
            u_height = dev.get("u_height")
        try:
            u_height = int(u_height) if u_height is not None else None
        except Exception:
            u_height = device_type.get("u_height") if device_type.get("u_height") is not None else dev.get("u_height")

        base_device = {
            **dev,
            "site": site,
            "location": location,
            "rack": rack_ref,
            "device_type": device_type,
            "manufacturer": manufacturer,
            "u_height": u_height,
            "role": role or None,
            "face": face,
        }

        dev_id = dev.get("id")
        if not isinstance(dev_id, int):
            return {
                "device": base_device,
                "interfaces": [],
                "front_ports": [],
                "rear_ports": [],
                "power_ports": [],
                "cables": [],
            }

        components = await _fetch_device_components(dev_id)
        return {
            "device": base_device,
            **components,
        }

    enriched_devices = await asyncio.gather(*[_enrich_device(dev) for dev in devices])

    version = _compute_rack_version(rack_obj, devices)

    return {
        "rack_id": rack_obj.get("id", rack_id),
        "rack": {
            "id": rack_obj.get("id"),
            "name": rack_obj.get("name"),
            "u_height": rack_obj.get("u_height"),
            "last_updated": rack_obj.get("last_updated"),
            "site": rack_obj.get("site"),
            "location": rack_obj.get("location"),
            "version": version,
        },
        "devices": enriched_devices,
        "version": version,
    }

@router.post("/manufacturers")
async def create_manufacturer(body: Dict[str, Any]):
    """
    Create (or ensure) a Manufacturer.
    Body: { "name": "SONY", "slug": "sony" }
    """
    name = (body.get("name") or "").strip()
    slug = (body.get("slug") or "").strip()
    if not name:
        raise HTTPException(400, "name is required")
    if not slug:
        slug = _nb_slugify(name)

    # MCP first
    try:
        created = await mcp_call_tool("netbox_create_manufacturer", {"name": name, "slug": slug})
        return unwrap_result(created)
    except HTTPException:
        pass

    try:
        return await nb_post("/api/dcim/manufacturers/", json={"name": name, "slug": slug})
    except HTTPException as e:
        if getattr(e, "status_code", 400) in (400, 409):
            rows = await _nb_list_results("/api/dcim/manufacturers/", {"slug": slug, "limit": 1})
            if rows:
                return rows[0]
            rows = await _nb_list_results("/api/dcim/manufacturers/", {"name": name, "limit": 1})
            if rows:
                return rows[0]
        raise

@router.post("/device-types")
async def create_device_type(body: Dict[str, Any]):
    """
    Create (or ensure) a Device Type.
    Body: { "manufacturer": "<name|slug|id>", "model": "HDC3500", "slug": "hdc3500" }
    """
    manufacturer = body.get("manufacturer")
    model = (body.get("model") or "").strip()
    slug = (body.get("slug") or "").strip()
    u_height = body.get("u_height")
    subdevice_role = body.get("subdevice_role")
    description = body.get("description")
    device_bays = body.get("device_bays") or body.get("deviceBays") or body.get("bays") or []
    module_bays = body.get("module_bays") or body.get("moduleBays") or []

    if not manufacturer:
        raise HTTPException(400, "manufacturer is required")
    if not model:
        raise HTTPException(400, "model is required")
    if not slug:
        slug = _nb_slugify(model)

    # Resolve manufacturer id
    if isinstance(manufacturer, int):
        mfr_id = manufacturer
    else:
        key = (manufacturer or "").strip()
        mfr_id = await _nb_resolve_manufacturer_id(key)
        if mfr_id is None:
            # auto-create manufacturer if needed
            m = await nb_post("/api/dcim/manufacturers/", json={"name": key, "slug": _nb_slugify(key)})
            mfr_id = m["id"]

    # MCP first
    try:
        created = await mcp_call_tool(
            "netbox_create_device_type",
            {
                "manufacturer": mfr_id,
                "model": model,
                "slug": slug,
                "u_height": u_height,
                "subdevice_role": subdevice_role,
                "description": description,
            },
        )
        result = unwrap_result(created)
        if result and result.get("id"):
            await sync_device_type_bays_to_netbox(result["id"], device_bays, module_bays)
        return result
    except HTTPException:
        pass

    payload = {"manufacturer": mfr_id, "model": model, "slug": slug}
    if u_height is not None:
        payload["u_height"] = u_height
    if subdevice_role is not None:
        payload["subdevice_role"] = subdevice_role
    if description is not None:
        payload["description"] = description

    try:
        created = await nb_post("/api/dcim/device-types/", json=payload)
    except HTTPException as e:
        if getattr(e, "status_code", 400) in (400, 409):
            rows = await _nb_list_results("/api/dcim/device-types/", {
                "manufacturer_id": mfr_id, "model": model, "limit": 1
            })
            if rows:
                created = rows[0]
            else:
                raise
        else:
            raise

    if created and created.get("id"):
        await sync_device_type_bays_to_netbox(created["id"], device_bays, module_bays)
    return created


@router.patch("/device-types/{device_type_id}")
async def patch_device_type(device_type_id: int, body: Dict[str, Any]):
    payload = {}
    for key in ("manufacturer", "model", "slug", "u_height", "subdevice_role", "description"):
        if key in body and body.get(key) is not None:
            payload[key] = body.get(key)
    if not payload:
        raise HTTPException(400, "No fields provided")

    try:
        patched = await _mcp_patch(f"/dcim/device-types/{device_type_id}/", payload)
        result = unwrap_result(patched)
    except HTTPException:
        result = await nb_patch(f"/api/dcim/device-types/{device_type_id}/", json=payload)

    device_bays = body.get("device_bays") or body.get("deviceBays") or body.get("bays") or []
    module_bays = body.get("module_bays") or body.get("moduleBays") or []
    if device_bays or module_bays:
        await sync_device_type_bays_to_netbox(device_type_id, device_bays, module_bays)
    return result


async def _sync_bay_templates(
    *,
    device_type_id: int,
    kind: str,
    desired: List[Dict[str, Any]],
) -> Dict[str, int]:
    if kind == "module":
        path = "/api/dcim/module-bay-templates/"
        payload_key = "module"
    else:
        path = "/api/dcim/device-bay-templates/"
        payload_key = "device"

    existing = await _nb_list_results(path, {"device_type_id": device_type_id, "limit": 2000})
    existing_by_name = {
        (str(row.get("name") or "").strip().lower()): row
        for row in existing or []
        if row.get("name")
    }
    desired_by_name: Dict[str, Dict[str, Any]] = {}
    for row in desired or []:
        if not isinstance(row, dict):
            continue
        name = (row.get("name") or "").strip()
        if not name:
            continue
        desired_by_name[name.lower()] = row

    created = 0
    updated = 0
    deleted = 0

    for name_key, row in desired_by_name.items():
        payload = {
            "device_type": device_type_id,
            "name": row.get("name"),
        }
        if row.get("position") is not None:
            payload["position"] = row.get("position")
        existing_row = existing_by_name.get(name_key)
        if existing_row and existing_row.get("id"):
            patch_payload = {}
            if payload.get("position") is not None and existing_row.get("position") != payload.get("position"):
                patch_payload["position"] = payload.get("position")
            if patch_payload:
                await nb_patch(f"{path}{existing_row['id']}/", json=patch_payload)
                updated += 1
        else:
            await nb_post(path, json=payload)
            created += 1

    for name_key, row in existing_by_name.items():
        if name_key in desired_by_name:
            continue
        if row.get("id"):
            await nb_delete(f"{path}{row['id']}/")
            deleted += 1

    return {"created": created, "updated": updated, "deleted": deleted, "kind": payload_key}


async def sync_device_type_bays_to_netbox(
    device_type_id: int,
    device_bays: List[Dict[str, Any]] | None,
    module_bays: List[Dict[str, Any]] | None,
) -> Dict[str, Any]:
    device_bays = device_bays or []
    module_bays = module_bays or []
    device_summary = await _sync_bay_templates(
        device_type_id=device_type_id,
        kind="device",
        desired=device_bays,
    )
    module_summary = await _sync_bay_templates(
        device_type_id=device_type_id,
        kind="module",
        desired=module_bays,
    )
    return {"device_bays": device_summary, "module_bays": module_summary}


@router.post("/device-types/{device_type_id}/bays")
async def sync_device_type_bays(device_type_id: int, body: Dict[str, Any]):
    device_bays = body.get("device_bays") or body.get("deviceBays") or body.get("bays") or []
    module_bays = body.get("module_bays") or body.get("moduleBays") or []
    return await sync_device_type_bays_to_netbox(device_type_id, device_bays, module_bays)


async def _device_type_rear_lookup(device_type_id: int) -> Dict[str, int]:
    """Build a name->id lookup for rear port templates on a device type."""

    try:
        rows = await _nb_list_results("/api/dcim/rear-port-templates/", {"device_type_id": device_type_id, "limit": 2000})
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning(
            "Failed to load rear port templates",
            extra={"event": "netbox.rear_port_template_lookup_failed", "device_type_id": device_type_id, "error": str(exc)},
        )
        return {}

    lookup: Dict[str, int] = {}
    for row in rows or []:
        name = (row.get("name") or "").strip().lower()
        if name and isinstance(row.get("id"), int):
            lookup[name] = int(row["id"])
    return lookup


@router.post("/interface-templates")
async def create_interface_templates(body: Dict[str, Any]):
    device_type_id = body.get("device_type_id") or body.get("device_type")
    interfaces = body.get("interfaces") or []
    if not device_type_id or not isinstance(interfaces, list) or not interfaces:
        raise HTTPException(400, "device_type_id and interfaces[] are required")

    created, errors = [], []
    for it in interfaces:
        payload = {
            "device_type": device_type_id,
            "name": it.get("name"),
            "type": str(it.get("type") or "").lower() or None,
        }
        if it.get("description"):
            payload["description"] = _mark_description(it.get("description"))
        try:
            created.append(await nb_post("/api/dcim/interface-templates/", json=payload))
        except Exception as exc:
            errors.append({"input": it, "error": getattr(exc, "detail", str(exc))})

    logger.info(
        "Interface templates created",
        extra={
            "event": "netbox.interface_templates.create",
            "device_type_id": device_type_id,
            "created_count": len(created),
            "errors": len(errors),
        },
    )

    if errors and not created:
        raise HTTPException(502, {"detail": "All interface template creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}


@router.post("/rear-port-templates")
async def create_rear_port_templates(body: Dict[str, Any]):
    device_type_id = body.get("device_type_id") or body.get("device_type")
    rear_ports = body.get("rear_ports") or []
    if not device_type_id or not isinstance(rear_ports, list) or not rear_ports:
        raise HTTPException(400, "device_type_id and rear_ports[] are required")

    created, errors = [], []
    for rp in rear_ports:
        payload = {
            "device_type": device_type_id,
            "name": rp.get("name"),
            "type": str(rp.get("type") or "").lower() or None,
            "positions": rp.get("positions") or 1,
        }
        if rp.get("description"):
            payload["description"] = _mark_description(rp.get("description"))
        try:
            created.append(await nb_post("/api/dcim/rear-port-templates/", json=payload))
        except Exception as exc:
            errors.append({"input": rp, "error": getattr(exc, "detail", str(exc))})

    logger.info(
        "Rear port templates created",
        extra={
            "event": "netbox.rear_port_templates.create",
            "device_type_id": device_type_id,
            "created_count": len(created),
            "errors": len(errors),
        },
    )

    if errors and not created:
        raise HTTPException(502, {"detail": "All rear port template creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}


@router.post("/front-port-templates")
async def create_front_port_templates(body: Dict[str, Any]):
    device_type_id = body.get("device_type_id") or body.get("device_type")
    front_ports = body.get("front_ports") or []
    if not device_type_id or not isinstance(front_ports, list) or not front_ports:
        raise HTTPException(400, "device_type_id and front_ports[] are required")

    rear_lookup = await _device_type_rear_lookup(int(device_type_id))

    created, errors = [], []
    for fp in front_ports:
        payload = {
            "device_type": device_type_id,
            "name": fp.get("name"),
            "type": str(fp.get("type") or "").lower() or None,
            "rear_port_position": fp.get("rear_port_position") or fp.get("rear_port_position_id") or 1,
        }

        rear_port = fp.get("rear_port") or fp.get("rear_port_name")
        if fp.get("rear_port_id"):
            payload["rear_port"] = fp.get("rear_port_id")
        elif isinstance(rear_port, str):
            lookup_key = rear_port.strip().lower()
            rear_id = rear_lookup.get(lookup_key)
            if rear_id:
                payload["rear_port"] = rear_id
            else:
                logger.info(
                    "Skipping rear_port mapping for front port template",
                    extra={"event": "netbox.front_port_templates.skip_rear", "device_type_id": device_type_id, "rear_port": rear_port},
                )

        if fp.get("description"):
            payload["description"] = _mark_description(fp.get("description"))

        try:
            created.append(await nb_post("/api/dcim/front-port-templates/", json=payload))
        except Exception as exc:
            errors.append({"input": fp, "error": getattr(exc, "detail", str(exc))})

    logger.info(
        "Front port templates created",
        extra={
            "event": "netbox.front_port_templates.create",
            "device_type_id": device_type_id,
            "created_count": len(created),
            "errors": len(errors),
        },
    )

    if errors and not created:
        raise HTTPException(502, {"detail": "All front port template creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}


@router.post("/power-port-templates")
async def create_power_port_templates(body: Dict[str, Any]):
    device_type_id = body.get("device_type_id") or body.get("device_type")
    power_ports = body.get("power_ports") or []
    if not device_type_id or not isinstance(power_ports, list) or not power_ports:
        raise HTTPException(400, "device_type_id and power_ports[] are required")

    created, errors = [], []
    for pp in power_ports:
        payload = {
            "device_type": device_type_id,
            "name": pp.get("name"),
            "type": str(pp.get("type") or "").lower() or None,
        }
        if pp.get("description"):
            payload["description"] = _mark_description(pp.get("description"))

        try:
            created.append(await nb_post("/api/dcim/power-port-templates/", json=payload))
        except Exception as exc:
            errors.append({"input": pp, "error": getattr(exc, "detail", str(exc))})

    logger.info(
        "Power port templates created",
        extra={
            "event": "netbox.power_port_templates.create",
            "device_type_id": device_type_id,
            "created_count": len(created),
            "errors": len(errors),
        },
    )

    if errors and not created:
        raise HTTPException(502, {"detail": "All power port template creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}

@router.post("/roles")
async def create_device_role(body: Dict[str, Any]):
    """
    Create (or ensure) a Device Role.
    Body: { "name": "camera", "slug": "camera", "color": "#9f1239" (optional) }
    """
    name = (body.get("name") or "").strip()
    slug = (body.get("slug") or "").strip()
    color = (body.get("color") or "").strip() or None

    if not name:
        raise HTTPException(400, "name is required")
    if not slug:
        slug = _nb_slugify(name)

    # NetBox expects 6-character hex code WITHOUT # prefix
    clean_color = color.lstrip("#") if color else None

    # MCP first
    try:
        created = await mcp_call_tool("netbox_create_device_role", {"name": name, "slug": slug, "color": clean_color})
        return unwrap_result(created)
    except HTTPException:
        pass

    payload = {"name": name, "slug": slug}
    if clean_color:
        payload["color"] = clean_color

    try:
        return await nb_post("/api/dcim/device-roles/", json=payload)
    except HTTPException as e_v3:
        # Try ensure on conflict
        if getattr(e_v3, "status_code", 400) in (400, 409):
            rows = await _nb_list_results("/api/dcim/device-roles/", {"slug": slug, "limit": 1})
            if rows:
                return rows[0]
            rows = await _nb_list_results("/api/dcim/device-roles/", {"name": name, "limit": 1})
            if rows:
                return rows[0]
        raise

@router.post("/cables")
async def create_cable(body: Dict[str, Any]):
    """
    Create (or ensure) a cable between two terminations.

    Accepts EITHER:
      A) NetBox-native fields:
         {
           "termination_a_type": "dcim.interface|dcim.frontport|dcim.rearport",
           "termination_a_id": <int>,
           "termination_b_type": "...",
           "termination_b_id": <int>,
           "termination_a_position": <int?>,
           "termination_b_position": <int?>,
           "label": "DV0001",
           "type": "cat6",
           "status": "connected"
         }

      B) Friendly shape (device/port/family):
         {
           "a": {"device": "DEV01", "port": "ETH 1", "family": "interface|rear|front"},
           "b": {"device": "DEV02", "port": "ETH 5", "family": "interface|rear|front"},
           "label": "DV0001",
           "type": "cat6",
           "status": "connected"
         }
    """
    label = (body.get("label") or "").strip() or None
    ctype = (body.get("type") or "").strip() or None
    status = (body.get("status") or "").strip() or "connected"
    comments = (body.get("comments") or "").strip() or None

    cable_type_map = {
        "interface": "dcim.interface",
        "rear": "dcim.rearport",
        "rear_port": "dcim.rearport",
        "front": "dcim.frontport",
        "front_port": "dcim.frontport",
        "power": "dcim.powerport",
        "power_port": "dcim.powerport",
    }

    def _resolve_endpoint(endpoint: Mapping[str, Any]) -> Optional[Tuple[str, int, Optional[int]]]:
        obj_type = endpoint.get("object_type") or endpoint.get("objectType")
        obj_id = endpoint.get("object_id") or endpoint.get("objectId")
        if obj_type is None or obj_id is None:
            return None
        obj_id_int = _coerce_int_value(obj_id)
        if obj_id_int is None:
            raise HTTPException(400, {"detail": "Termination object_id must be numeric", "object_id": obj_id})
        key = str(obj_type).strip().lower()
        content_type = cable_type_map.get(key) or (key if "." in key else None)
        if content_type is None:
            raise HTTPException(400, {"detail": "Unknown termination object type", "object_type": obj_type})
        obj_pos = endpoint.get("object_position") or endpoint.get("objectPosition") or endpoint.get("position")
        obj_pos_int = _coerce_int_value(obj_pos)
        return content_type, obj_id_int, obj_pos_int

    if not all(k in body for k in ("termination_a_type", "termination_a_id",
                                   "termination_b_type", "termination_b_id")):
        a = body.get("a") or {}
        b = body.get("b") or {}
        if isinstance(a, Mapping) and isinstance(b, Mapping):
            a_term = _resolve_endpoint(a)
            b_term = _resolve_endpoint(b)
            if a_term and b_term:
                body = dict(body)
                body["termination_a_type"] = a_term[0]
                body["termination_a_id"] = a_term[1]
                if a_term[2] is not None:
                    body["termination_a_position"] = a_term[2]
                body["termination_b_type"] = b_term[0]
                body["termination_b_id"] = b_term[1]
                if b_term[2] is not None:
                    body["termination_b_position"] = b_term[2]

    # --- A) Direct NetBox payload fast-path ---
    if all(k in body for k in ("termination_a_type", "termination_a_id",
                               "termination_b_type", "termination_b_id")):
        # v3-shape payload (works on NetBox v3; v4 rejects with the well-known message)
        payload_v3: Dict[str, Any] = {
            "termination_a_type": body["termination_a_type"],
            "termination_a_id":   body["termination_a_id"],
            "termination_b_type": body["termination_b_type"],
            "termination_b_id":   body["termination_b_id"],
            "status": status,
        }
        if body.get("termination_a_position") is not None:
            payload_v3["termination_a_position"] = int(body["termination_a_position"])
        if body.get("termination_b_position") is not None:
            payload_v3["termination_b_position"] = int(body["termination_b_position"])
        if label: payload_v3["label"] = label
        if ctype: payload_v3["type"]  = ctype
        if comments: payload_v3["comments"] = comments

        # Helper to build v4-shape from body
        def _term(obj_type: str, obj_id: int, pos: Optional[int]):
            t = {"object_type": obj_type, "object_id": obj_id}
            if pos is not None:
                # v4 expects position on the termination object for front/rear ports
                t["object_position"] = pos
            return t

        payload_v4: Dict[str, Any] = {
            "a_terminations": [
                _term(body["termination_a_type"], body["termination_a_id"], body.get("termination_a_position"))
            ],
            "b_terminations": [
                _term(body["termination_b_type"], body["termination_b_id"], body.get("termination_b_position"))
            ],
            "status": status,
        }
        if label: payload_v4["label"] = label
        if ctype: payload_v4["type"]  = ctype
        if comments: payload_v4["comments"] = comments

        # 1) MCP first
        try:
            created = await mcp_call_tool("netbox_create_cable", payload_v4)
            _log_mcp_used("/api/netbox/cables[POST]", "netbox_create_cable")
            return unwrap_result(created)
        except HTTPException:
            pass

        # 2) REST v3 attempt
        try:
            return await nb_post("/api/dcim/cables/", json=payload_v3)
        except HTTPException as e:
            # NetBox v4 responds to v3 fields with:
            # {'__all__': ['Must define A and B terminations when creating a new cable.']}
            msg = str(getattr(e, "detail", "")) or str(e)
            if "Must define A and B terminations" not in msg:
                raise

        # 3) REST v4 retry (a_terminations/b_terminations)
        return await nb_post("/api/dcim/cables/", json=payload_v4)

    # --- B) Backward-compat: {a:{device,port,family}, b:{...}} ---
    a = body.get("a") or {}
    b = body.get("b") or {}
    logger.info(
        "Cable export payload",
        extra={
            "event": "netbox.cable_export",
            "termination_a": a,
            "termination_b": b,
            "label": label,
        },
    )

    if not (a.get("device") and a.get("port") and a.get("family")):
        raise HTTPException(400, "termination 'a' is incomplete")
    if not (b.get("device") and b.get("port") and b.get("family")):
        raise HTTPException(400, "termination 'b' is incomplete")

    a_dev = await _nb_resolve_device_id(a["device"])
    b_dev = await _nb_resolve_device_id(b["device"])

    a_term = await _nb_find_port(a_dev, a["family"], a["port"], a.get("device"))
    b_term = await _nb_find_port(b_dev, b["family"], b["port"], b.get("device"))

    payload: Dict[str, Any] = {
        "termination_a_type": a_term["ctype"],
        "termination_a_id":   a_term["id"],
        "termination_b_type": b_term["ctype"],
        "termination_b_id":   b_term["id"],
        "status":             status,
    }
    if label: payload["label"] = label
    if ctype: payload["type"]  = ctype
    if comments: payload["comments"] = comments

    try:
        created = await mcp_call_tool("netbox_create_cable", payload)
        return unwrap_result(created)
    except HTTPException:
        pass
    try:
        return await nb_post("/api/dcim/cables/", json=payload)
    except HTTPException as e:
        if getattr(e, "status_code", 400) in (400, 409) and label:
            rows = await _nb_list_results("/api/dcim/cables/", {"label": label, "limit": 1})
            if rows: return rows[0]
        raise

# --- Cable inventory helpers (for export cleanup) ---
def _normalize_cable_text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _extract_device_port_from_payload(payload: Any) -> Tuple[Optional[str], Optional[str], Optional[int]]:
    if not isinstance(payload, dict):
        return None, None, None

    candidates = [payload]
    obj_payload = payload.get("object")
    if isinstance(obj_payload, dict):
        candidates.append(obj_payload)

    for item in candidates:
        device_payload = item.get("device") or item.get("device_name") or item.get("deviceName")
        device_id = item.get("device_id") or (device_payload.get("id") if isinstance(device_payload, dict) else None)
        if isinstance(device_id, str) and device_id.isdigit():
            device_id = int(device_id)
        elif not isinstance(device_id, int):
            device_id = None

        if isinstance(device_payload, dict):
            device_name = _normalize_cable_text(device_payload.get("name") or device_payload.get("slug"))
        else:
            device_name = _normalize_cable_text(device_payload)

        port_name = _normalize_cable_text(item.get("name") or item.get("label"))
        if device_name or port_name or device_id is not None:
            return device_name, port_name, device_id

    return None, None, None


def _extract_cable_endpoint(termination: Any) -> Optional[Tuple[Optional[str], Optional[str], Optional[int]]]:
    if not isinstance(termination, dict):
        return None

    for key in ("rear_port", "front_port"):
        port_payload = termination.get(key)
        device_name, port_name, device_id = _extract_device_port_from_payload(port_payload)
        if device_name or port_name or device_id is not None:
            return device_name, port_name, device_id

    return _extract_device_port_from_payload(termination)


def _extract_cable_endpoints(cable: Optional[Dict[str, Any]]) -> List[Tuple[Optional[str], Optional[str], Optional[int]]]:
    if not cable:
        return []
    endpoints: List[Tuple[Optional[str], Optional[str], Optional[int]]] = []
    for key in ("termination_a", "termination_b", "a_terminations", "b_terminations", "terminations"):
        value = cable.get(key)
        if isinstance(value, dict):
            value = [value]
        if not isinstance(value, list):
            continue
        for item in value:
            identity = _extract_cable_endpoint(item)
            if identity and identity not in endpoints:
                endpoints.append(identity)
    return endpoints


@router.get("/cables")
async def list_cables(site: str = Query(...), location: Optional[str] = None):
    site_id = await _nb_resolve_site_id(site)
    if not site_id:
        raise HTTPException(404, f"Site not found: {site}")

    location_id: Optional[int] = None
    if location:
        rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "slug": location, "limit": 1})
        if not rows:
            rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "name": location, "limit": 1})
        if not rows:
            raise HTTPException(404, f"Location not found: {location}")
        location_id = rows[0].get("id")

    device_params: Dict[str, Any] = {"site_id": site_id, "limit": 2000}
    if location_id is not None:
        device_params["location_id"] = location_id
    devices = await _nb_list_results("/api/dcim/devices/", device_params)
    device_map = {d.get("name"): d.get("id") for d in devices if d.get("name") and d.get("id") is not None}
    device_ids = {d_id for d_id in device_map.values() if d_id is not None}
    if not device_ids:
        return []

    cables = await _nb_list_results("/api/dcim/cables/", {"limit": 2000})
    results: List[Dict[str, Any]] = []
    for cable in cables or []:
        endpoints = _extract_cable_endpoints(cable)
        if len(endpoints) < 2:
            continue
        (a_name, a_port, a_id), (b_name, b_port, b_id) = endpoints[0], endpoints[1]
        a_lookup = a_id or (device_map.get(a_name) if a_name else None)
        b_lookup = b_id or (device_map.get(b_name) if b_name else None)
        if (a_lookup not in device_ids) and (b_lookup not in device_ids):
            continue

        results.append(
            {
                "id": cable.get("id"),
                "label": cable.get("label"),
                "a_device": a_name or (str(a_id) if a_id is not None else "unknown-device"),
                "a_port": a_port or "unknown-port",
                "b_device": b_name or (str(b_id) if b_id is not None else "unknown-device"),
                "b_port": b_port or "unknown-port",
            }
        )

    return results


class CableDeleteBody(BaseModel):
    cable_ids: List[int] = Field(default_factory=list, alias="cable_ids")


@router.post("/cables/delete")
async def delete_cables(body: CableDeleteBody):
    deleted: List[int] = []
    errors: List[Dict[str, Any]] = []
    for cable_id in body.cable_ids:
        try:
            await nb_delete(f"/api/dcim/cables/{cable_id}/")
            deleted.append(cable_id)
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="delete_cable").inc()
            errors.append({"id": cable_id, "error": exc.detail})
        except Exception as exc:  # pragma: no cover - defensive
            NETBOX_FAILURES.labels(operation="delete_cable").inc()
            errors.append({"id": cable_id, "error": str(exc)})

    return {"ok": len(errors) == 0, "deleted": deleted, "errors": errors}

# ---------------------------
# Choices for UI (type dropdowns)
# ---------------------------
def _fallback_choices():
    # Minimal but useful defaults if neither MCP nor REST choices are available
    return {
        "interface_types": [
            {"value": "virtual", "label": "Virtual"},
            {"value": "1000base-t", "label": "1G Copper (1000BASE-T)"},
            {"value": "10gbase-x-sfpp", "label": "10G SFP+"},
        ],
        "rear_port_types": [
            {"value": "8p8c", "label": "8P8C (RJ45)"},
            {"value": "lc", "label": "LC"},
        ],
        "front_port_types": [
            {"value": "8p8c", "label": "8P8C (RJ45)"},
            {"value": "lc", "label": "LC"},
        ],
    }

def _norm_list(lst: Iterable[Dict[str, Any]]) -> List[Dict[str, str]]:
    out = []
    for x in lst or []:
        value = str(x.get("value")).lower()
        label = x.get("label") or x.get("display") or x.get("display_name") or value
        if value:
            out.append({"value": value, "label": label})
    return out

def _merge_choice_sources(sources: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, str]]]:
    merged = {"interface_types": [], "rear_port_types": [], "front_port_types": []}
    for key in merged.keys():
        seen = {}
        for src in sources:
            for item in (src.get(key) or []):
                v = str(item.get("value", "")).lower()
                if not v or v in seen:
                    continue
                seen[v] = {"value": v, "label": item.get("label") or v}
        merged[key] = list(seen.values())
    return merged

@router.get("/choices")
async def list_choices():
    sources: List[Dict[str, Any]] = []

    # 1) MCP “choices” tool if present
    try:
        data = await mcp_call_tool("netbox_get_choices", {})
        res = unwrap_result(data) or {}
        if res:
            # Expecting keys: interface_types, rear_port_types, front_port_types
            # If tool returns NetBox-style keys, try to normalize
            def maybe_norm(src: Dict[str, Any]) -> Dict[str, Any]:
                if "interface_types" in src or "rear_port_types" in src or "front_port_types" in src:
                    return src
                return {
                    "interface_types": _norm_list(src.get("interface:type", [])),
                    "rear_port_types": _norm_list(src.get("rearport:type", [])),
                    "front_port_types": _norm_list(src.get("frontport:type", [])),
                }
            sources.append(maybe_norm(res))
    except HTTPException:
        pass

    # 2) REST choices endpoint (NetBox 3.x)
    try:
        choices = await nb_get("/api/dcim/_choices/")
        sources.append({
            "interface_types": _norm_list(choices.get("interface:type", [])),
            "rear_port_types": _norm_list(choices.get("rearport:type", [])),
            "front_port_types": _norm_list(choices.get("frontport:type", [])),
        })
    except Exception:
        pass

    # 3) DRF OPTIONS (works on many v3/v4 installs)
    try:
        int_opts = await nb_options("/api/dcim/interfaces/")
        rp_opts  = await nb_options("/api/dcim/rear-ports/")
        fp_opts  = await nb_options("/api/dcim/front-ports/")

        def opts_to(src: Dict[str, Any], field: str) -> List[Dict[str, str]]:
            post = (src.get("actions") or {}).get("POST") or {}
            f = post.get(field) or {}
            return _norm_list(f.get("choices") or [])

        sources.append({
            "interface_types": opts_to(int_opts, "type"),
            "rear_port_types": opts_to(rp_opts, "type"),
            "front_port_types": opts_to(fp_opts, "type"),
        })
    except Exception:
        pass

    merged = _merge_choice_sources(sources)
    if not any(merged.values()):
        return _fallback_choices()
    return merged


# ---------------------------
# One device + its ports (interfaces/front/rear)
# ---------------------------
@router.get("/device-with-ports")
async def device_with_ports(device: str, site: Optional[str] = None):
    """
    Resolve a device (by id OR by name + optional site) then fetch its interfaces/front_ports/rear_ports.
    All calls go via MCP tools when available, with REST fallback only if configured.
    """
    # 1) Resolve device object
    dev_obj: Optional[Dict[str, Any]] = None
    resolved_name: Optional[str] = None
    site_id: Optional[int] = None
    if site:
        site_value = str(site).strip()
        if site_value.isdigit():
            site_id = int(site_value)
        else:
            site_obj = await resolve_one_mcp_or_rest(
                mcp_tool="netbox_get_sites",
                rest_path="/api/dcim/sites/",
                try_filters=({"slug": site_value}, {"name": site_value}),
            )
            site_id = site_obj.get("id")

    if device.isdigit():
        # Resolve by numeric id
        try:
            dev_res = await mcp_call_tool("netbox_get_device", {"id": int(device)})
            dev_obj = unwrap_result(dev_res)
        except HTTPException as e:
            # optional REST fallback
            try:
                dev_obj = await nb_get(f"/api/dcim/devices/{int(device)}/")
            except Exception:
                raise e
    else:
        # Resolve by name (+ optional site)
        for candidate in _device_name_variants(device):
            dev_obj = await _find_device_by_name_and_site(candidate, site)
            if dev_obj:
                resolved_name = candidate
                break
        if not dev_obj:
            raise HTTPException(404, f"Device not found: {device} (site={site or '-'})")
        logger.info(
            "Resolved device name for device-with-ports",
            extra={
                "event": "netbox.device_with_ports.resolved_name",
                "raw_name": device,
                "resolved_name": resolved_name or dev_obj.get("name"),
                "site": site,
            },
        )

    dev_id = dev_obj["id"]
    resolved_name_value = resolved_name or dev_obj.get("name")
    if site_id is None:
        site_id = (dev_obj.get("site") or {}).get("id")

    canonical_name = _canonical_device_base_name(str(resolved_name_value or device))
    cache_name = canonical_name or (str(resolved_name_value).lower() if resolved_name_value else None)

    if site_id is not None and cache_name:
        cache_key = (site_id, cache_name)
        now = time.monotonic()
        cached = _device_ports_cache.get(cache_key)
        if cached is not None:
            ts, payload = cached
            if now - ts < _DEVICE_PORTS_CACHE_TTL:
                logger.info(
                    "Using cached device-with-ports result",
                    extra={
                        "event": "netbox.device_with_ports.cache_hit",
                        "site_id": site_id,
                        "device_name": cache_name,
                        "resolved_name": resolved_name_value,
                    },
                )
                return payload

    # 2) Fetch ports (MCP first, REST fallback)
    ints, fps, rps = await _fetch_device_ports(dev_id)

    # Slim device summary for UI badges
    summary = {
        "id": dev_id,
        "name": dev_obj.get("name"),
        "site": (dev_obj.get("site") or {}).get("slug") or (dev_obj.get("site") or {}).get("name"),
        "role": (dev_obj.get("role") or {}).get("slug") or (dev_obj.get("role") or {}).get("name"),
        "device_type": (dev_obj.get("device_type") or {}).get("model"),
    }
    payload = {"device": summary, "interfaces": ints, "front_ports": fps, "rear_ports": rps}
    if site_id is not None and cache_name:
        _device_ports_cache[(site_id, cache_name)] = (time.monotonic(), payload)
        logger.info(
            "Caching device-with-ports result",
            extra={
                "event": "netbox.device_with_ports.cache_store",
                "site_id": site_id,
                "device_name": cache_name,
                "resolved_name": resolved_name_value,
            },
        )
    return payload


# ---------------------------
# Prepare / Create (export)
# ---------------------------


class ExportPlanIn(BaseModel):
    graph: Dict[str, Any]
    config: Dict[str, Any]


class RackCreateBody(BaseModel):
    site: str
    name: str
    location_id: int | None = None
    status: str | None = None
    slug: str | None = None


class SyncRackPort(BaseModel):
    name: str
    type: Optional[str] = None
    description: Optional[str] = None
    positions: Optional[int] = None
    rear_port: Optional[str] = None
    rear_port_name: Optional[str] = Field(default=None, alias="rear_port_name")
    rear_port_position: Optional[int] = None
    direction: Optional[str] = None
    source: Optional[str] = None
    netbox_object_type: Optional[str] = None
    netbox_object_id: Optional[int] = None


class SyncRackDevice(BaseModel):
    name: str
    role: Optional[str]
    role_color: Optional[str] = Field(default=None, alias="roleColor")
    manufacturer: Optional[str]
    device_type: Optional[str]
    status: Optional[str] = "active"
    serial: Optional[str] = None
    position: Optional[int] = None
    face: Optional[str] = "front"
    u_height: Optional[int] = None
    interfaces: List[SyncRackPort] = []
    rear_ports: List[SyncRackPort] = []
    front_ports: List[SyncRackPort] = []

    class Config:
        allow_population_by_field_name = True


class SyncRackInfo(BaseModel):
    id: Optional[int] = None
    name: Optional[str] = None
    u_height: Optional[int] = None


class SyncRackBody(BaseModel):
    site: str
    location_id: Optional[int] = None
    rack: SyncRackInfo
    devices: List[SyncRackDevice] = []


class DevicePortsPlan(BaseModel):
    device_local_id: Optional[str] = None
    interfaces: List[SyncRackPort] = []
    rear_ports: List[SyncRackPort] = []
    front_ports: List[SyncRackPort] = []
    power_ports: List[SyncRackPort] = []


class RackApplyDevice(BaseModel):
    name: str
    local_id: Optional[str] = Field(default=None, alias="localId")
    netbox_device_id: Optional[int] = Field(default=None, alias="netboxDeviceId")
    role: Optional[str | int] = None
    role_color: Optional[str] = Field(default=None, alias="roleColor")
    manufacturer: Optional[str | int] = None
    device_type: Optional[str | int] = Field(default=None, alias="deviceType")
    tenant: Optional[str | int] = None
    status: Optional[str] = "active"
    tags: Optional[List[Any]] = None
    custom_fields: Optional[Dict[str, Any]] = Field(default=None, alias="customFields")
    position: Optional[int] = None
    face: Optional[str] = "front"
    u_height: Optional[int] = Field(default=None, alias="uHeight")
    ports: List[Dict[str, Any]] = []
    interfaces: List[SyncRackPort] = []
    rear_ports: List[SyncRackPort] = []
    front_ports: List[SyncRackPort] = []
    power_ports: List[SyncRackPort] = []

    class Config:
        allow_population_by_field_name = True


class RackApplyBody(BaseModel):
    devices: List[RackApplyDevice] = []
    force: bool = False
    last_seen_version: Optional[str] = Field(default=None, alias="lastSeenVersion")

    class Config:
        allow_population_by_field_name = True


@router.post("/export-plan")
async def export_plan(body: ExportPlanIn, _user: User = Depends(get_current_user)):
    graph_payload = body.graph or {}
    config_payload = body.config or {}

    observe_graph(graph_payload)
    EXPORT_ATTEMPTS.labels(result="plan").inc()

    if hasattr(graph_engine, "validate_graph"):
        ok, errors = graph_engine.validate_graph(graph_payload)
        if not ok:
            return {"ok": False, "errors": errors}

    client = ExportPlannerClient()
    try:
        plan = await build_export_plan(graph_payload, config_payload, client)
    except HTTPException:
        NETBOX_FAILURES.labels(operation="export_plan").inc()
        raise
    except Exception:
        NETBOX_FAILURES.labels(operation="export_plan").inc()
        raise
    return {"ok": True, "plan": plan.dict()}


class ApplyExportIn(BaseModel):
    graph: Dict[str, Any]
    config: Dict[str, Any]
    projectId: Optional[str] = None


@router.post("/apply-export")
async def apply_export(body: ApplyExportIn, user: User = Depends(get_current_user)):
    graph_payload = body.graph or {}
    config_payload = body.config or {}

    observe_graph(graph_payload)
    EXPORT_ATTEMPTS.labels(result="apply").inc()

    if hasattr(graph_engine, "validate_graph"):
        ok, errors = graph_engine.validate_graph(graph_payload)
        if not ok:
            return {"ok": False, "errors": errors}

    def _coerce(value: Any) -> Optional[str]:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    def _extract_id(value: Any) -> Optional[int]:
        if isinstance(value, dict):
            return value.get("id")
        if isinstance(value, int):
            return value
        return None

    def _status_value(value: Any) -> Optional[str]:
        if isinstance(value, dict):
            return value.get("value") or value.get("slug") or value.get("name")
        if isinstance(value, str):
            return value
        return None

    def _normalize_device_placement_fields(body: dict) -> dict:
        cleaned = dict(body)
        if "position" in cleaned:
            position_value = _coerce_position_value(cleaned.get("position"))
            if position_value is None:
                cleaned.pop("position", None)
            else:
                cleaned["position"] = position_value
        if cleaned.get("rack") is None:
            cleaned.pop("position", None)
            cleaned.pop("face", None)
        return cleaned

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

    project_id = body.projectId or config_payload.get("projectId")

    site_key = _coerce(config_payload.get("site"))
    if not site_key:
        raise HTTPException(status_code=400, detail="config.site is required")

    try:
        await create_site({"name": site_key, "slug": _nb_slugify(site_key)})
    except HTTPException as exc:
        NETBOX_FAILURES.labels(operation="create_site").inc()
        raise HTTPException(status_code=exc.status_code, detail={"detail": exc.detail, "step": "ensure_site"})

    location_name = _coerce(config_payload.get("location"))
    if location_name:
        try:
            await create_location({"site": site_key, "name": location_name, "slug": _nb_slugify(location_name)})
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_location").inc()
            raise HTTPException(
                status_code=exc.status_code,
                detail={"detail": exc.detail, "step": "ensure_location"},
            )

    client = ExportPlannerClient()
    try:
        plan = await build_export_plan(graph_payload, config_payload, client)
    except HTTPException:
        NETBOX_FAILURES.labels(operation="apply_export_plan").inc()
        raise
    except Exception:
        NETBOX_FAILURES.labels(operation="apply_export_plan").inc()
        raise

    created_devices_count = 0
    created_ports_count = sum(1 for port in plan.ports if not port.exists)
    created_cables_count = 0
    updated_devices_count = 0
    updated_device_details: List[Dict[str, Any]] = []
    device_errors: List[str] = []
    port_errors: List[str] = []
    cable_errors: List[str] = []
    created_port_index: Dict[Tuple[str, str, str], int] = {}
    existing_port_index: Dict[Tuple[int, str], Dict[str, Dict[str, Any]]] = {}

    def _plan_has_conflicts(current: ExportPlan) -> bool:
        if current.conflicts:
            return True
        if any(d.conflicts for d in current.devices):
            return True
        if any(p.conflicts for p in current.ports):
            return True
        if any(c.conflicts for c in current.cables):
            return True
        return False

    def _plan_has_unforced_conflicts(
        current: ExportPlan,
        forced_devices: set[str],
        forced_cables: set[str],
    ) -> bool:
        if current.conflicts:
            return True
        if any(p.conflicts for p in current.ports):
            return True
        for device in current.devices:
            if device.conflicts and device.name not in forced_devices:
                return True
        for cable in current.cables:
            if cable.conflicts and cable.key not in forced_cables:
                return True
        return False

    overrides = config_payload.get("overrides") if isinstance(config_payload.get("overrides"), dict) else {}
    device_overrides = overrides.get("devices") if isinstance(overrides.get("devices"), dict) else {}
    cable_overrides = overrides.get("cables") if isinstance(overrides.get("cables"), dict) else {}
    forced_device_names = {
        name
        for name, payload in device_overrides.items()
        if isinstance(payload, dict) and payload.get("force") is True
    }
    forced_cable_keys = {
        key
        for key, payload in cable_overrides.items()
        if isinstance(payload, dict) and payload.get("force") is True
    }

    if _plan_has_unforced_conflicts(plan, forced_device_names, forced_cable_keys):
        raise HTTPException(status_code=409, detail={"detail": "Export plan has conflicts", "plan": plan.dict()})

    site_obj = await client.get_site(site_key)
    if not site_obj:
        raise HTTPException(status_code=404, detail=f"Site not found after ensure: {site_key}")
    site_id = site_obj.get("id")

    location_obj = None
    if location_name:
        location_obj = await client.get_location(site_id, location_name) if site_id else None
        if location_obj is None:
            raise HTTPException(status_code=404, detail=f"Location not found after ensure: {location_name}")

    raw_devices: List[Any] = graph_payload.get("devices") or []
    raw_device_by_id: Dict[str, Dict[str, Any]] = {}
    for item in raw_devices:
        if isinstance(item, dict) and item.get("id"):
            raw_device_by_id[item["id"]] = item
    device_name_by_graph_id = {device.source_graph_id: device.name for device in plan.devices}
    device_id_by_name: Dict[str, int] = {}

    port_ref_by_name: Dict[Tuple[str, str], Dict[str, Any]] = {}
    port_ref_by_id: Dict[Tuple[str, str], Dict[str, Any]] = {}

    def _normalize_port_key(value: Any) -> Optional[str]:
        return normalize_name(value)

    def _extract_device_ui_name(raw_device: Dict[str, Any]) -> Optional[str]:
        return _coerce(
            raw_device.get("name")
            or raw_device.get("ui_name")
            or raw_device.get("display_name")
            or raw_device.get("uiName")
            or raw_device.get("displayName")
        )

    for device in raw_devices:
        if not isinstance(device, dict):
            continue
        device_name = _extract_device_ui_name(device)
        if not device_name:
            continue
        for port in device.get("ports") or []:
            if not isinstance(port, dict):
                continue
            kind_raw = port.get("kind") or port.get("netboxObjectType") or port.get("netbox_object_type")
            if not kind_raw:
                continue
            ref_entry = {
                "type": str(kind_raw).lower(),
                "id": _coerce_int_value(port.get("netboxObjectId") or port.get("netbox_object_id")),
            }
            name_key = _normalize_port_key(port.get("name") or port.get("label"))
            if name_key:
                port_ref_by_name[(device_name, name_key)] = ref_entry
            id_key = _normalize_port_key(port.get("id"))
            if id_key:
                port_ref_by_id[(device_name, id_key)] = ref_entry

    roles_to_ensure = sorted({device.role for device in plan.devices if device.role})
    for role in roles_to_ensure:
        if not role:
            continue
        try:
            await create_device_role({"name": role, "slug": _nb_slugify(role)})
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_role").inc()
            raise HTTPException(
                status_code=exc.status_code,
                detail={"detail": exc.detail, "step": "ensure_role", "role": role},
            )

    manufacturers: set[str] = set()
    device_types: set[Tuple[str, str]] = set()
    device_type_meta: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for device in plan.devices:
        raw_device = raw_device_by_id.get(device.source_graph_id, {})
        manufacturer = _coerce(
            raw_device.get("manufacturer")
            or (raw_device.get("netbox") or {}).get("manufacturer")
        )
        if manufacturer:
            manufacturers.add(manufacturer)
        dtype = _coerce(
            device.device_type
            or raw_device.get("device_type")
            or raw_device.get("deviceType")
            or (raw_device.get("netbox") or {}).get("device_type")
        )
        if manufacturer and dtype:
            key = (manufacturer, dtype)
            device_types.add(key)
            role_raw = (
                raw_device.get("deviceTypeRole")
                or raw_device.get("device_type_role")
                or raw_device.get("device_type_role")
            )
            if isinstance(role_raw, dict):
                role_raw = role_raw.get("value") or role_raw.get("slug") or role_raw.get("name")
            role_clean = _coerce(role_raw)
            if role_clean == "neither":
                role_clean = ""
            meta = device_type_meta.setdefault(key, {})
            if role_clean is not None:
                meta["subdevice_role"] = role_clean
            height_value = raw_device.get("uHeight") or raw_device.get("u_height")
            if height_value is not None:
                meta["u_height"] = height_value

    for manufacturer in sorted(manufacturers):
        try:
            await create_manufacturer({"name": manufacturer, "slug": _nb_slugify(manufacturer)})
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_manufacturer").inc()
            raise HTTPException(
                status_code=exc.status_code,
                detail={"detail": exc.detail, "step": "ensure_manufacturer", "manufacturer": manufacturer},
            )

    for manufacturer, model in sorted(device_types):
        try:
            payload = {"manufacturer": manufacturer, "model": model, "slug": _nb_slugify(model)}
            payload.update(device_type_meta.get((manufacturer, model), {}))
            await create_device_type(payload)
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_device_type").inc()
            raise HTTPException(
                status_code=exc.status_code,
                detail={
                    "detail": exc.detail,
                    "step": "ensure_device_type",
                    "manufacturer": manufacturer,
                    "device_type": model,
                },
            )

    async def _patch_device_state(device_id: int, updates: Dict[str, Any]) -> None:
        if not updates:
            return
        try:
            await _mcp_patch(f"/dcim/devices/{device_id}/", updates)
        except HTTPException:
            if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
                await nb_patch(f"/api/dcim/devices/{device_id}/", json=updates)
            else:
                raise

    def _conflict_field(conflict: str) -> Optional[str]:
        lowered = conflict.lower()
        if "device type" in lowered:
            return "device_type"
        if "role" in lowered:
            return "role"
        if "location" in lowered:
            return "location"
        if "site" in lowered:
            return "site"
        return None

    if _plan_has_conflicts(plan) and forced_device_names:
        for device in plan.devices:
            if not device.conflicts or device.name not in forced_device_names or not device.exists:
                continue
            try:
                existing_device = await client.get_device(device.name, site_obj)
            except HTTPException as exc:
                device.conflicts.append(f"Override failed to fetch device: {exc.detail}")
                continue

            if not existing_device:
                device.conflicts.append("Override failed to fetch existing device")
                continue

            conflict_fields = {_conflict_field(c) for c in device.conflicts}
            conflict_fields.discard(None)

            raw_device = raw_device_by_id.get(device.source_graph_id, {})
            dtype = _coerce(
                device.device_type
                or raw_device.get("device_type")
                or raw_device.get("deviceType")
                or (raw_device.get("netbox") or {}).get("device_type")
            )
            desired_payload: Dict[str, Any] = {}
            if ("role" in conflict_fields or "device_type" in conflict_fields) and device.role and dtype:
                try:
                    prepared = await prepare_device(
                        {"name": device.name, "site": site_key, "role": device.role, "device_type": dtype}
                    )
                    desired_payload = prepared.get("payload") or {}
                except HTTPException as exc:
                    device.conflicts.append(f"Override failed to resolve role/device type: {exc.detail}")
                    continue

            updates: Dict[str, Any] = {}
            if "role" in conflict_fields:
                desired_role = desired_payload.get("role")
                if desired_role and _extract_id(existing_device.get("role")) != desired_role:
                    updates["role"] = desired_role
            if "device_type" in conflict_fields:
                desired_dtype = desired_payload.get("device_type")
                if desired_dtype and _extract_id(existing_device.get("device_type")) != desired_dtype:
                    updates["device_type"] = desired_dtype
            if "site" in conflict_fields and site_id and _extract_id(existing_device.get("site")) != site_id:
                updates["site"] = site_id
            if "location" in conflict_fields and location_obj:
                desired_location = location_obj.get("id")
                if desired_location and _extract_id(existing_device.get("location")) != desired_location:
                    updates["location"] = desired_location

            if not updates:
                continue

            try:
                await _patch_device_state(existing_device["id"], updates)
                updated_devices_count += 1
                updated_fields = list(updates.keys())
                updated_device_details.append({"name": device.name, "fieldsChanged": updated_fields})
                device.conflicts = [
                    conflict
                    for conflict in device.conflicts
                    if _conflict_field(conflict) not in set(updated_fields)
                ]
            except HTTPException as exc:
                device.conflicts.append(f"Override patch failed: {exc.detail}")

        if _plan_has_unforced_conflicts(plan, forced_device_names, forced_cable_keys):
            raise HTTPException(status_code=409, detail={"detail": "Export plan has conflicts", "plan": plan.dict()})

    for device in plan.devices:
        raw_device = raw_device_by_id.get(device.source_graph_id, {})
        role = device.role
        if not role:
            device_errors.append(f"Device '{device.name}' is missing a role")
            continue
        dtype = _coerce(
            device.device_type
            or raw_device.get("device_type")
            or raw_device.get("deviceType")
            or (raw_device.get("netbox") or {}).get("device_type")
        )
        if not dtype:
            device_errors.append(f"Device '{device.name}' is missing a device_type")
            continue

        netbox_config = raw_device.get("netbox")
        if not isinstance(netbox_config, dict):
            netbox_config = {}

        rack_value = _pick_first(raw_device, "rack", "rack_id", "rackId")
        if rack_value is None and netbox_config:
            rack_value = _pick_first(netbox_config, "rack", "rack_id", "rackId")

        position_value = getattr(device, "position", None)
        if position_value is None:
            position_value = _pick_first(raw_device, "position", "rack_position", "rackPosition")
            if position_value is None and netbox_config:
                position_value = _pick_first(netbox_config, "position", "rack_position", "rackPosition")

        face_value = getattr(device, "face", None)
        if face_value is None:
            face_value = _pick_first(raw_device, "face", "rack_face", "rackFace")
            if face_value is None and netbox_config:
                face_value = _pick_first(netbox_config, "face", "rack_face", "rackFace")
        if face_value is None and (rack_value is not None or position_value is not None):
            face_value = "front"

        u_height_value = getattr(device, "u_height", None)
        if u_height_value is None:
            u_height_value = _pick_first(raw_device, "u_height", "uHeight")
            if u_height_value is None and netbox_config:
                u_height_value = _pick_first(netbox_config, "u_height", "uHeight")

        status_value = getattr(device, "status", None)
        if status_value is None:
            status_value = _coerce(raw_device.get("status") or netbox_config.get("status"))
        status_value = status_value or "active"

        tags_value = raw_device.get("tags")
        if tags_value is None and netbox_config:
            tags_value = netbox_config.get("tags")

        custom_fields_value = _pick_first(raw_device, "custom_fields", "customFields")
        if custom_fields_value is None and netbox_config:
            custom_fields_value = _pick_first(netbox_config, "custom_fields", "customFields")

        tenant_value = _pick_first(raw_device, "tenant")
        if tenant_value is None and netbox_config:
            tenant_value = _pick_first(netbox_config, "tenant")

        ensure_body: Dict[str, Any] = {
            "name": device.name,
            "site": site_key,
            "role": role,
            "device_type": dtype,
            "rack": rack_value,
            "position": position_value,
            "face": face_value,
            "u_height": u_height_value,
            "status": status_value,
            "tags": tags_value,
            "custom_fields": custom_fields_value,
            "tenant": tenant_value,
        }
        if location_obj:
            ensure_body["location"] = location_obj.get("id")
        ensure_body = _normalize_device_placement_fields(ensure_body)

        try:
            prepared = await prepare_device(ensure_body)
        except HTTPException as exc:
            device_errors.append(f"Failed to prepare device '{device.name}': {exc.detail}")
            continue

        desired_payload = prepared.get("payload") or {}

        desired_manufacturer = _coerce(
            raw_device.get("manufacturer")
            or (raw_device.get("netbox") or {}).get("manufacturer")
        )
        manufacturer_id: Optional[int] = None
        if desired_manufacturer:
            try:
                manu_obj = await resolve_one_mcp_or_rest(
                    mcp_tool="netbox_get_manufacturers",
                    rest_path="/api/dcim/manufacturers/",
                    try_filters=({"name": desired_manufacturer}, {"slug": desired_manufacturer}),
                )
                manufacturer_id = manu_obj.get("id")
            except Exception as exc:
                device_errors.append(
                    f"Failed to resolve manufacturer '{desired_manufacturer}' for '{device.name}': {exc}"
                )

        if manufacturer_id and dtype:
            try:
                dtype_obj = await resolve_one_mcp_or_rest(
                    mcp_tool="netbox_get_device_types",
                    rest_path="/api/dcim/device-types/",
                    try_filters=(
                        {"manufacturer_id": manufacturer_id, "model": dtype},
                        {"manufacturer_id": manufacturer_id, "slug": dtype},
                        {"manufacturer_id": manufacturer_id, "model__ic": dtype},
                    ),
                )
                if dtype_obj and dtype_obj.get("id"):
                    desired_payload["device_type"] = dtype_obj["id"]
            except Exception as exc:
                device_errors.append(
                    f"Failed to resolve device type '{dtype}' for manufacturer '{desired_manufacturer}': {exc}"
                )

        device_obj: Optional[Dict[str, Any]] = None
        if device.exists:
            try:
                device_obj = await client.get_device(device.name, site_obj)
            except HTTPException as exc:
                device_errors.append(f"Failed to fetch device '{device.name}': {exc.detail}")
                continue

        if device_obj is None:
            try:
                ensure_body = _normalize_device_placement_fields(ensure_body)
                rack = ensure_body.get("rack")
                if isinstance(rack, dict) and rack.get("id") is not None:
                    ensure_body["rack"] = rack["id"]
                ensured = await ensure_device(EnsureDeviceBody(**ensure_body))
                if ensured.get("created"):
                    created_devices_count += 1
                device_obj = ensured.get("device")
            except HTTPException as exc:
                NETBOX_FAILURES.labels(operation="create_device").inc()
                device_errors.append(f"Failed to create device '{device.name}': {exc.detail}")
                continue

            if site_id is not None:
                client.device_cache.pop((site_id, device.name), None)
            client.device_cache.pop((None, device.name), None)
            fetched = await client.get_device(device.name, site_obj)
            if fetched:
                device_obj = fetched

        if not device_obj or not device_obj.get("id"):
            device_errors.append(f"Device '{device.name}' could not be resolved after ensure")
            continue

        device_id = device_obj["id"]
        device_id_by_name[device.name] = device_id
        updates: Dict[str, Any] = {}
        allow_device_updates = not device.exists or device.name in forced_device_names
        desired_role = desired_payload.get("role")
        if allow_device_updates and desired_role and _extract_id(device_obj.get("role")) != desired_role:
            updates["role"] = desired_role
        desired_dtype = desired_payload.get("device_type")
        if allow_device_updates and desired_dtype and _extract_id(device_obj.get("device_type")) != desired_dtype:
            updates["device_type"] = desired_dtype
        desired_rack = desired_payload.get("rack")
        if desired_rack is not None and _extract_id(device_obj.get("rack")) != desired_rack:
            updates["rack"] = desired_rack
        if desired_rack is not None:
            desired_position = _coerce_position_value(desired_payload.get("position"))
            if desired_position is not None and device_obj.get("position") != desired_position:
                updates["position"] = desired_position
            desired_face = desired_payload.get("face")
            if desired_face and device_obj.get("face") != desired_face:
                updates["face"] = desired_face
        desired_location = desired_payload.get("location")
        if allow_device_updates and desired_location and _extract_id(device_obj.get("location")) != desired_location:
            updates["location"] = desired_location
        desired_status = _status_value(desired_payload.get("status"))
        existing_status = _status_value(device_obj.get("status"))
        if desired_status and existing_status and desired_status.lower() != str(existing_status).lower():
            updates["status"] = desired_status

        if updates:
            try:
                await _patch_device_state(device_id, updates)
                logger.info(
                    "Updated existing NetBox device",
                    extra={"event": "netbox.device.update", "device_id": device_id, "updates": updates},
                )
            except HTTPException as exc:
                NETBOX_FAILURES.labels(operation="update_device").inc()
                device_errors.append(f"Failed to update device '{device.name}': {exc.detail}")

    parent_bay_name_by_local: Dict[Tuple[str, str], str] = {}
    parent_bay_id_by_name: Dict[Tuple[str, str], int] = {}
    module_bay_name_by_local: Dict[Tuple[str, str], str] = {}
    module_bay_id_by_name: Dict[Tuple[str, str], int] = {}
    for raw_device in raw_devices:
        if not isinstance(raw_device, dict):
            continue
        local_id = raw_device.get("id")
        if not local_id:
            continue
        parent_name = device_name_by_graph_id.get(local_id)
        if not parent_name:
            continue
        parent_device_id = device_id_by_name.get(parent_name)
        if not parent_device_id:
            parent_obj = await client.get_device(parent_name, site_obj)
            if parent_obj and parent_obj.get("id"):
                parent_device_id = parent_obj["id"]
                device_id_by_name[parent_name] = parent_device_id
        if not parent_device_id:
            continue

        device_bays = raw_device.get("deviceBays") or raw_device.get("device_bays") or []
        module_bays = raw_device.get("moduleBays") or raw_device.get("module_bays") or []

        if device_bays:
            existing = await _nb_list_results(
                "/api/dcim/device-bays/", {"device_id": parent_device_id, "limit": 2000}
            )
            existing_by_name = {
                (row.get("name") or "").strip(): row
                for row in existing or []
                if row.get("name")
            }
            for bay in device_bays:
                if not isinstance(bay, dict):
                    continue
                bay_name = (bay.get("name") or "").strip()
                bay_id = str(bay.get("id") or "")
                if bay_name:
                    if bay_id:
                        parent_bay_name_by_local[(str(local_id), bay_id)] = bay_name
                    row = existing_by_name.get(bay_name)
                    if row and row.get("id"):
                        if bay.get("position") is not None and row.get("position") != bay.get("position"):
                            await nb_patch(
                                f"/api/dcim/device-bays/{row['id']}/",
                                json={"position": bay.get("position")},
                            )
                        parent_bay_id_by_name[(parent_name, bay_name)] = int(row["id"])
                    else:
                        created = await nb_post(
                            "/api/dcim/device-bays/",
                            json={
                                "device": parent_device_id,
                                "name": bay_name,
                                "position": bay.get("position"),
                            },
                        )
                        if created and created.get("id"):
                            parent_bay_id_by_name[(parent_name, bay_name)] = int(created["id"])

        if module_bays:
            existing = await _nb_list_results(
                "/api/dcim/module-bays/", {"device_id": parent_device_id, "limit": 2000}
            )
            existing_by_name = {
                (row.get("name") or "").strip(): row
                for row in existing or []
                if row.get("name")
            }
            for bay in module_bays:
                if not isinstance(bay, dict):
                    continue
                bay_name = (bay.get("name") or "").strip()
                bay_id = str(bay.get("id") or "")
                if not bay_name:
                    continue
                if bay_id:
                    module_bay_name_by_local[(str(local_id), bay_id)] = bay_name
                row = existing_by_name.get(bay_name)
                if row and row.get("id"):
                    module_bay_id_by_name[(parent_name, bay_name)] = int(row["id"])
                    if bay.get("position") is not None and row.get("position") != bay.get("position"):
                        await nb_patch(
                            f"/api/dcim/module-bays/{row['id']}/",
                            json={"position": bay.get("position")},
                        )
                else:
                    created = await nb_post(
                        "/api/dcim/module-bays/",
                        json={
                            "device": parent_device_id,
                            "name": bay_name,
                            "position": bay.get("position"),
                        },
                    )
                    if created and created.get("id"):
                        module_bay_id_by_name[(parent_name, bay_name)] = int(created["id"])

    for raw_device in raw_devices:
        if not isinstance(raw_device, dict):
            continue
        local_id = raw_device.get("id")
        if not local_id:
            continue
        child_name = device_name_by_graph_id.get(local_id)
        if not child_name:
            continue
        parent_device_id = raw_device.get("parentDeviceId") or raw_device.get("parent_device_id")
        parent_bay_id = raw_device.get("parentBayId") or raw_device.get("parent_bay_id")
        installed_in = raw_device.get("installedIn") if isinstance(raw_device.get("installedIn"), dict) else {}
        if not parent_device_id:
            parent_device_id = installed_in.get("parentDeviceId")
        if not parent_bay_id:
            parent_bay_id = installed_in.get("bayId")
        if not parent_device_id or not parent_bay_id:
            continue
        parent_name = device_name_by_graph_id.get(str(parent_device_id))
        if not parent_name:
            continue
        parent_device_nb_id = device_id_by_name.get(parent_name)
        if not parent_device_nb_id:
            parent_obj = await client.get_device(parent_name, site_obj)
            if parent_obj and parent_obj.get("id"):
                parent_device_nb_id = parent_obj["id"]
                device_id_by_name[parent_name] = parent_device_nb_id
        if not parent_device_nb_id:
            continue
        bay_name = parent_bay_name_by_local.get((str(parent_device_id), str(parent_bay_id))) or str(parent_bay_id)
        bay_id = parent_bay_id_by_name.get((parent_name, bay_name))
        if bay_id is None:
            existing = await _nb_list_results(
                "/api/dcim/device-bays/", {"device_id": parent_device_nb_id, "limit": 2000}
            )
            for row in existing or []:
                if (row.get("name") or "").strip() == bay_name and row.get("id"):
                    bay_id = int(row["id"])
                    parent_bay_id_by_name[(parent_name, bay_name)] = bay_id
                    break
        child_device_id = device_id_by_name.get(child_name)
        if not child_device_id:
            child_obj = await client.get_device(child_name, site_obj)
            if child_obj and child_obj.get("id"):
                child_device_id = child_obj["id"]
                device_id_by_name[child_name] = child_device_id
        if bay_id and child_device_id:
            await nb_patch(
                f"/api/dcim/device-bays/{bay_id}/",
                json={"installed_device": child_device_id},
            )

    for raw_device in raw_devices:
        if not isinstance(raw_device, dict):
            continue
        modules = raw_device.get("modules") or []
        if not isinstance(modules, list):
            continue
        for module in modules:
            if not isinstance(module, dict):
                continue
            module_type_id = module.get("moduleTypeId") or module.get("module_type_id")
            parent_device_id = module.get("parentDeviceId") or raw_device.get("id")
            parent_module_bay_id = module.get("parentModuleBayId") or module.get("parent_module_bay_id")
            if not module_type_id or not parent_device_id or not parent_module_bay_id:
                continue
            parent_name = device_name_by_graph_id.get(str(parent_device_id))
            if not parent_name:
                continue
            parent_nb_id = device_id_by_name.get(parent_name)
            if not parent_nb_id:
                parent_obj = await client.get_device(parent_name, site_obj)
                if parent_obj and parent_obj.get("id"):
                    parent_nb_id = parent_obj["id"]
                    device_id_by_name[parent_name] = parent_nb_id
            if not parent_nb_id:
                continue
            bay_name = module_bay_name_by_local.get(
                (str(parent_device_id), str(parent_module_bay_id))
            ) or str(parent_module_bay_id)
            module_bay_id = module_bay_id_by_name.get((parent_name, bay_name))
            if module_bay_id is None:
                existing = await _nb_list_results(
                    "/api/dcim/module-bays/", {"device_id": parent_nb_id, "limit": 2000}
                )
                for row in existing or []:
                    if (row.get("name") or "").strip() == bay_name and row.get("id"):
                        module_bay_id = int(row["id"])
                        module_bay_id_by_name[(parent_name, bay_name)] = module_bay_id
                        break
            if module_bay_id:
                try:
                    await nb_post(
                        "/api/dcim/modules/",
                        json={
                            "device": parent_nb_id,
                            "module_bay": module_bay_id,
                            "module_type": module_type_id,
                        },
                    )
                except HTTPException:
                    pass

    port_plans_by_device: Dict[str, DevicePortsPlan] = {}
    for device in plan.devices:
        raw_device = raw_device_by_id.get(device.source_graph_id, {})
        if raw_device:
            port_plans_by_device[device.name] = _build_ports_plan(raw_device)
        elif plan.ports:
            # Fallback: build a minimal plan from the export plan when raw device data is missing
            fallback_ports = [p for p in plan.ports if p.device_name == device.name]
            if fallback_ports:
                port_plans_by_device[device.name] = DevicePortsPlan(
                    device_local_id=device.source_graph_id,
                    interfaces=[
                        SyncRackPort(
                            name=p.name,
                            type=p.type,
                            direction=(getattr(p, "direction", None) or "IN"),
                            description=_append_direction(None, getattr(p, "direction", None)),
                        )
                        for p in fallback_ports
                        if getattr(p, "netbox_object_type", None) in (None, "", "interface")
                    ],
                )

    for device_name, port_plan in port_plans_by_device.items():
        if not (port_plan.interfaces or port_plan.rear_ports or port_plan.front_ports or port_plan.power_ports):
            continue
        device_obj = await client.get_device(device_name, site_obj)
        if not device_obj:
            port_errors.append(f"Device not found when creating ports: {device_name}")
            continue
        try:
            await _sync_device_ports_exact(
                device_obj["id"],
                port_plan,
                device_name=device_name,
                created_port_index=created_port_index,
            )
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_interfaces").inc()
            port_errors.append(f"Failed to create ports for '{device_name}': {exc.detail}")

    def _resolve_port_ref(device_name: str, port_value: Any) -> Tuple[Optional[Dict[str, Any]], str]:
        key = _normalize_port_key(port_value)
        if not key:
            return None, "name"
        ref = port_ref_by_id.get((device_name, key))
        if ref:
            return ref, "id"
        ref = port_ref_by_name.get((device_name, key))
        if ref:
            return ref, "name"
        return None, "name"

    async def _fetch_port_object(
        *,
        device_name: str,
        port_name: str,
        family: str,
        ref: Optional[Dict[str, Any]],
    ) -> Optional[Dict[str, Any]]:
        if ref and isinstance(ref.get("id"), int) and isinstance(ref.get("type"), str):
            resolved = await client.get_port_by_id(ref["type"], ref["id"])
            if resolved:
                return resolved
        device_obj = await client.get_device(device_name, site_obj)
        if not device_obj or not device_obj.get("id"):
            return None
        device_id = device_obj["id"]
        normalized_family = normalize_family(family) or "interface"
        normalized_name = normalize_name(port_name)
        source = "miss"
        if normalized_name:
            created_key = (device_name, normalized_family, normalized_name)
            if created_key in created_port_index:
                source = "created_index"
                logger.debug(
                    "Resolve termination",
                    extra={
                        "event": "netbox.cable.termination.resolve",
                        "device": device_name,
                        "raw_family": family,
                        "raw_name": port_name,
                        "normalized_family": normalized_family,
                        "normalized_name": normalized_name,
                        "source": source,
                    },
                )
                return {"id": created_port_index[created_key]}

        index_key = (device_id, normalized_family)
        if index_key not in existing_port_index:
            if normalized_family == "rear_port":
                rows = await _nb_list_results(
                    "/api/dcim/rear-ports/", {"device_id": device_id, "limit": 2000}
                )
            elif normalized_family == "front_port":
                rows = await _nb_list_results(
                    "/api/dcim/front-ports/", {"device_id": device_id, "limit": 2000}
                )
            else:
                rows = await _nb_list_results(
                    "/api/dcim/interfaces/", {"device_id": device_id, "limit": 2000}
                )
            existing_port_index[index_key] = {
                name: row
                for row in rows
                if (name := normalize_name(row.get("name")))
            }
        if normalized_name:
            resolved = existing_port_index[index_key].get(normalized_name)
            if resolved:
                source = "fetched_index"
                logger.debug(
                    "Resolve termination",
                    extra={
                        "event": "netbox.cable.termination.resolve",
                        "device": device_name,
                        "raw_family": family,
                        "raw_name": port_name,
                        "normalized_family": normalized_family,
                        "normalized_name": normalized_name,
                        "source": source,
                    },
                )
                return resolved

        logger.debug(
            "Resolve termination",
            extra={
                "event": "netbox.cable.termination.resolve",
                "device": device_name,
                "raw_family": family,
                "raw_name": port_name,
                "normalized_family": normalized_family,
                "normalized_name": normalized_name,
                "source": source,
            },
        )
        return None

    def _extract_cable_id(port_obj: Optional[Dict[str, Any]]) -> Optional[int]:
        if not port_obj:
            return None
        cable = port_obj.get("cable")
        if isinstance(cable, dict):
            return cable.get("id")
        if isinstance(cable, int):
            return cable
        return None

    def _termination_type_from_family(family: str) -> str:
        normalized = normalize_family(family) or "interface"
        if normalized == "rear_port":
            return "dcim.rearport"
        if normalized == "front_port":
            return "dcim.frontport"
        return "dcim.interface"

    existing_cables_by_pair: Dict[str, Dict[str, Any]] = {}
    try:
        existing_cables = await client.list_cables(site_id, location_name)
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

    def _ensure_direction_marker(description: Optional[str], direction: str) -> str:
        marker = f"[LEONARDO] dir={direction}"
        if not description:
            return marker
        regex = re.compile(r"\[LEONARDO\]\s*dir\s*=\s*(in|out)", re.IGNORECASE)
        match = regex.search(description)
        if match:
            current = match.group(1).lower()
            if current == direction:
                return description
            return regex.sub(marker, description)
        return f"{description.strip()} {marker}"

    raw_connections: List[Any] = graph_payload.get("connections") or []
    patch_panel_connections: List[Dict[str, Any]] = []
    for raw_conn in raw_connections:
        if not isinstance(raw_conn, dict):
            continue
        patch_panel = raw_conn.get("patchPanel") if isinstance(raw_conn.get("patchPanel"), dict) else None
        if not patch_panel or not patch_panel.get("enabled"):
            continue
        pp_device_name = _coerce(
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
        in_name = _coerce((in_pick or {}).get("netboxPortName"))
        out_name = _coerce((out_pick or {}).get("netboxPortName"))
        if not pp_device_name or not in_name or not out_name:
            port_errors.append("Patch panel export missing device or port mapping")
            continue
        a_device_name = device_name_by_graph_id.get(raw_conn.get("fromDevice") or "")
        b_device_name = device_name_by_graph_id.get(raw_conn.get("toDevice") or "")
        if not a_device_name or not b_device_name:
            port_errors.append("Patch panel export missing source/target device mapping")
            continue
        patch_panel_connections.append(
            {
                "pp_device": pp_device_name,
                "pp_in": in_pick,
                "pp_out": out_pick,
                "pp_in_name": in_name,
                "pp_out_name": out_name,
                "a_device": a_device_name,
                "a_port": _coerce(raw_conn.get("fromPort")) or "unknown-port",
                "b_device": b_device_name,
                "b_port": _coerce(raw_conn.get("toPort")) or "unknown-port",
            }
        )

    if patch_panel_connections:
        for conn in patch_panel_connections:
            planned_pair = _norm_pair(conn["a_device"], conn["a_port"], conn["b_device"], conn["b_port"])
            existing_cable = existing_cables_by_pair.get(planned_pair)
            if existing_cable and existing_cable.get("id"):
                try:
                    await nb_delete(f"/api/dcim/cables/{existing_cable['id']}/")
                    existing_cables_by_pair.pop(planned_pair, None)
                except HTTPException as exc:
                    NETBOX_FAILURES.labels(operation="delete_cable").inc()
                    cable_errors.append(
                        f"Failed to delete existing cable for patch panel insertion: {exc.detail}"
                    )

        for conn in patch_panel_connections:
            device_obj = await client.get_device(conn["pp_device"], site_obj)
            if not device_obj or not device_obj.get("id"):
                port_errors.append(f"Patch panel device not found in NetBox: {conn['pp_device']}")
                continue
            device_id = device_obj["id"]
            for direction, pick, port_name in (
                ("in", conn["pp_in"], conn["pp_in_name"]),
                ("out", conn["pp_out"], conn["pp_out_name"]),
            ):
                port_id = pick.get("netboxPortId") if isinstance(pick, dict) else None
                port_obj = None
                port_family = "interface"
                if isinstance(port_id, int):
                    for kind in ("interface", "rear_port", "front_port"):
                        port_obj = await client.get_port_by_id(kind, port_id)
                        if port_obj:
                            port_family = kind
                            break
                if not port_obj:
                    port_obj = await client.get_interface(device_id, port_name)
                    if port_obj:
                        port_family = "interface"
                    if not port_obj:
                        port_obj = await client.get_rear_port(device_id, port_name)
                        if port_obj:
                            port_family = "rear_port"
                    if not port_obj:
                        port_obj = await client.get_front_port(device_id, port_name)
                        if port_obj:
                            port_family = "front_port"
                desired_desc = _ensure_direction_marker(
                    port_obj.get("description") if isinstance(port_obj, dict) else None,
                    direction,
                )
                if port_obj and port_obj.get("id"):
                    if desired_desc != (port_obj.get("description") or ""):
                        path = (
                            "/dcim/interfaces/"
                            if port_family == "interface"
                            else "/dcim/rear-ports/"
                            if port_family == "rear_port"
                            else "/dcim/front-ports/"
                        )
                        try:
                            await _mcp_patch(f"{path}{port_obj['id']}/", {"description": desired_desc})
                        except HTTPException:
                            if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
                                await nb_patch(
                                    f"/api{path}{port_obj['id']}/",
                                    json={"description": desired_desc},
                                )
                            else:
                                raise
                    continue
                payload = {
                    "device": device_id,
                    "name": port_name,
                    "type": "other",
                    "description": desired_desc,
                }
                try:
                    created = await nb_post("/api/dcim/interfaces/", json=payload)
                    if created and created.get("id"):
                        created_ports_count += 1
                except HTTPException as exc:
                    NETBOX_FAILURES.labels(operation="create_interfaces").inc()
                    port_errors.append(
                        f"Failed to create patch panel port '{port_name}': {exc.detail}"
                    )

    async def _patch_cable_label(cable_id: int, label: str) -> None:
        if not cable_id or not label:
            return
        updates = {"label": label}
        try:
            await _mcp_patch(f"/dcim/cables/{cable_id}/", updates)
        except HTTPException:
            if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
                await nb_patch(f"/api/dcim/cables/{cable_id}/", json=updates)
            else:
                raise

    for cable in plan.cables:
        planned_pair = _norm_pair(cable.a_device, cable.a_port, cable.b_device, cable.b_port)
        existing_cable = existing_cables_by_pair.get(planned_pair)
        if cable.exists:
            if not cable.conflicts and existing_cable and cable.label:
                if not _labels_equal(cable.label, existing_cable.get("label")):
                    try:
                        await _patch_cable_label(existing_cable.get("id"), _norm_text(cable.label))
                    except HTTPException as exc:
                        NETBOX_FAILURES.labels(operation="update_cable").inc()
                        cable_errors.append(
                            f"Failed to update cable label for '{cable.label}': {exc.detail}"
                        )
            continue
        force_cable = cable.key in forced_cable_keys
        if cable.conflicts and not force_cable:
            continue
        a_ref, a_lookup = _resolve_port_ref(cable.a_device, cable.a_port)
        b_ref, b_lookup = _resolve_port_ref(cable.b_device, cable.b_port)
        a_meta = {"device": cable.a_device, "port": cable.a_port, "lookup": a_lookup}
        b_meta = {"device": cable.b_device, "port": cable.b_port, "lookup": b_lookup}
        try:
            a_port_obj = await _fetch_port_object(
                device_name=cable.a_device,
                port_name=cable.a_port,
                family=cable.a_family or "interface",
                ref=a_ref,
            )
            b_port_obj = await _fetch_port_object(
                device_name=cable.b_device,
                port_name=cable.b_port,
                family=cable.b_family or "interface",
                ref=b_ref,
            )
            if not a_port_obj or not a_port_obj.get("id"):
                cable_errors.append(
                    (
                        "Failed to resolve termination A: "
                        f"device='{a_meta['device']}' port='{a_meta['port']}' "
                        f"family='{cable.a_family or 'interface'}' (not found in NetBox)"
                    )
                )
                continue
            if not b_port_obj or not b_port_obj.get("id"):
                cable_errors.append(
                    (
                        "Failed to resolve termination B: "
                        f"device='{b_meta['device']}' port='{b_meta['port']}' "
                        f"family='{cable.b_family or 'interface'}' (not found in NetBox)"
                    )
                )
                continue

            payload: Dict[str, Any] = {
                "termination_a_type": _termination_type_from_family(cable.a_family or "interface"),
                "termination_a_id": a_port_obj["id"],
                "termination_b_type": _termination_type_from_family(cable.b_family or "interface"),
                "termination_b_id": b_port_obj["id"],
            }
            if cable.label:
                payload["label"] = cable.label
            if cable.comments:
                payload["comments"] = cable.comments

            blocking_cable_ids = {
                cid for cid in (_extract_cable_id(a_port_obj), _extract_cable_id(b_port_obj)) if cid
            }
            if blocking_cable_ids and not force_cable:
                cable_errors.append(
                    f"Cable endpoints already connected for {cable.label or cable.a_device}: "
                    "use force to rewire"
                )
                continue
            if blocking_cable_ids and force_cable:
                delete_failed = False
                for cable_id in blocking_cable_ids:
                    try:
                        await nb_delete(f"/api/dcim/cables/{cable_id}/")
                    except HTTPException as exc:
                        delete_failed = True
                        NETBOX_FAILURES.labels(operation="delete_cable").inc()
                        cable_errors.append(
                            f"Failed to delete blocking cable {cable_id} for {cable.label or cable.a_device}: {exc.detail}"
                        )
                if delete_failed:
                    continue
            await create_cable(payload)
            created_cables_count += 1
        except HTTPException as exc:
            NETBOX_FAILURES.labels(operation="create_cable").inc()
            detail = exc.detail
            lookup_notes = [
                f"a={a_meta['device']}:{a_meta['port']} via {a_meta['lookup']} lookup",
                f"b={b_meta['device']}:{b_meta['port']} via {b_meta['lookup']} lookup",
            ]
            suffix = f" (termination lookup: {', '.join(lookup_notes)})" if lookup_notes else ""
            cable_errors.append(
                f"Failed to create cable '{cable.label or cable.a_device}': {detail}{suffix}"
            )

    try:
        final_plan = await build_export_plan(graph_payload, config_payload, ExportPlannerClient())
    except HTTPException:
        NETBOX_FAILURES.labels(operation="apply_export_plan").inc()
        raise
    except Exception:
        NETBOX_FAILURES.labels(operation="apply_export_plan").inc()
        raise

    if _plan_has_unforced_conflicts(final_plan, forced_device_names, forced_cable_keys):
        raise HTTPException(status_code=409, detail={"detail": "Export plan has conflicts", "plan": final_plan.dict()})

    all_errors = device_errors + port_errors + cable_errors

    logger.info(
        "NetBox apply-export summary",
        extra={
            "event": "netbox.apply_export.summary",
            "created_devices": created_devices_count,
            "created_ports": created_ports_count,
            "created_cables": created_cables_count,
            "errors": len(all_errors),
        },
    )

    entry = AuditEntry(
        id=str(uuid4()),
        timestamp=now_iso(),
        userId=user.id if user else None,
        action="netbox.apply-export",
        projectId=str(project_id) if project_id else None,
        details={
            "site": site_key,
            "location": location_name,
            "createdDevices": created_devices_count,
            "createdInterfaces": created_ports_count,
            "createdCables": created_cables_count,
            "updatedDevices": updated_devices_count,
            "updatedDeviceDetails": updated_device_details,
            "errors": all_errors,
        },
    )
    write_audit(entry)

    return {
        "ok": len(all_errors) == 0,
        "plan": final_plan.dict(),
        "createdDevices": created_devices_count,
        "createdPorts": created_ports_count,
        "createdCables": created_cables_count,
        "updatedDevices": updated_devices_count,
        "updatedDeviceDetails": updated_device_details,
        "errors": all_errors,
    }


def _pick_first(body: Dict[str, Any], *keys: str) -> Any:
    for key in keys:
        if key in body and body[key] is not None:
            return body[key]
    return None


@router.post("/prepare-device")
async def prepare_device(body: Dict[str, Any]):
    """
    Resolve references & return ready-to-POST payload for dcim.devices.
    Accepts either slugs or names:
      site: slug OR name
      role: slug OR name
      manufacturer: slug OR name (optional)
      device_type: model OR slug
    """
    normalized = dict(body or {})
    device_role_requested = any(k in normalized for k in ("device_role", "deviceRole"))

    # Normalize aliases / camelCase inputs
    site_input = _pick_first(normalized, "site")
    role_input = _pick_first(normalized, "role", "device_role", "deviceRole")
    dtype_input = _pick_first(normalized, "device_type", "deviceType")
    custom_fields_input = _pick_first(normalized, "custom_fields", "customFields")

    normalized["site"] = site_input
    normalized["role"] = role_input
    normalized["device_type"] = dtype_input
    if custom_fields_input is not None:
        normalized["custom_fields"] = custom_fields_input

    required = ["name", "site", "role", "device_type"]
    missing = [k for k in required if not normalized.get(k)]
    if missing:
        raise HTTPException(400, f"Missing fields: {', '.join(missing)}")

    # normalize to lower-case strings where appropriate
    name = str(normalized["name"]).strip()
    role_in = str(normalized["role"]).strip()
    dtype_in = str(normalized["device_type"]).strip()

    # Site (accept id, slug, or name)
    site_raw = normalized.get("site")
    site_obj: Dict[str, Any]
    site_id: int
    if isinstance(site_raw, int) or (isinstance(site_raw, str) and site_raw.isdigit()):
        site_id_int = int(site_raw)
        try:
            data = await mcp_call_tool("netbox_get_sites", {"id": site_id_int, "limit": 1})
            lst = (unwrap_result(data) or {}).get("results") or []
            if lst:
                site_obj = lst[0]
            else:
                raise HTTPException(404, "Site not found via MCP by id")
        except Exception as e:
            if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
                try:
                    site_obj = await nb_get(f"/api/dcim/sites/{site_id_int}/")
                except Exception:
                    site_obj = None  # fallback to slug/name resolution
            else:
                site_obj = None
        if site_obj is None:
            # fallback to slug/name resolution with the string form
            site_in = str(site_raw).strip()
        else:
            site_id = site_obj["id"]
            site_in = str(site_obj.get("slug") or site_obj.get("name") or site_id)
    else:
        site_in = str(site_raw).strip()
        site_obj = None

    # Site
    if not site_obj:
        site_obj = await resolve_one_mcp_or_rest(
            mcp_tool="netbox_get_sites",
            rest_path="/api/dcim/sites/",
            try_filters=({"name": site_in}, {"slug": site_in}),
        )
    site_id = site_obj["id"]

    # Role (robust: MCP list match, then REST /api/dcim/device-roles/)
    role_obj = await resolve_role_safely(role_in)
    role_id = role_obj["id"]

    # Manufacturer (optional)
    manufacturer_id = None
    if normalized.get("manufacturer"):
        manu_in = str(normalized["manufacturer"]).strip()
        manu_obj = await resolve_one_mcp_or_rest(
            mcp_tool="netbox_get_manufacturers",
            rest_path="/api/dcim/manufacturers/",
            try_filters=({"name": manu_in}, {"slug": manu_in}),
        )
        manufacturer_id = manu_obj["id"]

    # Device Type (model OR slug; try case-insensitive model too)
    dtype_obj = await resolve_one_mcp_or_rest(
        mcp_tool="netbox_get_device_types",
        rest_path="/api/dcim/device-types/",
        try_filters=(
            {"slug": dtype_in},
            {"model": dtype_in},
            {"model__ic": dtype_in},  # new: case-insensitive model contains
        ),
    )
    device_type_id = dtype_obj["id"]

    payload: Dict[str, Any] = {
        "name": name,
        "site": site_id,
        "role": role_id,
        "device_type": device_type_id,
        "status": (normalized.get("status") or "active").lower(),
    }
    if device_role_requested:
        payload["device_role"] = role_id

    # Optional passthroughs
    for key in ("serial", "tenant", "tags", "custom_fields", "location"):
        if normalized.get(key) is not None:
            payload[key] = normalized[key]

    # Optional rack placement (NetBox will validate)
    if normalized.get("rack"):
        payload["rack"] = normalized["rack"]
    if normalized.get("position") is not None:
        payload["position"] = normalized["position"]
    if normalized.get("face"):
        payload["face"] = normalized["face"]

    return {
        "ready_to_post": True,
        "payload": payload,
        "resolved": {
            "site_id": site_id,
            "role_id": role_id,
            "device_type_id": device_type_id,
            "manufacturer_id": manufacturer_id,
        },
    }

async def resolve_one_mcp_or_rest(*, mcp_tool: str, rest_path: str, try_filters: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Try MCP with several filters; fall back to direct REST if available.
    """
    last_err: Optional[Exception] = None
    for f in try_filters:
        try:
            res = await mcp_call_tool(mcp_tool, {**f, "limit": 1})
            lst = (unwrap_result(res) or {}).get("results") or []
            if lst:
                return lst[0]
        except Exception as e:
            last_err = e
            break  # if MCP tool missing, stop trying
    # REST fallback with same filters
    if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
        for f in try_filters:
            try:
                data = await nb_get(rest_path, params={**f, "limit": 1})
                lst = data.get("results") or []
                if lst:
                    return lst[0]
            except Exception as e:
                last_err = e
                continue
    if last_err:
        raise last_err
    raise HTTPException(404, f"Object not found via {mcp_tool} / {rest_path}")

async def resolve_role_safely(role_in: str) -> Dict[str, Any]:
    """
    Resolve a Device Role by slug or name across NetBox.
    Strategy:
      1) MCP list and local match
      2) REST /api/dcim/device-roles/ full list (and vm_role toggles)
    """
    numeric_role = str(role_in).strip()
    if numeric_role.isdigit():
        role_id = int(numeric_role)
        if NETBOX_DIRECT_BASE and NETBOX_TOKEN:
            try:
                return await nb_get(f"/api/dcim/device-roles/{role_id}/")
            except HTTPException:
                pass
        try:
            data = await mcp_call_tool("netbox_get_device_roles", {"id": role_id, "limit": 1})
            lst = (unwrap_result(data) or {}).get("results") or []
            if lst:
                return lst[0]
        except Exception:
            pass

    target = (role_in or "").strip().lower()
    attempts: list[str] = []

    def pick(rows):
        for r in rows or []:
            if target in {
                (r.get("slug") or "").strip().lower(),
                (r.get("name") or "").strip().lower(),
            }:
                return r
        return None

    # 1) MCP list
    try:
        data = await mcp_call_tool("netbox_get_device_roles", {"limit": 1000})
        results = (unwrap_result(data) or {}).get("results") or []
        m = pick(results)
        if m:
            return m
        attempts.append("MCP list: no match")
    except Exception as e:
        attempts.append(f"MCP list failed: {e}")

    # 2) REST v3 path: unfiltered list, then explicit vm_role true/false
    try:
        res = await nb_get("/api/dcim/device-roles/", params={"limit": 2000})
        m = pick(res.get("results"))
        if m:
            return m
        for vm in (True, False):
            res = await nb_get("/api/dcim/device-roles/", params={"limit": 2000, "vm_role": str(vm).lower()})
            m = pick(res.get("results"))
            if m:
                return m
        attempts.append("REST /device-roles/: no match")
    except HTTPException as e:
        attempts.append(f"REST /device-roles/ error: {getattr(e, 'detail', e)}")

    raise HTTPException(404, {"detail": "Device role not found", "input": role_in, "attempts": attempts})


def _generate_port_names(base: str, qty: int, existing: set[str]) -> List[str]:
    trimmed = str(base or "").strip()
    match = re.match(r"^(.*?)(\d+)\s*$", trimmed)
    prefix = (match.group(1) or "").strip() if match else trimmed
    if not prefix:
        prefix = trimmed or "PORT"
    start = int(match.group(2)) if match else 1
    count = max(1, int(qty or 1))
    next_number = max(1, start)
    names: List[str] = []
    tried_plain = False

    while len(names) < count:
        if count == 1 and not match and not tried_plain:
            candidate = prefix
            tried_plain = True
        else:
            candidate = f"{prefix} {next_number}".strip()
            next_number += 1
        key = candidate.lower()
        if key in existing:
            continue
        existing.add(key)
        names.append(candidate)

    if not names:
        fallback = f"{prefix} 1".strip()
        idx = 2
        while fallback.lower() in existing:
            fallback = f"{prefix} {idx}".strip()
            idx += 1
        existing.add(fallback.lower())
        names.append(fallback)

    return names


def _expand_port_plan(items: List[NetboxPortPlanItem], existing: set[str]) -> List[Dict[str, Any]]:
    expanded: List[Dict[str, Any]] = []
    for entry in items:
        explicit_name = (entry.name or "").strip()
        if explicit_name:
            existing.add(explicit_name.lower())
            expanded.append({"name": explicit_name, "type": entry.type, "direction": entry.direction})
            continue
        base = (entry.name_prefix or "").strip()
        if not base:
            continue
        names = _generate_port_names(base, entry.count, existing)
        for name in names:
            expanded.append({"name": name, "type": entry.type, "direction": entry.direction})
    return expanded


def _port_description_from_direction(direction: Optional[str]) -> Optional[str]:
    if not direction:
        return None
    normalized = str(direction).strip().lower()
    if normalized not in {"in", "out"}:
        return None
    return _mark_description(f"dir={normalized}")

@router.post("/create-device")
async def create_device(body: Dict[str, Any]):
    """
    Create a device via MCP (`netbox_create_device`).
    If `payload` not provided, we prepare first (so UI can send raw strings).
    """
    payload = body.get("payload")
    if not payload:
        prepared = await prepare_device(body)
        payload = prepared["payload"]

    # MCP first
    try:
        created = await mcp_call_tool("netbox_create_device", {"payload": payload})
        _log_mcp_used("/api/netbox/create-device[POST]", "netbox_create_device")
        return unwrap_result(created)
    except HTTPException as mcp_err:
        last_mcp_error = getattr(mcp_err, "detail", str(mcp_err))
        _log_rest_fallback("/api/netbox/create-device[POST]", str(last_mcp_error))
        # Optional REST fallback if configured
        try:
            created = await nb_post("/api/dcim/devices/", json=payload)
            return created
        except HTTPException as rest_err:
            status = getattr(rest_err, "status_code", 400)
            detail = getattr(rest_err, "detail", None)
            if detail is None:
                detail = rest_err.args[0] if getattr(rest_err, "args", None) else str(rest_err)
            raise HTTPException(status_code=status, detail={"detail": detail, "last_mcp_error": last_mcp_error})
        except Exception as rest_err:
            raise HTTPException(status_code=502, detail={"detail": str(rest_err), "last_mcp_error": last_mcp_error})


async def _fetch_netbox_device_detail(device_id: int) -> Dict[str, Any]:
    if USE_MCP:
        try:
            data = await mcp_call_tool("netbox_get_devices", {"id": device_id, "limit": 1})
            _log_mcp_used(f"/api/netbox/devices/{device_id}[GET]", "netbox_get_devices")
            results = (unwrap_result(data) or {}).get("results") or []
            if results:
                return results[0]
        except Exception as exc:
            _log_rest_fallback(f"/api/netbox/devices/{device_id}[GET]", str(exc))
    return await nb_get(f"/api/dcim/devices/{device_id}/")


@router.post("/devices/create")
async def create_netbox_device(req: CreateNetboxDeviceRequest):
    project_id = str(req.project_id)
    if not project_id:
        raise HTTPException(400, "project_id is required")
    if not req.name:
        raise HTTPException(400, "name is required")

    site_id = req.site_id
    if not site_id:
        site_key = (req.site or "").strip()
        if not site_key:
            raise HTTPException(400, "site_id or site is required")
        site_obj = await resolve_one_mcp_or_rest(
            mcp_tool="netbox_get_sites",
            rest_path="/api/dcim/sites/",
            try_filters=[{"slug": site_key}, {"name": site_key}],
        )
        site_id = int(site_obj.get("id"))

    payload = {
        "name": req.name,
        "site": site_id,
        "device_type": req.device_type_id,
        "role": req.device_role_id,
    }

    # Create device via MCP, then REST fallback.
    try:
        created = await mcp_call_tool("netbox_create_device", {"payload": payload})
        _log_mcp_used("/api/netbox/devices/create[POST]", "netbox_create_device")
        device_obj = unwrap_result(created)
    except HTTPException as mcp_err:
        status = getattr(mcp_err, "status_code", None)
        if status == 400:
            detail = _unwrap_netbox_error_detail(getattr(mcp_err, "detail", None))
            raise HTTPException(400, {"detail": detail or mcp_err.detail})
        last_mcp_error = getattr(mcp_err, "detail", str(mcp_err))
        _log_rest_fallback("/api/netbox/devices/create[POST]", str(last_mcp_error))
        try:
            device_obj = await nb_post("/api/dcim/devices/", json=payload)
        except HTTPException as rest_err:
            rest_status = getattr(rest_err, "status_code", None)
            rest_detail = _unwrap_netbox_error_detail(getattr(rest_err, "detail", None))
            if rest_status == 400:
                raise HTTPException(400, {"detail": rest_detail or rest_err.detail})
            raise

    device_id = device_obj.get("id") if isinstance(device_obj, dict) else None
    if device_id is None:
        raise HTTPException(502, {"detail": "NetBox device create did not return an id"})

    plan = req.ports_plan or NetboxDevicePortsPlan()
    interfaces_plan = _expand_port_plan(plan.interfaces, set())
    rear_plan = _expand_port_plan(plan.rear_ports, set())
    front_plan = _expand_port_plan(plan.front_ports, set())
    power_plan = _expand_port_plan(plan.power_ports, set())

    created_counts = {"interfaces": 0, "rear_ports": 0, "front_ports": 0, "power_ports": 0}

    if interfaces_plan:
        errors: List[Dict[str, Any]] = []
        for iface in interfaces_plan:
            payload = {
                "device": device_id,
                "name": iface["name"],
                "type": _normalize_interface_type(iface.get("type"), None) or "other",
            }
            description = _port_description_from_direction(iface.get("direction"))
            if description:
                payload["description"] = description
            try:
                await nb_post("/api/dcim/interfaces/", json=payload)
                created_counts["interfaces"] += 1
            except HTTPException as exc:
                errors.append({"input": iface, "error": exc.detail})
        if errors:
            logger.error(
                "NetBox interface creation failed",
                extra={"event": "netbox.device.create_ports_failed", "group": "interfaces", "errors": errors},
            )
            raise HTTPException(
                502,
                {
                    "detail": "Device created but interface create failed",
                    "device_id": device_id,
                    "errors": errors,
                },
            )

    rear_created: List[Dict[str, Any]] = []
    if rear_plan:
        errors = []
        for rp in rear_plan:
            payload = {
                "device": device_id,
                "name": rp["name"],
                "type": str(rp.get("type") or "other").lower(),
                "positions": 1,
            }
            description = _port_description_from_direction(rp.get("direction"))
            if description:
                payload["description"] = description
            try:
                created = await nb_post("/api/dcim/rear-ports/", json=payload)
                rear_created.append(created)
                created_counts["rear_ports"] += 1
            except HTTPException as exc:
                errors.append({"input": rp, "error": exc.detail})
        if errors:
            logger.error(
                "NetBox rear port creation failed",
                extra={"event": "netbox.device.create_ports_failed", "group": "rear_ports", "errors": errors},
            )
            raise HTTPException(
                502,
                {
                    "detail": "Device created but rear port create failed",
                    "device_id": device_id,
                    "errors": errors,
                },
            )

    if front_plan:
        errors = []
        if not rear_created:
            errors.append({"detail": "Front ports require rear ports; none created"})
        for idx, fp in enumerate(front_plan):
            if idx >= len(rear_created):
                errors.append({"input": fp, "error": "Rear port missing for front port"})
                continue
            rear_id = rear_created[idx].get("id")
            payload = {
                "device": device_id,
                "name": fp["name"],
                "type": str(fp.get("type") or "other").lower(),
                "rear_port": rear_id,
                "rear_port_position": 1,
            }
            description = _port_description_from_direction(fp.get("direction"))
            if description:
                payload["description"] = description
            try:
                await nb_post("/api/dcim/front-ports/", json=payload)
                created_counts["front_ports"] += 1
            except HTTPException as exc:
                errors.append({"input": fp, "error": exc.detail})
        if errors:
            logger.error(
                "NetBox front port creation failed",
                extra={"event": "netbox.device.create_ports_failed", "group": "front_ports", "errors": errors},
            )
            raise HTTPException(
                502,
                {
                    "detail": "Device created but front port create failed",
                    "device_id": device_id,
                    "errors": errors,
                },
            )

    if power_plan:
        errors = []
        for pp in power_plan:
            payload = {
                "device": device_id,
                "name": pp["name"],
                "type": str(pp.get("type") or "other").lower(),
            }
            description = _port_description_from_direction(pp.get("direction"))
            if description:
                payload["description"] = description
            try:
                await nb_post("/api/dcim/power-ports/", json=payload)
                created_counts["power_ports"] += 1
            except HTTPException as exc:
                errors.append({"input": pp, "error": exc.detail})
        if errors:
            logger.error(
                "NetBox power port creation failed",
                extra={"event": "netbox.device.create_ports_failed", "group": "power_ports", "errors": errors},
            )
            raise HTTPException(
                502,
                {
                    "detail": "Device created but power port create failed",
                    "device_id": device_id,
                    "errors": errors,
                },
            )

    nb_device_detail = await _fetch_netbox_device_detail(int(device_id))
    created_project_device = await _import_netbox_device_to_project(
        project_id, nb_device_detail, canvas_key="master"
    )
    if created_project_device is None:
        raise HTTPException(404, "Project not found or device import failed")

    # Create licenses in SoT-DB if provided
    sot_device_id = None
    if req.licenses_plan and is_db_enabled():
        try:
            from .sotdb.repository import SotDbRepository as _SotLicRepo
            _sot_lic_repo = _SotLicRepo()
            session_factory = get_sessionmaker()
            with session_factory() as sot_session:
                # Find SoT device by name and site
                sot_devices = _sot_lic_repo.list_devices(sot_session, site_id=req.site_id)
                sot_device = next((d for d in sot_devices if d["name"] == req.name), None)
                if sot_device:
                    sot_device_id = sot_device["id"]
                else:
                    # Create a SoT device to hold the licenses
                    result = _sot_lic_repo.create_device(
                        sot_session,
                        name=req.name,
                        device_type_id=req.device_type_id,
                        role_id=req.device_role_id,
                        site_id=req.site_id or 1,
                    )
                    if isinstance(result, dict):
                        sot_device_id = result["id"]
                if sot_device_id:
                    for lic_item in req.licenses_plan:
                        _sot_lic_repo.create_device_license(
                            sot_session,
                            device_id=sot_device_id,
                            license_name=lic_item.license_name,
                            product_code=lic_item.product_code,
                            model=lic_item.model,
                        )
                sot_session.commit()
        except Exception:
            logger.warning("Failed to create SoT-DB licenses for device %s", req.name, exc_info=True)

    logger.info(
        "NetBox device created and imported",
        extra={
            "event": "netbox.device.created",
            "project_id": project_id,
            "netbox_id": device_id,
            "device_name": nb_device_detail.get("name"),
            "ports_created": created_counts,
        },
    )

    return {
        "netbox_id": device_id,
        "name": nb_device_detail.get("name"),
        "device": created_project_device,
    }


class EnsureDeviceBody(BaseModel):
    name: str
    site: str | int
    role: str | int
    device_type: str = Field(alias="deviceType")
    manufacturer: Optional[str] = None
    status: Optional[str] = None
    tenant: Optional[str | int] = None
    tags: Optional[List[Any]] = None
    custom_fields: Optional[Dict[str, Any]] = Field(default=None, alias="customFields")
    location: Optional[int] = None
    rack: Optional[int] = None
    position: Optional[int] = None
    face: Optional[str] = None
    u_height: Optional[int] = Field(default=None, alias="uHeight")
    serial: Optional[str] = None

    class Config:
        allow_population_by_field_name = True

    @root_validator(pre=True)
    def _normalize_keys(cls, values: Dict[str, Any]):
        data = dict(values or {})
        if "device_type" not in data and "deviceType" in data:
            data["device_type"] = data.get("deviceType")
        if "role" not in data:
            if "deviceRole" in data:
                data["role"] = data.get("deviceRole")
            elif "device_role" in data:
                data["role"] = data.get("device_role")
        if "deviceType" not in data and "device_type" in data:
            data["deviceType"] = data.get("device_type")
        return data


def _is_position_occupied_error(detail: Mapping[str, Any]) -> bool:
    """
    Return True if the NetBox error payload indicates that the requested
    device position is already occupied or cannot fit.
    """
    error_values: list[Any] = []
    for key in ("position", "u"):
        if key in detail:
            error_values.append(detail.get(key))

    if not error_values:
        return False

    for entry in error_values:
        entries = entry if isinstance(entry, list) else [entry]
        for msg in entries:
            try:
                text = str(msg).lower()
            except Exception:
                continue
            occupied = "already occupied" in text or "sufficient space" in text
            has_type_hint = "device type" in text or "accommodate this device type" in text
            if occupied and (has_type_hint or "sufficient space" in text):
                return True

    return False


def _parse_netbox_error_payload(detail: Any) -> Mapping[str, Any] | None:
    if isinstance(detail, Mapping):
        return detail
    if not isinstance(detail, str):
        return None

    candidate = detail.strip()
    for sep in (" :: ", ": "):
        if sep in candidate:
            candidate = candidate.split(sep, 1)[1].strip()
            break
    if "{" in candidate:
        candidate = candidate[candidate.find("{") :].strip()
    try:
        parsed = json.loads(candidate)
    except Exception:
        try:
            parsed = ast.literal_eval(candidate)
        except Exception:
            return None
    if isinstance(parsed, Mapping):
        return parsed
    return None


def _unwrap_netbox_error_detail(detail: Any) -> Mapping[str, Any] | None:
    candidates: List[Any] = []
    if isinstance(detail, Mapping):
        candidates.append(detail)
        candidates.append(detail.get("detail"))
        candidates.append(detail.get("last_mcp_error"))
    else:
        candidates.append(detail)

    for candidate in candidates:
        parsed = _parse_netbox_error_payload(candidate)
        if not isinstance(parsed, Mapping):
            continue
        if parsed.get("upstream") == "netbox" and isinstance(parsed.get("detail"), dict):
            return parsed["detail"]
        if isinstance(parsed.get("detail"), dict):
            return parsed["detail"]
        return parsed
    return None


def _device_name_variants(raw: str) -> List[str]:
    """
    Generate name variants for NetBox lookups, in priority order.

    Examples:
      "S CCU.01-2" -> ["S CCU.01-2", "CCU.01-2", "S CCU.01", "CCU.01"]
      "s router-3" -> ["s router-3", "router-3", "s router", "router"]
    """
    raw = (raw or "").strip()
    variants: List[str] = []
    if not raw:
        return variants

    def add(name: str) -> None:
        name = name.strip()
        if name and name not in variants:
            variants.append(name)

    add(raw)

    match = re.match(r"^[SsRr]\s+(.+)$", raw)
    if match:
        add(match.group(1))

    base_variants = list(variants)
    for name in base_variants:
        m2 = re.match(r"^(.*?)-\d+$", name)
        if m2:
            add(m2.group(1))

    for name in list(variants):
        add(name.upper())

    return variants


@dataclass(frozen=True)
class CanonicalDeviceKey:
    site_id: int
    base_name: str


def _canonical_device_base_name(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    match = re.match(r"^[SsRr]\s+(.+)$", text)
    if match:
        text = match.group(1)
    text = re.sub(r"-\d+$", "", text)
    return text.strip().lower()


def _canonical_device_display_name(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    prefix = ""
    match = re.match(r"^([SsRr])\s+(.+)$", text)
    if match:
        prefix = f"{match.group(1)} "
        text = match.group(2)
    text = re.sub(r"-\d+$", "", text)
    cleaned = text.strip()
    return f"{prefix}{cleaned}".strip()


def _coerce_int_value(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _coerce_position_value(value: Any) -> float | int | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            return int(text) if text.isdigit() else float(text)
        except Exception:
            return None
    return None


def _canonical_device_key_from_payload(
    *,
    site_id: int | None,
    raw_name: str,
) -> CanonicalDeviceKey | None:
    base_name = _canonical_device_base_name(raw_name)
    if site_id is None or not base_name:
        return None
    return CanonicalDeviceKey(site_id=int(site_id), base_name=base_name)


def _device_lookup_params(name: str, site: Optional[str]) -> Dict[str, Any]:
    params: Dict[str, Any] = {"name": name, "limit": 1}
    if site:
        site_value = str(site)
        if site_value.isdigit():
            params["site_id"] = int(site_value)
        else:
            params["site"] = site_value
    return params


async def _find_device_by_name_and_site(name: str, site: Optional[str]) -> Dict[str, Any] | None:
    params = _device_lookup_params(name, site)
    try:
        data = await mcp_call_tool("netbox_get_devices", params)
        lst = (unwrap_result(data) or {}).get("results") or []
    except HTTPException as e:
        try:
            lst = await _nb_list_results("/api/dcim/devices/", params)
        except Exception:
            raise e
    return lst[0] if lst else None


async def _find_existing_device_for_slot(
    *,
    site_id: int | None,
    rack_id: int | None,
    position: float | int | None,
    face: str | None,
) -> Dict[str, Any] | None:
    """
    Query NetBox /dcim/devices/ for the device currently occupying the given
    site/rack/position/face. Returns the first matching device or None.
    """
    params: Dict[str, Any] = {"limit": 1}
    if site_id is not None:
        params["site_id"] = site_id
    if rack_id is not None:
        params["rack_id"] = rack_id
    if position is not None:
        params["position"] = position
    if face:
        params["face"] = face

    results = await _nb_list_results("/api/dcim/devices/", params)
    return results[0] if results else None


def _extract_device_type_id(device: Dict[str, Any]) -> Optional[int]:
    device_type = device.get("device_type")
    if isinstance(device_type, dict):
        return device_type.get("id")
    if isinstance(device_type, int):
        return device_type
    return None


@router.post("/devices/ensure")
async def ensure_device(body: EnsureDeviceBody):
    raw = body.model_dump(exclude_none=True)
    try:
        prepared = await prepare_device(raw)
    except HTTPException as exc:
        detail_text = str(exc.detail)
        logger.warning(
            "Failed to prepare device for ensure",
            extra={"event": "netbox.device.ensure.prepare_failed", "detail": detail_text},
        )
        lowered = detail_text.lower()
        if "role" in lowered:
            raise HTTPException(status_code=422, detail={"detail": "Unable to resolve device role", "error": exc.detail})
        if "device type" in lowered or "device-types" in lowered:
            raise HTTPException(status_code=422, detail={"detail": "Unable to resolve device type", "error": exc.detail})
        raise

    payload = prepared.get("payload") or {}
    site_id = prepared.get("resolved", {}).get("site_id")
    name = payload.get("name")
    if not site_id or not name:
        raise HTTPException(400, "Missing site or device name after preparation")

    canonical_key = _canonical_device_key_from_payload(site_id=site_id, raw_name=str(name))
    if canonical_key and canonical_key in _CANONICAL_DEVICE_CACHE:
        cached_device = _CANONICAL_DEVICE_CACHE[canonical_key]
        logger.info(
            "Reusing canonical device during export",
            extra={
                "event": "netbox.export_canvas.canonical_device_reuse",
                "site_id": canonical_key.site_id,
                "base_name": canonical_key.base_name,
                "device_id": cached_device.get("id"),
                "device_name": cached_device.get("name"),
                "rack_id": payload.get("rack"),
                "position": payload.get("position"),
                "face": payload.get("face"),
            },
        )
        return {"created": False, "device": cached_device}

    for candidate in _device_name_variants(str(name)):
        existing = await _find_device_by_name_and_site(candidate, str(site_id))
        if existing:
            if canonical_key:
                _CANONICAL_DEVICE_CACHE[canonical_key] = existing
            return {"created": False, "device": existing}

    canonical_name = _canonical_device_display_name(str(name))
    if canonical_name:
        payload["name"] = canonical_name
        name = canonical_name

    existing = await _nb_list_results(
        "/api/dcim/devices/", {"site_id": site_id, "name": name, "limit": 1}
    )
    if existing:
        if canonical_key:
            _CANONICAL_DEVICE_CACHE[canonical_key] = existing[0]
        return {"created": False, "device": existing[0]}

    try:
        created = await create_device({"payload": payload})
        if canonical_key:
            _CANONICAL_DEVICE_CACHE[canonical_key] = created
        return {"created": True, "device": created}
    except HTTPException as exc:
        status = getattr(exc, "status_code", None)
        if status == 400:
            detail = _unwrap_netbox_error_detail(getattr(exc, "detail", None))
            if detail and _is_position_occupied_error(detail):
                existing_device = await _find_existing_device_for_slot(
                    site_id=payload.get("site"),
                    rack_id=payload.get("rack"),
                    position=payload.get("position"),
                    face=payload.get("face"),
                )
                if existing_device is not None:
                    requested_type = payload.get("device_type")
                    existing_type = _extract_device_type_id(existing_device)
                    if requested_type is not None and existing_type is not None and requested_type != existing_type:
                        raise
                    logger.info(
                        "Reusing device occupying requested rack position",
                        extra={
                            "event": "netbox.device.position_conflict_reused",
                            "existing_device_id": existing_device.get("id"),
                            "existing_name": existing_device.get("name"),
                            "rack_id": payload.get("rack"),
                            "position": payload.get("position"),
                            "face": payload.get("face"),
                        },
                    )
                    if canonical_key:
                        _CANONICAL_DEVICE_CACHE[canonical_key] = existing_device
                    return {"created": False, "device": existing_device}
        raise


async def _persist_port_refs(device_local_id: Optional[str], refs: List[Tuple[str, str, Optional[int]]]):
    try:
        from .db.engine import get_sessionmaker, is_db_enabled
        from .db.models import Port
    except Exception:
        return

    if not device_local_id or not is_db_enabled() or not refs:
        return

    SessionLocal = get_sessionmaker()
    session = SessionLocal()
    try:
        for name, obj_type, obj_id in refs:
            row = session.query(Port).filter(Port.device_id == device_local_id, Port.name == name).first()
            if not row:
                continue
            row.netbox_object_type = obj_type
            row.netbox_object_id = obj_id
            session.add(row)
        session.commit()
    except Exception as exc:
        session.rollback()
        logger.warning(
            "Failed to persist NetBox port references",
            extra={"event": "netbox.ports.persist_failed", "error": str(exc)},
        )
    finally:
        session.close()


def _normalize_netbox_port_family(value: Any) -> Optional[str]:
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
    if text in ("power", "power_port", "power-port", "powerport"):
        return "power_port"
    return None


def normalize_family(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip().lower()
    if not text:
        return None
    if text == "rear":
        text = "rear_port"
    if text == "front":
        text = "front_port"
    if text in ("interface", "rear_port", "front_port"):
        return text
    return None


def normalize_name(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = " ".join(str(value).strip().split())
    if not text:
        return None
    return text.casefold()


def _normalize_interface_type(explicit: Optional[str], port_family_hint: Optional[str] = None) -> Optional[str]:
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
    name = _pick_first(raw_port, "name", "label")
    name = str(name).strip() if name else ""
    port_type = _pick_first(raw_port, "type", "connector")
    port_type = str(port_type).strip().lower() if port_type else ""
    has_rear_ref = any(
        _pick_first(raw_port, key)
        for key in ("rear_port", "rearPort", "rear_port_name", "rearPortName", "rear_port_id", "rearPortId")
    )
    if INTERFACE_NAME_PATTERN.search(name) or _has_speed_fields(raw_port):
        return "interface"
    if port_type in CONNECTOR_REAR_TOKENS or REAR_NAME_PATTERN.search(name):
        return "front_port" if has_rear_ref else "rear_port"
    return None


async def _sync_device_ports_exact(
    device_id: int,
    plan: DevicePortsPlan,
    *,
    device_name: Optional[str] = None,
    created_port_index: Optional[Dict[Tuple[str, str, str], int]] = None,
):
    existing_ifaces = await _nb_list_results(
        "/api/dcim/interfaces/", {"device_id": device_id, "limit": 2000}
    )
    existing_rears = await _nb_list_results(
        "/api/dcim/rear-ports/", {"device_id": device_id, "limit": 2000}
    )
    existing_fronts = await _nb_list_results(
        "/api/dcim/front-ports/", {"device_id": device_id, "limit": 2000}
    )
    existing_power = await _nb_list_results(
        "/api/dcim/power-ports/", {"device_id": device_id, "limit": 2000}
    )

    iface_by_name = {i.get("name"): i for i in existing_ifaces if i.get("name")}
    rear_by_name = {r.get("name"): r for r in existing_rears if r.get("name")}
    front_by_name = {f.get("name"): f for f in existing_fronts if f.get("name")}
    power_by_name = {p.get("name"): p for p in existing_power if p.get("name")}

    existing_refs: List[Tuple[str, str, Optional[int]]] = []
    for iface in existing_ifaces:
        if iface.get("name") and iface.get("id") is not None:
            existing_refs.append((iface["name"], "interface", iface.get("id")))
    for rp in existing_rears:
        if rp.get("name") and rp.get("id") is not None:
            existing_refs.append((rp["name"], "rear_port", rp.get("id")))
    for fp in existing_fronts:
        if fp.get("name") and fp.get("id") is not None:
            existing_refs.append((fp["name"], "front_port", fp.get("id")))
    for pp in existing_power:
        if pp.get("name") and pp.get("id") is not None:
            existing_refs.append((pp["name"], "power_port", pp.get("id")))

    created_refs: List[Tuple[str, str, Optional[int]]] = []
    created_counts = {"interfaces": 0, "rear_ports": 0, "front_ports": 0, "power_ports": 0}
    deleted_counts = {"interfaces": 0, "rear_ports": 0, "front_ports": 0, "power_ports": 0}

    def _compose_description(raw: Optional[str], direction: Optional[str], *, original: Optional[str], export_name: str) -> str:
        desc = _append_direction(raw, direction)
        if original and original != export_name and original not in desc:
            desc = f"{desc} original={original}".strip()
        return _mark_description(desc)

    # Create missing interfaces
    for iface, export_name, original_name in _disambiguate_ports(plan.interfaces or [], kind="interface"):
        name = export_name.strip()
        if not name or name in iface_by_name:
            continue
        interface_type = _normalize_interface_type(iface.type, None) or "other"
        payload = {
            "device": device_id,
            "name": name,
            "type": interface_type,
            "description": _compose_description(iface.description, iface.direction, original=original_name, export_name=name),
        }
        logger.info(
            "Creating NetBox interface",
            extra={"event": "netbox.port.create", "family": "interface", "endpoint": "/api/dcim/interfaces/"},
        )
        try:
            created = await nb_post("/api/dcim/interfaces/", json=payload)
        except HTTPException as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=f"NetBox /api/dcim/interfaces/ failed for interface port '{name}': {exc.detail}",
            )
        iface_by_name[name] = created
        created_counts["interfaces"] += 1
        created_refs.append((name, "interface", created.get("id")))
        if created_port_index is not None and device_name:
            normalized_name = normalize_name(name)
            if normalized_name and created.get("id") is not None:
                created_port_index[(device_name, "interface", normalized_name)] = created["id"]

    # Create missing rear ports
    for rp, export_name, original_name in _disambiguate_ports(plan.rear_ports or [], kind="rear_port"):
        name = export_name.strip()
        if not name or name in rear_by_name:
            continue
        payload = {
            "device": device_id,
            "name": name,
            "type": str(rp.type or "other").lower(),
            "positions": int(rp.positions or 1),
            "description": _compose_description(rp.description, rp.direction, original=original_name, export_name=name),
        }
        logger.info(
            "Creating NetBox rear port",
            extra={"event": "netbox.port.create", "family": "rear_port", "endpoint": "/api/dcim/rear-ports/"},
        )
        try:
            created = await nb_post("/api/dcim/rear-ports/", json=payload)
        except HTTPException as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=f"NetBox /api/dcim/rear-ports/ failed for rear_port '{name}': {exc.detail}",
            )
        rear_by_name[name] = created
        created_counts["rear_ports"] += 1
        created_refs.append((name, "rear_port", created.get("id")))
        if created_port_index is not None and device_name:
            normalized_name = normalize_name(name)
            if normalized_name and created.get("id") is not None:
                created_port_index[(device_name, "rear_port", normalized_name)] = created["id"]

    # Create missing power ports
    for pp, export_name, original_name in _disambiguate_ports(plan.power_ports or [], kind="power_port"):
        name = export_name.strip()
        if not name or name in power_by_name:
            continue
        payload = {
            "device": device_id,
            "name": name,
            "type": str(pp.type or "other").lower(),
            "description": _compose_description(pp.description, pp.direction, original=original_name, export_name=name),
        }
        created = await nb_post("/api/dcim/power-ports/", json=payload)
        power_by_name[name] = created
        created_counts["power_ports"] += 1
        created_refs.append((name, "power_port", created.get("id")))
        if created_port_index is not None and device_name:
            normalized_name = normalize_name(name)
            if normalized_name and created.get("id") is not None:
                created_port_index[(device_name, "power_port", normalized_name)] = created["id"]

    # Create missing front ports (map by rear name)
    rear_id_by_name = {name: rp.get("id") for name, rp in rear_by_name.items() if rp.get("id") is not None}
    for fp, export_name, original_name in _disambiguate_ports(plan.front_ports or [], kind="front_port"):
        name = export_name.strip()
        rear_name = (getattr(fp, "rear_port", None) or getattr(fp, "rear_port_name", None) or "").strip()
        if not name or name in front_by_name:
            continue
        rear_id = rear_id_by_name.get(rear_name)
        if rear_id is None:
            if rear_name:
                logger.warning(
                    "Rear port for front-port create not found",
                    extra={"event": "netbox.front_port.rear_missing", "rear": rear_name, "device_id": device_id},
                )
            else:
                logger.warning(
                    "Skipping front-port create without rear reference",
                    extra={"event": "netbox.front_port.rear_missing", "device_id": device_id},
                )
            continue
        payload = {
            "device": device_id,
            "name": name,
            "type": str(fp.type or "other").lower(),
            "rear_port": rear_id,
            "rear_port_position": int(fp.rear_port_position or 1),
            "description": _compose_description(fp.description, fp.direction, original=original_name, export_name=name),
        }
        logger.info(
            "Creating NetBox front port",
            extra={"event": "netbox.port.create", "family": "front_port", "endpoint": "/api/dcim/front-ports/"},
        )
        try:
            created = await nb_post("/api/dcim/front-ports/", json=payload)
        except HTTPException as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=f"NetBox /api/dcim/front-ports/ failed for front_port '{name}': {exc.detail}",
            )
        front_by_name[name] = created
        created_counts["front_ports"] += 1
        created_refs.append((name, "front_port", created.get("id")))
        if created_port_index is not None and device_name:
            normalized_name = normalize_name(name)
            if normalized_name and created.get("id") is not None:
                created_port_index[(device_name, "front_port", normalized_name)] = created["id"]

    # Delete extras created by Leonardo
    plan_iface_names = {name for _, name, _ in _disambiguate_ports(plan.interfaces or [], kind="interface") if name}
    plan_rear_names = {name for _, name, _ in _disambiguate_ports(plan.rear_ports or [], kind="rear_port") if name}
    plan_front_names = {name for _, name, _ in _disambiguate_ports(plan.front_ports or [], kind="front_port") if name}
    plan_power_names = {name for _, name, _ in _disambiguate_ports(plan.power_ports or [], kind="power_port") if name}

    for fp in existing_fronts:
        name = fp.get("name")
        if name and name not in plan_front_names and _is_leonardo_managed(fp):
            await nb_delete(f"/api/dcim/front-ports/{fp.get('id')}/")
            deleted_counts["front_ports"] += 1

    for rp in existing_rears:
        name = rp.get("name")
        if name and name not in plan_rear_names and _is_leonardo_managed(rp):
            await nb_delete(f"/api/dcim/rear-ports/{rp.get('id')}/")
            deleted_counts["rear_ports"] += 1

    for pp in existing_power:
        name = pp.get("name")
        if name and name not in plan_power_names and _is_leonardo_managed(pp):
            await nb_delete(f"/api/dcim/power-ports/{pp.get('id')}/")
            deleted_counts["power_ports"] += 1

    for iface in existing_ifaces:
        name = iface.get("name")
        if name and name not in plan_iface_names and _is_leonardo_managed(iface):
            await nb_delete(f"/api/dcim/interfaces/{iface.get('id')}/")
            deleted_counts["interfaces"] += 1

    all_refs_map: Dict[Tuple[str, str], Optional[int]] = {}
    for name, obj_type, obj_id in existing_refs:
        all_refs_map[(name, obj_type)] = obj_id
    for name, obj_type, obj_id in created_refs:
        all_refs_map[(name, obj_type)] = obj_id

    all_refs = [(name, obj_type, obj_id) for (name, obj_type), obj_id in all_refs_map.items()]
    await _persist_port_refs(plan.device_local_id, all_refs)

    return {"created": created_counts, "deleted": deleted_counts}


def _build_ports_plan(device: Dict[str, Any]) -> DevicePortsPlan:
    def _direction_from_port(port: Dict[str, Any]) -> Optional[str]:
        val = port.get("direction") if isinstance(port, dict) else None
        if isinstance(val, str):
            upper = val.strip().upper()
            if upper in ("IN", "OUT"):
                return upper
            if upper in ("INPUT", "OUTPUT"):
                return "OUT" if upper == "OUTPUT" else "IN"
        return _infer_direction(port.get("description") if isinstance(port, dict) else None)

    interfaces: List[SyncRackPort] = []
    rears: List[SyncRackPort] = []
    fronts: List[SyncRackPort] = []
    powers: List[SyncRackPort] = []

    for port in device.get("ports") or []:
        if not isinstance(port, dict):
            continue
        kind_raw = port.get("kind") or port.get("netboxObjectType") or port.get("netbox_object_type")
        explicit_family = _normalize_netbox_port_family(
            port.get("family") or port.get("nb_family") or port.get("nbFamily")
        )
        kind_family = _normalize_netbox_port_family(kind_raw)
        resolved_family = explicit_family or kind_family or _infer_family_fallback(port) or "interface"
        direction = _direction_from_port(port)
        port_family_hint = port.get("family")
        if _normalize_netbox_port_family(port_family_hint):
            port_family_hint = None
        resolved_type = (
            _normalize_interface_type(port.get("type"), port_family_hint)
            if resolved_family == "interface"
            else port.get("type")
        )
        row = SyncRackPort(
            name=port.get("name") or port.get("id") or "",
            type=resolved_type,
            positions=port.get("positions"),
            description=port.get("description"),
            rear_port=port.get("rearPort") or port.get("rear_port"),
            rear_port_name=port.get("rearPortName") or port.get("rear_port_name") or port.get("rear_port"),
            rear_port_position=port.get("rearPortPosition") or port.get("rear_port_position"),
            direction=direction,
            source=port.get("source"),
            netbox_object_type=resolved_family,
            netbox_object_id=port.get("netboxTemplateId") or port.get("netbox_object_id") or port.get("netboxObjectId"),
        )
        if resolved_family == "rear_port":
            rears.append(row)
        elif resolved_family == "front_port":
            fronts.append(row)
        elif resolved_family == "power_port":
            powers.append(row)
        else:
            interfaces.append(row)

    # Back-compat: fall back to legacy __nb_* fields when explicit ports are absent
    if not interfaces:
        for i in device.get("__nb_interfaces") or []:
            interfaces.append(
                SyncRackPort(
                    name=i.get("name"),
                    type=_normalize_interface_type(i.get("type"), i.get("family")),
                    description=i.get("description"),
                    direction=_direction_from_port(i),
                )
            )
    if not rears:
        for r in device.get("__nb_rear_ports") or []:
            rears.append(
                SyncRackPort(
                    name=r.get("name"),
                    type=r.get("type"),
                    positions=r.get("positions"),
                    description=r.get("description"),
                    direction=_direction_from_port(r),
                )
            )
    if not fronts:
        for f in device.get("__nb_front_ports") or []:
            fronts.append(
                SyncRackPort(
                    name=f.get("name"),
                    type=f.get("type"),
                    rear_port=f.get("rear_port_name") or f.get("rear_port"),
                    rear_port_name=f.get("rear_port_name") or f.get("rear_port"),
                    rear_port_position=f.get("rear_port_position"),
                    description=f.get("description"),
                    direction=_direction_from_port(f),
                )
            )

    return DevicePortsPlan(
        device_local_id=str(device.get("id")) if device.get("id") is not None else None,
        interfaces=interfaces,
        rear_ports=rears,
        front_ports=fronts,
        power_ports=powers,
    )


@router.post("/devices/{device_id}/sync-ports")
async def sync_device_ports(device_id: int, body: DevicePortsPlan):
    return await _sync_device_ports_exact(device_id, body)

# ---------------------------
# Create ports & interfaces (export helpers)
# ---------------------------
@router.post("/create-interfaces")
async def create_interfaces(body: Dict[str, Any]):
    """
    Create multiple interfaces for a device.
    Body:
      {
        "device_id": <int>,
        "interfaces": [{"name":"Eth 1","type":"1000base-t","description":"IN/OUT"}, ...]
      }
    """
    device_id = body.get("device_id")
    interfaces = body.get("interfaces") or []
    if not device_id or not isinstance(interfaces, list) or not interfaces:
        raise HTTPException(400, "device_id and interfaces[] are required")

    for it in interfaces:
        it["description"] = _mark_description(it.get("description"))
        it["type"] = _normalize_interface_type(it.get("type"), None) or "other"

    # Try batch via MCP
    try:
        resp = await mcp_call_tool("netbox_create_interfaces", {"device_id": device_id, "interfaces": interfaces})
        return unwrap_result(resp)
    except HTTPException:
        pass

    # Per-item fallback (MCP or REST)
    created, errors = [], []
    for it in interfaces:
        payload = {
            "device": device_id,
            "name": it["name"],
            "type": str(_normalize_interface_type(it.get("type"), None) or "other").lower(),
        }
        if it.get("description"): payload["description"] = it["description"]
        try:
            try:
                one = await mcp_call_tool("netbox_create_interface", {"payload": payload})
                _log_mcp_used("/api/netbox/create-interfaces[POST]", "netbox_create_interface")
                created.append(unwrap_result(one))
            except HTTPException as mcp_err:
                _log_rest_fallback("/api/netbox/create-interfaces[POST]", str(getattr(mcp_err, "detail", mcp_err)))
                created.append(await nb_post("/api/dcim/interfaces/", json=payload))
                
        except Exception as e:
            errors.append({"input": it, "error": getattr(e, "detail", str(e))})

    if errors and not created:
        raise HTTPException(502, {"detail": "All interface creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}

@router.post("/create-rear-ports")
async def create_rear_ports(body: Dict[str, Any]):
    """
    Create multiple rear ports for a device.
    Body:
      {
        "device_id": <int>,
        "rear_ports": [{"name":"RP1","type":"lc","positions":1,"description":"text"}, ...]
      }
    """
    device_id = body.get("device_id")
    rear_ports = body.get("rear_ports") or []
    if not device_id or not isinstance(rear_ports, list) or not rear_ports:
        raise HTTPException(400, "device_id and rear_ports[] are required")

    for rp in rear_ports:
        rp["description"] = _mark_description(rp.get("description"))

    try:
        resp = await mcp_call_tool("netbox_create_rear_ports", {"device_id": device_id, "rear_ports": rear_ports})
        return unwrap_result(resp)
    except HTTPException:
        pass

    created, errors = [], []
    for rp in rear_ports:
        payload = {
            "device": device_id,
            "name": rp["name"],
            "type": str(rp["type"]).lower(),
            "positions": int(rp.get("positions", 1) or 1),
        }
        if rp.get("description"): payload["description"] = rp["description"]
        try:
            try:
                one = await mcp_call_tool("netbox_create_rear_port", {"payload": payload})
                _log_mcp_used("/api/netbox/create-rear-ports[POST]", "netbox_create_rear_port")
                created.append(unwrap_result(one))
            except HTTPException as mcp_err:
                _log_rest_fallback("/api/netbox/create-rear-ports[POST]", str(mcp_err.detail))
                created.append(await nb_post("/api/dcim/rear-ports/", json=payload))
        except Exception as e:
            errors.append({"input": rp, "error": getattr(e, "detail", str(e))})

    if errors and not created:
        raise HTTPException(502, {"detail": "All rear-port creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}

@router.post("/create-front-ports")
async def create_front_ports(body: Dict[str, Any]):
    """
    Create multiple front ports for a device.
    Body:
      {
        "device_id": <int>,  # optional if rear_port_id/position already belongs to device
        "front_ports": [
          {"name":"...", "type":"lc", "rear_port_id": 123, "rear_port_position": 1, "description":"..."},
          ...
        ]
      }
    """
    device_id = body.get("device_id")
    front_ports = body.get("front_ports") or []
    if not isinstance(front_ports, list) or not front_ports:
        raise HTTPException(400, "front_ports[] is required")

    for fp in front_ports:
        fp["description"] = _mark_description(fp.get("description"))

    try:
        resp = await mcp_call_tool("netbox_create_front_ports", {"device_id": device_id, "front_ports": front_ports})
        return unwrap_result(resp)
    except HTTPException:
        pass

    created: List[Any] = []
    errors: List[Any] = []
    for fp in front_ports:
        payload = {
            "name": fp["name"],
            "type": fp["type"],
            "rear_port": fp["rear_port_id"],
            "rear_port_position": int(fp.get("rear_port_position", 1) or 1),
        }
        # Include device only if provided (NetBox can infer device from rear_port)
        if device_id:
            payload["device"] = device_id
        if fp.get("description"):
            payload["description"] = fp["description"]

        try:
            try:
                one = await mcp_call_tool("netbox_create_front_port", {"payload": payload})
                _log_mcp_used("/api/netbox/create-front-ports[POST]", "netbox_create_front_ports")
                created.append(unwrap_result(one))
            except HTTPException as mcp_err:
                _log_rest_fallback("/api/netbox/create-front-ports[POST]", str(mcp_err.detail))
                created.append(await nb_post("/api/dcim/front-ports/", json=payload))
        except Exception as e:
            errors.append({"input": fp, "error": getattr(e, "detail", str(e))})

    if errors and not created:
        raise HTTPException(502, {"detail": "All front-port creates failed", "errors": errors})
    return {"ok": True, "created": created, "errors": errors}


def _clean_str(val: Any) -> Optional[str]:
    if val is None:
        return None
    text = str(val).strip()
    return text or None


async def _ensure_site(name_or_slug: str) -> Dict[str, Any]:
    key = _clean_str(name_or_slug)
    if not key:
        raise HTTPException(400, "site is required")

    rows = await _nb_list_results("/api/dcim/sites/", {"slug": key, "limit": 1})
    if rows:
        return rows[0]
    rows = await _nb_list_results("/api/dcim/sites/", {"name": key, "limit": 1})
    if rows:
        return rows[0]
    created = await create_site({"name": key, "slug": _nb_slugify(key)})
    return created


async def _ensure_location(
    site_id: int, name_or_slug: Optional[str], site_slug: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    key = _clean_str(name_or_slug)
    if not key:
        return None
    rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "slug": key, "limit": 1})
    if rows:
        return rows[0]
    rows = await _nb_list_results("/api/dcim/locations/", {"site_id": site_id, "name": key, "limit": 1})
    if rows:
        return rows[0]
    created = await create_location({"site": site_slug or key, "name": key, "slug": _nb_slugify(key)})
    return created


async def _ensure_device_role(name: Optional[str], color: Optional[str] = None) -> Optional[Dict[str, Any]]:
    role = _clean_str(name)
    if not role:
        return None
    rows = await _nb_list_results("/api/dcim/device-roles/", {"slug": _nb_slugify(role), "limit": 1})
    if rows:
        # If role exists and we have a color, update it if different
        if color and rows[0]:
            existing_color = (rows[0].get("color") or "").strip().lower().lstrip("#")
            new_color = color.strip().lower().lstrip("#")
            if new_color and new_color != existing_color:
                try:
                    # Patch the role with the new color (NetBox expects 6-char hex WITHOUT # prefix)
                    await nb_patch(f"/api/dcim/device-roles/{rows[0]['id']}/", json={"color": new_color})
                    rows[0]["color"] = new_color
                except Exception:
                    pass  # Ignore if patch fails, return existing role
        return rows[0]
    rows = await _nb_list_results("/api/dcim/device-roles/", {"name": role, "limit": 1})
    if rows:
        # If role exists and we have a color, update it if different
        if color and rows[0]:
            existing_color = (rows[0].get("color") or "").strip().lower().lstrip("#")
            new_color = color.strip().lower().lstrip("#")
            if new_color and new_color != existing_color:
                try:
                    # NetBox expects 6-char hex WITHOUT # prefix
                    await nb_patch(f"/api/dcim/device-roles/{rows[0]['id']}/", json={"color": new_color})
                    rows[0]["color"] = new_color
                except Exception:
                    pass
        return rows[0]
    # Create new role with color
    payload = {"name": role, "slug": _nb_slugify(role)}
    if color:
        # Pass color (create_device_role will strip # prefix for NetBox)
        clean_color = color.strip().lstrip("#")
        if clean_color:
            payload["color"] = clean_color
    return await create_device_role(payload)


async def _ensure_manufacturer(name: Optional[str]) -> Optional[Dict[str, Any]]:
    manufacturer = _clean_str(name)
    if not manufacturer:
        return None
    rows = await _nb_list_results("/api/dcim/manufacturers/", {"slug": _nb_slugify(manufacturer), "limit": 1})
    if rows:
        return rows[0]
    rows = await _nb_list_results("/api/dcim/manufacturers/", {"name": manufacturer, "limit": 1})
    if rows:
        return rows[0]
    return await create_manufacturer({"name": manufacturer, "slug": _nb_slugify(manufacturer)})


async def _ensure_device_type(manufacturer_id: Optional[int], manufacturer_name: Optional[str], model: Optional[str]):
    model_name = _clean_str(model)
    if not model_name:
        return None
    params: Dict[str, Any] = {"model": model_name, "limit": 1}
    if manufacturer_id:
        params["manufacturer_id"] = manufacturer_id
    rows = await _nb_list_results("/api/dcim/device-types/", params)
    if rows:
        return rows[0]

    if not manufacturer_name and manufacturer_id is None:
        return None
    payload: Dict[str, Any] = {"model": model_name, "slug": _nb_slugify(model_name)}
    if manufacturer_id:
        payload["manufacturer"] = manufacturer_id
    elif manufacturer_name:
        payload["manufacturer"] = manufacturer_name
    return await create_device_type(payload)


async def ensure_device_type_u_height(device_type_id: Optional[int], desired: Optional[int]) -> None:
    """Ensure the NetBox device type has the expected u_height before placement updates."""

    if device_type_id is None or desired is None:
        return

    try:
        desired_height = int(desired)
    except Exception:
        return

    try:
        current = await nb_get(f"/api/dcim/device-types/{device_type_id}/")
    except Exception:
        return

    current_height = current.get("u_height") or current.get("uHeight")
    try:
        current_height = int(current_height) if current_height is not None else None
    except Exception:
        current_height = None

    if current_height == desired_height:
        return

    payload = {"u_height": desired_height}
    try:
        await _mcp_patch(f"/dcim/device-types/{device_type_id}/", payload)
    except HTTPException:
        await nb_patch(f"/api/dcim/device-types/{device_type_id}/", json=payload)


class RackSyncBody(BaseModel):
    projectId: str
    rackLocalId: str


@router.post("/racks/sync")
async def sync_rack(body: RackSyncBody, _user: User = Depends(get_current_user)):
    project = load_project(body.projectId)
    if not project:
        raise HTTPException(404, "Project not found")

    state = project.get("state") or {}
    rack_layout = state.get("rackLayout") or {}
    racks = rack_layout.get("racks") or []
    rack = next((r for r in racks if str(r.get("id")) == body.rackLocalId), None)
    if not rack:
        raise HTTPException(404, "Rack not found in project")

    master_devices = ((state.get("graphsByCanvas") or {}).get("master") or {}).get("devices") or []
    fallback_devices = state.get("devices") or []

    def _find_device(dev_id: str) -> Optional[Dict[str, Any]]:
        for dev in master_devices:
            if str(dev.get("id")) == dev_id:
                return dev
        for dev in fallback_devices:
            if str(dev.get("id")) == dev_id:
                return dev
        return None

    site_key = _clean_str(
        rack.get("netboxSiteSlug")
        or rack.get("netboxSiteName")
        or rack.get("site")
        or rack.get("siteId")
        or rack.get("site_id")
    )
    site_obj = await _ensure_site(site_key or rack.get("name"))
    site_id = site_obj.get("id")

    location_obj = None
    if rack.get("netboxLocationId"):
        try:
            location_obj = await nb_get(f"/api/dcim/locations/{rack['netboxLocationId']}/")
        except Exception:
            location_obj = None
    if location_obj is None:
        location_obj = await _ensure_location(
            site_id,
            rack.get("location") or rack.get("netboxLocationName"),
            site_obj.get("slug") or site_obj.get("name"),
        )
    location_id = location_obj.get("id") if location_obj else None

    rack_payload = {
        "name": rack.get("name") or "Rack",
        "site": site_id,
        "u_height": rack.get("uHeight") or rack.get("u_height") or 42,
    }
    if location_id:
        rack_payload["location"] = location_id

    nb_rack_id = rack.get("netboxRackId") or rack.get("netbox_rack_id")
    updated_rack: Optional[Dict[str, Any]] = None
    if nb_rack_id:
        updated_rack = await nb_patch(f"/api/dcim/racks/{nb_rack_id}/", json=rack_payload)
    else:
        existing = await _nb_list_results(
            "/api/dcim/racks/",
            {"site_id": site_id, "location_id": location_id, "name": rack_payload["name"], "limit": 1},
        )
        if existing:
            nb_rack_id = existing[0].get("id")
            updated_rack = existing[0]
        else:
            created = await nb_post("/api/dcim/racks/", json=rack_payload)
            nb_rack_id = created.get("id")
            updated_rack = created

    if nb_rack_id:
        rack["netboxRackId"] = nb_rack_id
        rack["netboxRackName"] = updated_rack.get("name") if updated_rack else rack.get("name")
        rack["netboxSiteId"] = site_id
        if location_id:
            rack["netboxLocationId"] = location_id

    devices_created: List[int] = []
    devices_updated: List[int] = []
    placements_updated = 0
    warnings: List[str] = []

    for slot in rack.get("devices") or []:
        device = _find_device(slot.get("deviceId"))
        if not device:
            warnings.append(f"Device not found locally: {slot.get('deviceId')}")
            continue

        name = _clean_str(device.get("customName") or device.get("id")) or f"device-{slot.get('deviceId')}"
        # Get role name and color from device
        role_name = device.get("role") or (device.get("netbox") or {}).get("role", {}).get("name")
        role_color = (
            device.get("roleColor")
            or device.get("role_color")
            or device.get("netboxRoleColor")
            or device.get("color")
            or (device.get("netbox") or {}).get("role", {}).get("color")
        )
        role_obj = await _ensure_device_role(role_name, role_color)
        manufacturer_obj = await _ensure_manufacturer(
            device.get("manufacturer")
            or device.get("customManufacturerName")
            or (device.get("netbox") or {}).get("manufacturer", {}).get("name")
        )
        device_type_obj = await _ensure_device_type(
            manufacturer_obj.get("id") if manufacturer_obj else None,
            manufacturer_obj.get("name") if manufacturer_obj else None,
            device.get("deviceTypeSlug")
            or device.get("customDeviceModel")
            or device.get("model")
            or (device.get("netbox") or {}).get("deviceType", {}).get("model"),
        )

        payload: Dict[str, Any] = {
            "name": name,
            "site": site_id,
            "rack": nb_rack_id,
            "position": slot.get("uStart"),
            "face": slot.get("face") or "front",
            "status": device.get("status") or "active",
        }
        if location_id:
            payload["location"] = location_id
        if role_obj:
            payload["role"] = role_obj.get("id")
        if device_type_obj:
            payload["device_type"] = device_type_obj.get("id")

        nb_device_id = (
            device.get("netboxDeviceId")
            or device.get("netbox_device_id")
            or device.get("__nb_device_id")
            or (device.get("netbox") or {}).get("id")
        )

        if nb_device_id:
            await nb_patch(f"/api/dcim/devices/{nb_device_id}/", json=payload)
            devices_updated.append(nb_device_id)
        else:
            if not payload.get("role") or not payload.get("device_type"):
                warnings.append(f"Skipping create for {name}: missing role or device type")
                continue
            created_device = await nb_post("/api/dcim/devices/", json=payload)
            nb_device_id = created_device.get("id")
            devices_created.append(nb_device_id)

        placements_updated += 1
        device["netboxDeviceId"] = nb_device_id
        device.setdefault("netbox", {})["id"] = nb_device_id
        device.setdefault("netbox", {})["rack"] = {"id": nb_rack_id, "name": rack_payload.get("name")}
        device.setdefault("netbox", {})["position"] = {
            "rackId": nb_rack_id,
            "face": payload["face"],
            "uStart": payload.get("position"),
        }

        try:
            plan = _build_ports_plan(device)
            if nb_device_id and (plan.interfaces or plan.rear_ports or plan.front_ports or plan.power_ports):
                await _sync_device_ports_exact(nb_device_id, plan)
        except Exception as exc:
            logger.warning(
                "Skipping port sync for device",
                extra={"event": "netbox.device.sync_ports_skipped", "device_id": nb_device_id, "error": str(exc)},
            )

    save_project(project)

    return {
        "updatedRack": updated_rack,
        "devicesCreated": devices_created,
        "devicesUpdated": devices_updated,
        "placementsUpdated": placements_updated,
        "warnings": warnings,
    }


@router.post("/sync-rack")
async def sync_rack_payload(body: SyncRackBody):
    site_obj = await _ensure_site(body.site)
    site_id = site_obj.get("id")

    rack_name = (body.rack.name or "Rack").strip()
    rack_payload: Dict[str, Any] = {"name": rack_name, "site": site_id, "u_height": body.rack.u_height or 42}
    if body.location_id is not None:
        rack_payload["location"] = body.location_id

    nb_rack_id = body.rack.id
    rack_obj: Optional[Dict[str, Any]] = None

    if nb_rack_id:
        try:
            rack_obj = await nb_get(f"/api/dcim/racks/{nb_rack_id}/")
        except Exception:
            rack_obj = None

    if rack_obj is None:
        params = {"site_id": site_id, "name": rack_name, "limit": 1}
        if body.location_id is not None:
            params["location_id"] = body.location_id
        existing = await _nb_list_results("/api/dcim/racks/", params)
        if existing:
            rack_obj = existing[0]
            nb_rack_id = rack_obj.get("id")

    if rack_obj is None:
        try:
            created = await mcp_call_tool("netbox_create_rack", {"payload": rack_payload})
            rack_obj = unwrap_result(created)
            nb_rack_id = rack_obj.get("id")
            _log_mcp_used("/api/netbox/sync-rack", "netbox_create_rack")
        except HTTPException:
            rack_obj = await nb_post("/api/dcim/racks/", json=rack_payload)
            nb_rack_id = rack_obj.get("id")

    rack_updated = False
    if nb_rack_id and body.rack.u_height and rack_obj and rack_obj.get("u_height") != body.rack.u_height:
        payload = {"u_height": body.rack.u_height}
        try:
            rack_obj = await _mcp_patch(f"/dcim/racks/{nb_rack_id}/", payload)
        except HTTPException:
            rack_obj = await nb_patch(f"/api/dcim/racks/{nb_rack_id}/", json=payload)
        rack_updated = True

    warnings: List[str] = [
        "Device syncing has moved to dedicated endpoints: /api/netbox/devices/ensure and /api/netbox/devices/{id}/rack",
    ]

    return {
        "rack": {
            "id": nb_rack_id,
            "name": rack_obj.get("name") if rack_obj else rack_name,
            "u_height": rack_payload["u_height"],
            "updated": rack_updated,
        },
        "warnings": warnings,
    }


class RackDeviceAssignment(BaseModel):
    device_id: Optional[int] = Field(default=None, alias="deviceId")
    device_name: Optional[str] = Field(default=None, alias="deviceName")
    position: Optional[int] = None
    face: Optional[str] = None
    u_height: Optional[int] = Field(default=None, alias="uHeight")
    role: Optional[str | int] = None


class DeviceRackUpdate(BaseModel):
    rack_id: int = Field(alias="rackId")
    position: int
    face: Optional[str] = "front"

    class Config:
        allow_population_by_field_name = True

    @root_validator(pre=True)
    def _normalize_rack(cls, values: Dict[str, Any]):
        data = dict(values or {})
        if "rackId" not in data and "rack_id" in data:
            data["rackId"] = data.get("rack_id")
        return data


@router.post("/racks/{rack_id}/sync-devices")
async def sync_rack_devices(
    rack_id: int, assignments: List[RackDeviceAssignment]
) -> Dict[str, Any]:
    rack = await nb_get(f"/api/dcim/racks/{rack_id}/")
    site = rack.get("site") or {}
    site_id = site.get("id")
    rack_height = rack.get("u_height")

    updated: List[Dict[str, Any]] = []
    errors: List[str] = []

    for row in assignments or []:
        dev_obj: Optional[Dict[str, Any]] = None
        if row.device_id:
            try:
                dev_obj = await nb_get(f"/api/dcim/devices/{row.device_id}/")
            except HTTPException:
                errors.append(f"Device not found: {row.device_id}")
                continue
        else:
            name = (row.device_name or "").strip()
            if not name:
                errors.append("Missing device identifier")
                continue
            params = {"site_id": site_id, "name": name, "limit": 1}
            matches = await _nb_list_results("/api/dcim/devices/", params)
            if matches:
                dev_obj = matches[0]
            else:
                errors.append(f"Device not found in site: {name}")
                continue

        if rack_height and row.position and row.position > rack_height:
            errors.append(f"Position {row.position} exceeds rack height {rack_height}")
            continue

        payload: Dict[str, Any] = {
            "rack": rack_id,
            "position": row.position,
            "face": row.face or "front",
        }

        if row.role:
            if isinstance(row.role, int):
                payload["role"] = row.role
            else:
                role_obj = await _ensure_device_role(row.role, row.role_color)
                if role_obj:
                    payload["role"] = role_obj.get("id")

        try:
            updated_dev = await _mcp_patch(f"/dcim/devices/{dev_obj['id']}/", payload)
        except HTTPException:
            updated_dev = await nb_patch(f"/api/dcim/devices/{dev_obj['id']}/", json=payload)

        updated.append(updated_dev)

    return {"rack": rack, "updated": updated, "errors": errors}


def _plan_from_apply_device(device: RackApplyDevice) -> Optional[DevicePortsPlan]:
    if device.interfaces or device.rear_ports or device.front_ports or device.power_ports:
        return DevicePortsPlan(
            device_local_id=device.local_id or device.name,
            interfaces=device.interfaces or [],
            rear_ports=device.rear_ports or [],
            front_ports=device.front_ports or [],
            power_ports=device.power_ports or [],
        )
    if device.ports:
        return _build_ports_plan({"id": device.local_id or device.name, "ports": device.ports})
    return None


async def _resolve_manufacturer_id(value: Optional[str | int]) -> Optional[int]:
    if value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        try:
            return int(value.strip())
        except Exception:
            return None
    obj = await _ensure_manufacturer(value)
    return obj.get("id") if obj else None


def _normalize_face(value: Any) -> str:
    """
    Normalize a NetBox 'face' field into a lowercase string.

    Handles:
    - None                     -> "front" (default)
    - "front" / "rear"         -> lowercased string
    - {"value": "front", ...}  -> value/label/name lowercased
    """
    if value is None:
        return "front"

    if isinstance(value, str):
        return value.lower()

    if isinstance(value, dict):
        for key in ("value", "label", "name"):
            v = value.get(key)
            if isinstance(v, str):
                return v.lower()

    return "front"


@router.post("/racks/{rack_id}/apply")
async def apply_rack_state(rack_id: int, body: RackApplyBody, _user: User = Depends(get_current_user)):
    rack_obj = await nb_get(f"/api/dcim/racks/{rack_id}/")
    current_devices = await _nb_list_results("/api/dcim/devices/", {"rack_id": rack_id, "limit": 2000})
    current_version = _compute_rack_version(rack_obj, current_devices)

    existing_by_id = {d.get("id"): d for d in current_devices if d.get("id")}
    existing_by_name = {d.get("name"): d for d in current_devices if d.get("name")}

    def _find_existing(device: RackApplyDevice) -> Optional[Dict[str, Any]]:
        if device.netbox_device_id and device.netbox_device_id in existing_by_id:
            return existing_by_id[device.netbox_device_id]
        if device.name and device.name in existing_by_name:
            return existing_by_name[device.name]
        return None

    def _matches_current(device: RackApplyDevice, existing: Dict[str, Any]) -> bool:
        desired_face_raw = getattr(device, "face", None)
        desired_face = _normalize_face(desired_face_raw)
        current_face = _normalize_face(existing.get("face"))
        desired_pos = device.position
        current_pos = existing.get("position")
        current_rack = (existing.get("rack") or {}).get("id") or existing.get("rack")
        return current_rack == rack_id and desired_face == current_face and desired_pos == current_pos

    if body.last_seen_version and not body.force and body.last_seen_version != current_version:
        if body.devices and all((existing := _find_existing(dev)) and _matches_current(dev, existing) for dev in body.devices):
            resolved_devices = [
                {
                    "localId": dev.local_id,
                    "name": dev.name,
                    "netboxId": (_find_existing(dev) or {}).get("id"),
                    "created": False,
                    "device": _find_existing(dev),
                }
                for dev in body.devices
                if _find_existing(dev)
            ]
            return {
                "rack": rack_obj,
                "rackVersion": current_version,
                "created": [],
                "updated": [],
                "resolvedDevices": resolved_devices,
                "warnings": [],
            }

        raise HTTPException(
            status_code=409,
            detail={
                "detail": "Rack changed in NetBox",
                "currentVersion": current_version,
                "lastSeenVersion": body.last_seen_version,
            },
        )

    site_obj = rack_obj.get("site") or {}
    site_id = site_obj.get("id")
    if not site_id:
        raise HTTPException(400, "Rack is missing site in NetBox")
    location_id = (rack_obj.get("location") or {}).get("id")

    created_ids: List[int] = []
    updated_ids: List[int] = []
    resolved_devices: List[Dict[str, Any]] = []
    warnings: List[str] = []

    def _face_score(value: Optional[str]) -> int:
        return 1 if (value or "front").lower() == "front" else 0

    # Deduplicate any duplicate placements (e.g., copy-to-rear artifacts) in a deterministic way.
    dedup_map: Dict[str, RackApplyDevice] = {}
    dedup_order: List[str] = []
    for device in body.devices or []:
        key = str(device.netbox_device_id or device.local_id or device.name or len(dedup_order))
        existing = dedup_map.get(key)
        if existing is None:
            dedup_map[key] = device
            dedup_order.append(key)
            continue

        replace = False
        if existing.position is None and device.position is not None:
            replace = True
        elif existing.face is None and device.face is not None:
            replace = True
        elif _face_score(existing.face) < _face_score(device.face):
            replace = True

        if replace:
            dedup_map[key] = device

    devices_to_apply = [dedup_map[k] for k in dedup_order]

    for device in devices_to_apply:
        nb_device_id = device.netbox_device_id
        face_value = str(device.face).lower() if device.face else "front"
        face_normalized = "rear" if face_value == "rear" else "front"
        payload: Dict[str, Any] = {
            "name": device.name,
            "site": site_id,
            "rack": rack_id,
            "position": device.position,
            "face": face_normalized,
            "status": device.status or "active",
        }

        desired_u_height: Optional[int] = None
        if device.u_height is not None:
            try:
                desired_u_height = int(device.u_height)
            except Exception:
                desired_u_height = None

        if location_id:
            payload["location"] = location_id
        if device.tags is not None:
            payload["tags"] = device.tags
        if device.custom_fields is not None:
            payload["custom_fields"] = device.custom_fields
        if device.tenant is not None:
            payload["tenant"] = device.tenant

        # Resolve role
        if device.role is not None:
            if isinstance(device.role, int):
                payload["role"] = device.role
            else:
                try:
                    payload["role"] = (await _ensure_device_role(str(device.role), device.role_color)).get("id")
                except Exception:
                    warnings.append(f"Unable to resolve role for {device.name}")

        # Resolve manufacturer + device type
        manufacturer_name = str(device.manufacturer) if isinstance(device.manufacturer, str) else None
        manufacturer_id = await _resolve_manufacturer_id(device.manufacturer)
        device_type_id: Optional[int] = None
        if device.device_type is not None:
            if isinstance(device.device_type, int):
                device_type_id = device.device_type
            elif isinstance(device.device_type, str) and device.device_type.strip().isdigit():
                device_type_id = int(device.device_type.strip())
            else:
                try:
                    ensured_dt = await _ensure_device_type(manufacturer_id, manufacturer_name, device.device_type)
                    if ensured_dt:
                        device_type_id = ensured_dt.get("id")
                except Exception as exc:
                    warnings.append(f"Unable to resolve device type for {device.name}: {exc}")
        if device_type_id:
            payload["device_type"] = device_type_id

        if device_type_id and desired_u_height:
            try:
                await ensure_device_type_u_height(device_type_id, desired_u_height)
            except Exception as exc:
                warnings.append(f"Unable to sync unit height for {device.name}: {exc}")

        # Resolve existing device by name (site scoped) if id not provided
        if nb_device_id is None:
            matches = await _nb_list_results(
                "/api/dcim/devices/", {"site_id": site_id, "name": device.name, "limit": 1}
            )
            if matches:
                nb_device_id = matches[0].get("id")

        updated_obj: Optional[Dict[str, Any]] = None
        if nb_device_id:
            try:
                updated_obj = await _mcp_patch(f"/dcim/devices/{nb_device_id}/", payload)
            except HTTPException:
                try:
                    updated_obj = await nb_patch(f"/api/dcim/devices/{nb_device_id}/", json=payload)
                except HTTPException as rest_exc:
                    detail = getattr(rest_exc, "detail", rest_exc)
                    detail_text = ""
                    if isinstance(detail, dict):
                        detail_text = detail.get("error") or detail.get("detail") or str(detail)
                    else:
                        detail_text = str(detail)
                    raise HTTPException(
                        status_code=getattr(rest_exc, "status_code", 400),
                        detail=(
                            f"NetBox rejected placement for {device.name} in rack {rack_obj.get('name')}: "
                            f"{detail_text} (requested {device.position or '?'} with height {desired_u_height or 'unknown'}U)"
                        ),
                    )
            updated_ids.append(nb_device_id)
        else:
            if "device_type" not in payload or "role" not in payload:
                warnings.append(f"Skipping create for {device.name}: missing role or device type")
                resolved_devices.append(
                    {
                        "localId": device.local_id,
                        "name": device.name,
                        "netboxId": None,
                        "created": False,
                    }
                )
                continue
            created = await nb_post("/api/dcim/devices/", json=payload)
            nb_device_id = created.get("id")
            updated_obj = created
            if nb_device_id:
                created_ids.append(nb_device_id)

        # Ports (best effort)
        try:
            plan = _plan_from_apply_device(device)
            if plan and nb_device_id:
                await _sync_device_ports_exact(nb_device_id, plan)
        except Exception as exc:
            warnings.append(f"Port sync failed for {device.name}: {exc}")

        resolved_devices.append(
            {
                "localId": device.local_id,
                "name": device.name,
                "netboxId": nb_device_id,
                "created": nb_device_id in created_ids,
                "device": updated_obj,
            }
        )

    refreshed_rack = await nb_get(f"/api/dcim/racks/{rack_id}/")
    refreshed_devices = await _nb_list_results("/api/dcim/devices/", {"rack_id": rack_id, "limit": 2000})
    new_version = _compute_rack_version(refreshed_rack, refreshed_devices)

    return {
        "rack": refreshed_rack,
        "rackVersion": new_version,
        "created": created_ids,
        "updated": updated_ids,
        "resolvedDevices": resolved_devices,
        "warnings": warnings,
    }


@router.patch("/devices/{device_id}/rack")
async def update_device_rack(device_id: int, body: DeviceRackUpdate):
    payload = {
        "rack": body.rack_id,
        "position": body.position,
        "face": body.face or "front",
    }

    try:
        updated = await _mcp_patch(f"/dcim/devices/{device_id}/", payload)
    except HTTPException as exc:
        _log_rest_fallback("/api/netbox/devices/{device_id}/rack[PATCH]", str(getattr(exc, "detail", exc)))
        try:
            updated = await nb_patch(f"/api/dcim/devices/{device_id}/", json=payload)
        except HTTPException as rest_exc:
            raise HTTPException(status_code=rest_exc.status_code, detail=rest_exc.detail)

    return {"device": updated}


@router.patch("/devices/{device_id}/unrack")
async def unrack_device(device_id: int):
    payload = {"rack": None, "position": None, "face": None}

    try:
        updated = await _mcp_patch(f"/dcim/devices/{device_id}/", payload)
    except HTTPException as exc:
        _log_rest_fallback("/api/netbox/devices/{device_id}/unrack[PATCH]", str(getattr(exc, "detail", exc)))
        try:
            updated = await nb_patch(f"/api/dcim/devices/{device_id}/", json=payload)
        except HTTPException as rest_exc:
            raise HTTPException(status_code=rest_exc.status_code, detail=rest_exc.detail)

    return {"device": updated}


@router.post("/devices/{device_id}/unrack")
async def unrack_device_post(device_id: int):
    """POST alias for unracking a device (clears rack/position/face)."""
    return await unrack_device(device_id)


@router.patch("/devices/{device_id}")
async def patch_device(device_id: int, body: Dict[str, Any]):
    payload: Dict[str, Any] = {}
    for key in ("rack", "position", "face"):
        if key in body:
            payload[key] = body.get(key)

    if not payload:
        raise HTTPException(400, "No fields to update")

    try:
        return await _mcp_patch(f"/dcim/devices/{device_id}/", payload)
    except HTTPException:
        return await nb_patch(f"/api/dcim/devices/{device_id}/", json=payload)


# =============================================================================
# IPAM EXPORTS (VLANs, IP Addresses, Prefixes)
# =============================================================================


class ExportVLANsRequest(BaseModel):
    vlans: List[Dict[str, Any]]


class ExportIPAddressesRequest(BaseModel):
    ip_addresses: List[Dict[str, Any]]


class ExportPrefixesRequest(BaseModel):
    prefixes: List[Dict[str, Any]]


class ExportNetworkConfigRequest(BaseModel):
    vlans: List[Dict[str, Any]] = []
    ip_addresses: List[Dict[str, Any]] = []
    prefixes: List[Dict[str, Any]] = []
    aggregates: List[Dict[str, Any]] = []
    asns: List[Dict[str, Any]] = []
    vrfs: List[Dict[str, Any]] = []
    site_id: Optional[int] = None


@router.post("/export-vlans")
async def export_vlans_to_netbox(request: ExportVLANsRequest, user: User = Depends(get_current_user)):
    """
    Export VLANs from Leonardo to NetBox.

    Payload:
    {
      "vlans": [
        {"id": 10, "name": "Management", "description": "...", "site_id": 1},
        ...
      ]
    }
    """
    vlans = request.vlans or []
    results = {"created": [], "failed": [], "skipped": []}

    for vlan_data in vlans:
        try:
            # NetBox VLAN payload
            payload = {
                "vid": vlan_data.get("id"),
                "name": vlan_data.get("name", f"VLAN {vlan_data.get('id')}"),
                "description": vlan_data.get("description"),
                "status": "active",
            }

            # Add site if provided
            if vlan_data.get("site_id"):
                payload["site"] = vlan_data.get("site_id")

            # Remove None values
            payload = {k: v for k, v in payload.items() if v is not None}

            # Try to create VLAN via REST API
            try:
                result = await nb_post("/api/ipam/vlans/", payload)
                results["created"].append({"vlan_id": vlan_data.get("id"), "netbox_id": result.get("id")})
            except HTTPException as exc:
                # Check if it's a duplicate (already exists)
                if "already exists" in str(exc.detail).lower() or exc.status_code == 400:
                    results["skipped"].append({
                        "vlan_id": vlan_data.get("id"),
                        "reason": "Already exists in NetBox",
                    })
                else:
                    raise

        except Exception as exc:
            logger.error(f"Failed to export VLAN {vlan_data.get('id')}", exc_info=exc)
            results["failed"].append({
                "vlan_id": vlan_data.get("id"),
                "error": str(exc),
            })

    return results


@router.post("/export-ip-addresses")
async def export_ip_addresses_to_netbox(request: ExportIPAddressesRequest, user: User = Depends(get_current_user)):
    """
    Export IP addresses from Leonardo to NetBox.

    Payload:
    {
      "ip_addresses": [
        {
          "address": "10.1.1.10/24",
          "device_id": 123,
          "interface_id": 456,
          "vlan_id": 10,
          "dns_name": "device-01.local",
          "description": "Management IP"
        },
        ...
      ]
    }
    """
    ip_addresses = request.ip_addresses or []
    results = {"created": [], "failed": [], "skipped": []}

    for ip_data in ip_addresses:
        try:
            # Ensure address has CIDR notation
            address = ip_data.get("address", "")
            if "/" not in address:
                address = f"{address}/32"

            # NetBox IP Address payload
            payload = {
                "address": address,
                "dns_name": ip_data.get("dns_name"),
                "description": ip_data.get("description"),
                "status": "active",
            }

            # Add VRF if provided
            if ip_data.get("vrf_id"):
                payload["vrf"] = ip_data.get("vrf_id")

            # Add interface assignment if provided
            interface_id = ip_data.get("interface_id")
            if interface_id:
                payload["assigned_object_type"] = "dcim.interface"
                # Ensure interface_id is an integer (frontend may send as string)
                payload["assigned_object_id"] = int(interface_id) if isinstance(interface_id, str) else interface_id

            # Remove None values
            payload = {k: v for k, v in payload.items() if v is not None}

            # Try to create IP address via REST API
            try:
                result = await nb_post("/api/ipam/ip-addresses/", payload)
                results["created"].append({
                    "address": ip_data.get("address"),
                    "netbox_id": result.get("id"),
                })
            except HTTPException as exc:
                # Check if it's a duplicate
                if "already exists" in str(exc.detail).lower() or exc.status_code == 400:
                    results["skipped"].append({
                        "address": ip_data.get("address"),
                        "reason": "Already exists in NetBox",
                    })
                else:
                    raise

        except Exception as exc:
            logger.error(f"Failed to export IP {ip_data.get('address')}", exc_info=exc)
            results["failed"].append({
                "address": ip_data.get("address"),
                "error": str(exc),
            })

    return results


@router.post("/export-prefixes")
async def export_prefixes_to_netbox(request: ExportPrefixesRequest, user: User = Depends(get_current_user)):
    """
    Export IP prefixes (subnets) from Leonardo to NetBox.

    Payload:
    {
      "prefixes": [
        {
          "prefix": "10.1.1.0/24",
          "vlan_id": 10,
          "site_id": 1,
          "description": "Management subnet",
          "is_pool": false
        },
        ...
      ]
    }
    """
    prefixes = request.prefixes or []
    results = {"created": [], "failed": [], "skipped": []}

    for prefix_data in prefixes:
        try:
            payload = {
                "prefix": prefix_data.get("prefix"),
                "description": prefix_data.get("description"),
                "is_pool": prefix_data.get("is_pool", False),
                "status": "active",
            }

            # Add VLAN if provided
            if prefix_data.get("vlan_id"):
                payload["vlan"] = prefix_data.get("vlan_id")

            # Add site if provided
            if prefix_data.get("site_id"):
                payload["site"] = prefix_data.get("site_id")

            # Remove None values
            payload = {k: v for k, v in payload.items() if v is not None}

            # Try to create prefix via REST API
            try:
                result = await nb_post("/api/ipam/prefixes/", payload)
                results["created"].append({
                    "prefix": prefix_data.get("prefix"),
                    "netbox_id": result.get("id"),
                })
            except HTTPException as exc:
                # Check if it's a duplicate
                if "already exists" in str(exc.detail).lower() or exc.status_code == 400:
                    results["skipped"].append({
                        "prefix": prefix_data.get("prefix"),
                        "reason": "Already exists in NetBox",
                    })
                else:
                    raise

        except Exception as exc:
            logger.error(f"Failed to export prefix {prefix_data.get('prefix')}", exc_info=exc)
            results["failed"].append({
                "prefix": prefix_data.get("prefix"),
                "error": str(exc),
            })

    return results


@router.post("/export-network-config")
async def export_network_config_to_netbox(request: ExportNetworkConfigRequest, user: User = Depends(get_current_user)):
    """
    Unified export: VLANs + IP Addresses + Prefixes to NetBox.
    This is the main export endpoint called by "Export to NetBox" button.

    Payload:
    {
      "vlans": [...],
      "ip_addresses": [...],
      "prefixes": [...],
      "aggregates": [...],
      "asns": [...],
      "vrfs": [...],
      "site_id": 1
    }
    """
    results = {
        "vlans": {"created": 0, "failed": 0, "skipped": 0},
        "ip_addresses": {"created": 0, "failed": 0, "skipped": 0},
        "prefixes": {"created": 0, "failed": 0, "skipped": 0},
        "errors": [],
    }

    # Export VLANs first
    if request.vlans:
        try:
            vlan_result = await export_vlans_to_netbox(
                ExportVLANsRequest(vlans=request.vlans),
                user=user,
            )
            results["vlans"]["created"] = len(vlan_result.get("created", []))
            results["vlans"]["failed"] = len(vlan_result.get("failed", []))
            results["vlans"]["skipped"] = len(vlan_result.get("skipped", []))
            for err in vlan_result.get("failed", []):
                results["errors"].append(f"VLAN {err.get('vlan_id')}: {err.get('error')}")
        except Exception as exc:
            logger.error("Failed to export VLANs", exc_info=exc)
            results["errors"].append(f"VLANs: {str(exc)}")

    # Export Prefixes second
    if request.prefixes:
        try:
            prefix_result = await export_prefixes_to_netbox(
                ExportPrefixesRequest(prefixes=request.prefixes),
                user=user,
            )
            results["prefixes"]["created"] = len(prefix_result.get("created", []))
            results["prefixes"]["failed"] = len(prefix_result.get("failed", []))
            results["prefixes"]["skipped"] = len(prefix_result.get("skipped", []))
            for err in prefix_result.get("failed", []):
                results["errors"].append(f"Prefix {err.get('prefix')}: {err.get('error')}")
        except Exception as exc:
            logger.error("Failed to export prefixes", exc_info=exc)
            results["errors"].append(f"Prefixes: {str(exc)}")

    # Export IP Addresses last (requires VLANs to exist)
    if request.ip_addresses:
        try:
            ip_result = await export_ip_addresses_to_netbox(
                ExportIPAddressesRequest(ip_addresses=request.ip_addresses),
                user=user,
            )
            results["ip_addresses"]["created"] = len(ip_result.get("created", []))
            results["ip_addresses"]["failed"] = len(ip_result.get("failed", []))
            results["ip_addresses"]["skipped"] = len(ip_result.get("skipped", []))
            for err in ip_result.get("failed", []):
                results["errors"].append(f"IP {err.get('address')}: {err.get('error')}")
        except Exception as exc:
            logger.error("Failed to export IP addresses", exc_info=exc)
            results["errors"].append(f"IP Addresses: {str(exc)}")

    return results


@router.get("/device-interfaces/{device_id}")
async def get_device_interfaces(device_id: int, user: User = Depends(get_current_user)):
    """
    Fetch interfaces for a device by NetBox device ID.
    Used by the IP address assignment form to select an interface.

    Returns:
    {
      "interfaces": [
        {"id": 123, "name": "eth0", "type": "1000base-t", "enabled": true},
        ...
      ]
    }
    """
    try:
        # Use MCP tool if available, otherwise fall back to REST
        try:
            result = await mcp_call_tool("netbox_get_interfaces", {"device_id": device_id, "limit": 1000})
            interfaces = unwrap_result(result)
            # MCP returns {"results": [...]} - extract the list
            if isinstance(interfaces, dict):
                interfaces = interfaces.get("results", [])
            elif not isinstance(interfaces, list):
                interfaces = [interfaces] if interfaces else []
        except HTTPException:
            # REST fallback
            interfaces = await nb_get(f"/api/dcim/interfaces/?device_id={device_id}&limit=1000")
            if isinstance(interfaces, dict):
                interfaces = interfaces.get("results", [])

        # Simplify response to just the fields needed for IP assignment
        simplified = []
        for iface in interfaces:
            simplified.append({
                "id": iface.get("id"),
                "name": iface.get("name"),
                "type": iface.get("type", {}).get("value") if isinstance(iface.get("type"), dict) else iface.get("type"),
                "type_label": iface.get("type", {}).get("label") if isinstance(iface.get("type"), dict) else None,
                "enabled": iface.get("enabled", True),
                "description": iface.get("description"),
                "mac_address": iface.get("mac_address"),
            })

        return {"interfaces": simplified}

    except Exception as exc:
        logger.error(f"Failed to fetch interfaces for device {device_id}", exc_info=exc)
        raise HTTPException(500, f"Failed to fetch interfaces: {str(exc)}")
