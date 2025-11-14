"""Device registry consolidating static catalog, NetBox device types, and overrides."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Literal, Optional

from pydantic import BaseModel, Field

try:  # Optional dependency during tests where NetBox is not configured
    from . import netbox
except Exception:  # pragma: no cover - defensive, registry works without NetBox
    netbox = None  # type: ignore

logger = logging.getLogger("leonardo.device_registry")

RegistrySource = Literal["catalog", "netbox", "override"]
CATALOG_PATH = Path(__file__).with_name("device_catalog.json")
DEFAULT_NETBOX_TTL = 60.0


class RegistryPort(BaseModel):
    """Port definition stored in the device registry."""

    id: str = Field(..., min_length=1)
    family: str = Field(..., min_length=1)
    direction: str = Field(..., min_length=1)
    index: Optional[int] = None


class RegistryDeviceType(BaseModel):
    """Simplified device type entry available from the registry."""

    code: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    role: Optional[str] = None
    ports: List[RegistryPort] = Field(default_factory=list)
    source: RegistrySource


@dataclass
class _SourceRecord:
    devices: Dict[str, RegistryDeviceType]


class DeviceRegistry:
    """Central registry resolving device types from multiple sources."""

    def __init__(
        self,
        *,
        catalog_path: Path = CATALOG_PATH,
        overrides: Optional[Dict[str, dict]] = None,
        netbox_ttl: float = DEFAULT_NETBOX_TTL,
    ) -> None:
        self._catalog_path = catalog_path
        self._sources: Dict[RegistrySource, _SourceRecord] = {
            "catalog": _SourceRecord(devices={}),
            "netbox": _SourceRecord(devices={}),
            "override": _SourceRecord(devices={}),
        }
        self._combined: Dict[str, RegistryDeviceType] = {}
        self._role_index: Dict[str, List[RegistryDeviceType]] = {}
        self._netbox_ttl = netbox_ttl
        self._netbox_last_refresh: float = 0.0
        self._netbox_lock = asyncio.Lock()
        self._overrides_store: Dict[str, dict] = overrides or {}
        self._netbox_device_type_cache: tuple[float, List[RegistryDeviceType]] | None = None

        self._load_catalog()
        self._apply_overrides()
        self._rebuild_index()

    # ------------------------------------------------------------------
    # Loading helpers
    # ------------------------------------------------------------------
    def _load_catalog(self) -> None:
        """Load the static catalog bundled with the application."""

        if not self._catalog_path.exists():
            logger.warning("Device catalog missing at %s", self._catalog_path)
            return

        try:
            with self._catalog_path.open("r", encoding="utf-8") as fp:
                data = json.load(fp)
        except Exception as exc:  # pragma: no cover - defensive
            logger.error("Failed to load catalog: %s", exc)
            return

        catalog_devices: Dict[str, RegistryDeviceType] = {}
        for item in data or []:
            try:
                device = RegistryDeviceType(
                    code=str(item.get("code") or "").strip(),
                    name=str(item.get("name") or item.get("code") or "Unknown"),
                    role=(item.get("role") or None),
                    ports=[RegistryPort(**port) for port in item.get("ports", [])],
                    source="catalog",
                )
            except Exception as exc:  # pragma: no cover - defensive
                logger.warning("Skipping invalid catalog entry %s: %s", item, exc)
                continue

            if not device.code:
                logger.warning("Catalog entry missing code: %s", item)
                continue
            catalog_devices[device.code] = device

        self._sources["catalog"].devices = catalog_devices

    def _apply_overrides(self) -> None:
        """Apply local overrides on top of other sources."""

        overrides: Dict[str, RegistryDeviceType] = {}
        for code, payload in (self._overrides_store or {}).items():
            try:
                merged = {"code": code, "source": "override", **payload}
                overrides[code] = RegistryDeviceType(**merged)
            except Exception as exc:  # pragma: no cover - defensive
                logger.warning("Invalid override for %s: %s", code, exc)
        self._sources["override"].devices = overrides

    def _rebuild_index(self) -> None:
        """Recompute merged view and role index after source updates."""

        combined: Dict[str, RegistryDeviceType] = {}
        for source_name in ("catalog", "netbox", "override"):
            combined.update(self._sources[source_name].devices)
        self._combined = combined

        role_index: Dict[str, List[RegistryDeviceType]] = {}
        for device in combined.values():
            if device.role:
                role_index.setdefault(device.role, []).append(device)
        self._role_index = role_index

    # ------------------------------------------------------------------
    # NetBox integration
    # ------------------------------------------------------------------
    async def _refresh_netbox(self) -> None:
        if netbox is None:
            return
        now = time.time()
        if self._netbox_last_refresh and now - self._netbox_last_refresh < self._netbox_ttl:
            return

        async with self._netbox_lock:
            now = time.time()
            if self._netbox_last_refresh and now - self._netbox_last_refresh < self._netbox_ttl:
                return

            try:
                netbox_devices = await self._load_netbox_device_types()
            except Exception as exc:
                logger.debug("NetBox device types unavailable: %s", exc)
                self._netbox_last_refresh = now
                return

            nb_map = {device.code: device for device in netbox_devices}
            self._sources["netbox"].devices = nb_map
            self._netbox_last_refresh = now
            self._rebuild_index()

    async def ensure_fresh(self) -> None:
        """Ensure NetBox data has been fetched recently."""

        try:
            await self._refresh_netbox()
        except Exception as exc:  # pragma: no cover - defensive
            logger.debug("Skipping NetBox refresh after error: %s", exc)

    async def _load_netbox_device_types(self) -> List[RegistryDeviceType]:
        if netbox is None:
            return []

        now = time.time()
        cache = self._netbox_device_type_cache
        if cache and now - cache[0] < self._netbox_ttl:
            return cache[1]

        if hasattr(netbox, "fetch_device_types"):
            rows = await netbox.fetch_device_types(limit=1000)
        elif hasattr(netbox, "list_device_types"):
            rows = await netbox.list_device_types(limit=1000)  # type: ignore[func-returns-value]
        else:  # pragma: no cover - fallback
            rows = []

        if isinstance(rows, dict):
            # REST responses include metadata
            results = rows.get("results") or []
        else:
            results = rows

        devices: List[RegistryDeviceType] = []
        for row in results or []:
            if not isinstance(row, dict):
                continue
            slug = str(row.get("slug") or row.get("model") or "").strip()
            if not slug:
                continue
            name = str(row.get("model") or row.get("display") or slug)
            role = None
            role_data = row.get("device_role") if isinstance(row.get("device_role"), dict) else None
            if role_data:
                role = role_data.get("slug") or role_data.get("name")
            devices.append(
                RegistryDeviceType(
                    code=slug,
                    name=name,
                    role=role,
                    ports=[],  # Port templates require additional calls; omit for now.
                    source="netbox",
                )
            )
        self._netbox_device_type_cache = (time.time(), devices)
        return devices

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------
    def get_device_type(self, code: str) -> Optional[RegistryDeviceType]:
        if not code:
            return None
        direct = self._combined.get(code)
        if direct:
            return direct
        lowered = code.lower()
        for key, device in self._combined.items():
            if key.lower() == lowered:
                return device
        return None

    def list_device_types(self, role: Optional[str] = None) -> List[RegistryDeviceType]:
        if role is None:
            return sorted(self._combined.values(), key=lambda item: item.code)
        if role in self._role_index:
            return sorted(self._role_index[role], key=lambda item: item.code)
        role_lower = role.lower()
        matches: List[RegistryDeviceType] = []
        for key, devices in self._role_index.items():
            if key.lower() == role_lower:
                matches.extend(devices)
        return sorted(matches, key=lambda item: item.code)

    def validate_ports(self, device: RegistryDeviceType, ports: Iterable[dict]) -> List[dict]:
        """Validate that ports exist on the device and match families/directions."""

        errors: List[dict] = []
        device_ports = {port.id: port for port in device.ports}

        for idx, payload in enumerate(ports or []):
            port_id = str(payload.get("id") or payload.get("port") or "").strip()
            if not port_id or port_id not in device_ports:
                errors.append(
                    {
                        "code": "UNKNOWN_PORT",
                        "message": f"Port '{port_id or '?'}' not defined for device type '{device.code}'",
                        "index": idx,
                    }
                )
                continue

            registry_port = device_ports[port_id]
            family = payload.get("family")
            if family and family != registry_port.family:
                errors.append(
                    {
                        "code": "FAMILY_MISMATCH",
                        "message": f"Port '{port_id}' expects family '{registry_port.family}'",
                        "index": idx,
                    }
                )

            direction = payload.get("direction")
            if direction and direction != registry_port.direction:
                errors.append(
                    {
                        "code": "DIRECTION_MISMATCH",
                        "message": f"Port '{port_id}' expects direction '{registry_port.direction}'",
                        "index": idx,
                    }
                )

        return errors

    def set_override(self, code: str, payload: dict) -> None:
        self._overrides_store[code] = payload
        self._apply_overrides()
        self._rebuild_index()


_registry_singleton: Optional[DeviceRegistry] = None
_registry_lock = threading.Lock()


def get_registry() -> DeviceRegistry:
    """Return a singleton registry instance for application use."""

    global _registry_singleton
    if _registry_singleton is None:
        with _registry_lock:
            if _registry_singleton is None:
                _registry_singleton = DeviceRegistry()
    return _registry_singleton
