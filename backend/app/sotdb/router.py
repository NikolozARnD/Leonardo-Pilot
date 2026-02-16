# backend/app/sotdb/router.py
"""
FastAPI router for SoT-DB (Source of Truth Database) API endpoints.

Provides REST API endpoints that mirror NetBox functionality:
- Sites, Locations, Racks
- Manufacturers, Device Roles, Device Types
- Devices with interfaces and ports
"""

from __future__ import annotations

import logging
import mimetypes
import os
from typing import List, Optional

from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config.config_store import CONFIG_DIR

from ..auth import get_current_user
from ..users import User

logger = logging.getLogger("leonardo.sotdb.router")

router = APIRouter(prefix="/api/sotdb", tags=["sotdb"])

# ---------------------------------------------------------------------------
# Default roles for Leonardo broadcast infrastructure
# ---------------------------------------------------------------------------
# Each entry: (name, slug, color_hex)
# Colors follow NetBox-style role color coding, tuned for broadcast schematics.
DEFAULT_ROLES: list[tuple[str, str, str]] = [
    ("Camera Control Unit", "camera-control-unit", "1565c0"),
    ("Patch Panel",         "patch-panel",         "78909c"),
    ("Router",              "router",              "9c27b0"),
    ("Network Switch",      "network-switch",      "607d8b"),
    ("Core Switch",         "core-switch",         "455a64"),
    ("Control Switch",      "control-switch",      "546e7a"),
    ("Vision Mixer",        "vision-mixer",        "e91e63"),
    ("Embedder",            "embedder",            "009688"),
    ("De-embedder",         "de-embedder",         "00796b"),
    ("Converter",           "converter",           "00bcd4"),
    ("Camera",              "camera",              "2196f3"),
    ("Decoder",             "decoder",             "f57c00"),
    ("Fan",                 "fan",                 "90a4ae"),
    ("Distribution Amplifier", "distribution-amplifier", "26a69a"),
    ("Frame",               "frame",               "546e7a"),
    ("Panel",               "panel",               "78909c"),
    ("Stage-box",           "stage-box",           "8d6e63"),
    ("Monitor",             "monitor",             "ffc107"),
    ("Power Supply",        "power-supply",        "455a64"),
    ("Server",              "server",              "2e7d32"),
    ("Video Server",        "video-server",        "43a047"),
    ("Receiver",            "receiver",            "e65100"),
    ("KVM",                 "kvm",                 "3f51b5"),
    ("Transmitter",         "transmitter",         "ef6c00"),
    ("Recorder Audio",      "recorder-audio",      "4caf50"),
    ("Recorder Video",      "recorder-video",      "66bb6a"),
    ("Synchro Generator",   "synchro-generator",   "00897b"),
    ("Antenna",             "antenna",             "f44336"),
    ("License",              "license",             "7c3aed"),
]

# Build slug→color lookup from DEFAULT_ROLES for backwards compat
_DEFAULT_SLUG_TO_COLOR: dict[str, str] = {slug: color for _, slug, color in DEFAULT_ROLES}
_DEFAULT_SLUG_SET: set[str] = {slug for _, slug, _ in DEFAULT_ROLES}

# Canonical role → hex color mapping for SoT-DB (Source of Truth)
# Includes default roles + legacy AI enrichment role keys
ROLE_COLOR_MAP: dict[str, str] = {
    **{slug: color for _, slug, color in DEFAULT_ROLES},
    # Legacy AI enrichment keys (underscore-based slugs)
    "camera": "2196f3", "ccu": "1565c0", "switcher": "e91e63",
    "router": "9c27b0", "multiviewer": "673ab7", "processor": "3f51b5",
    "converter": "00bcd4", "framesync": "0097a7", "embedder": "009688",
    "deembedder": "00796b", "distribution_amp": "26a69a", "sync": "00897b",
    "recorder": "4caf50", "media_player": "66bb6a", "graphics": "43a047",
    "server": "2e7d32", "encoder": "ff9800", "decoder": "f57c00",
    "transmitter": "ef6c00", "receiver": "e65100", "monitor": "ffc107",
    "test_generator": "fdd835", "tally": "ffeb3b", "audio_mixer": "795548",
    "intercom": "8d6e63", "network_switch": "607d8b", "patch_panel": "78909c",
    "frame": "546e7a", "power_supply": "455a64", "control_panel": "90a4ae",
    "antenna": "f44336", "other": "9e9e9e",
}

NAME_PREFIX_MAP: dict[str, str] = {
    "camera": "CAM", "switcher": "SWR", "router": "RTR", "monitor": "MON",
    "multiviewer": "MVW", "recorder": "REC", "encoder": "ENC", "decoder": "DEC",
    "deembedder": "DEMB", "embedder": "EMB", "distribution_amp": "DA",
    "framesync": "FS", "ccu": "CCU", "sync": "SYNC", "intercom": "ICP",
    "server": "SRV", "network_switch": "NSW", "audio_mixer": "MIX",
    "test_generator": "TSG", "converter": "CNV", "patch_panel": "PP",
    "graphics": "GFX", "power_supply": "PSU", "frame": "FRM", "processor": "PRC",
    "control_panel": "CPNL", "media_player": "MPL", "transmitter": "TX",
    "receiver": "RX", "tally": "TLY", "antenna": "ANT", "other": "DEV",
}

# Database session management
USE_DB = os.getenv("USE_DB", "0") == "1"

if USE_DB:
    from ..db.engine import get_sessionmaker
    from .repository import SotDbRepository
    from .setup import init_sotdb

    SessionLocal = get_sessionmaker()
    SOT_REPO = SotDbRepository()
    init_sotdb()
    logger.info("SoT-DB initialized with PostgreSQL")
else:
    SessionLocal = None
    SOT_REPO = None
    logger.info("SoT-DB disabled (USE_DB=0)")


def get_session():
    """Dependency for database session."""
    if not SessionLocal:
        raise HTTPException(status_code=503, detail="SoT-DB not available (database disabled)")
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_repo() -> SotDbRepository:
    """Get the SoT-DB repository."""
    if not SOT_REPO:
        raise HTTPException(status_code=503, detail="SoT-DB not available")
    return SOT_REPO


# ==================
# Request/Response Models
# ==================

class SiteCreate(BaseModel):
    name: str
    slug: Optional[str] = None
    description: Optional[str] = None
    physical_address: Optional[str] = None
    status: str = "active"


class SiteUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    description: Optional[str] = None
    physical_address: Optional[str] = None
    status: Optional[str] = None


class LocationCreate(BaseModel):
    name: str
    site_id: int
    slug: Optional[str] = None
    parent_id: Optional[int] = None
    description: Optional[str] = None
    status: str = "active"
    display_order: int = 0


class LocationUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    parent_id: Optional[int] = None
    description: Optional[str] = None
    status: Optional[str] = None
    display_order: Optional[int] = None


class RackCreate(BaseModel):
    name: str
    site_id: int
    slug: Optional[str] = None
    location_id: Optional[int] = None
    u_height: int = 42
    status: str = "active"
    description: Optional[str] = None
    display_order: int = 0


class RackUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    location_id: Optional[int] = None
    u_height: Optional[int] = None
    status: Optional[str] = None
    description: Optional[str] = None
    display_order: Optional[int] = None


class ManufacturerCreate(BaseModel):
    name: str
    slug: Optional[str] = None
    description: Optional[str] = None


class ManufacturerUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    description: Optional[str] = None


class DeviceRoleCreate(BaseModel):
    name: str
    slug: Optional[str] = None
    color: str = "9e9e9e"
    description: Optional[str] = None


class DeviceRoleUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    color: Optional[str] = None
    description: Optional[str] = None


class DeviceTypeCreate(BaseModel):
    model: str
    manufacturer_id: int
    slug: Optional[str] = None
    part_number: Optional[str] = None
    u_height: int = 1
    is_full_depth: bool = True
    subdevice_role: Optional[str] = None
    description: Optional[str] = None
    physical_width: Optional[float] = None
    physical_height: Optional[float] = None
    canvas_width: Optional[float] = None
    canvas_height: Optional[float] = None
    weight: Optional[float] = None


class DeviceTypeUpdate(BaseModel):
    model: Optional[str] = None
    slug: Optional[str] = None
    manufacturer_id: Optional[int] = None
    part_number: Optional[str] = None
    u_height: Optional[int] = None
    is_full_depth: Optional[bool] = None
    subdevice_role: Optional[str] = None
    description: Optional[str] = None
    physical_width: Optional[float] = None
    physical_height: Optional[float] = None
    canvas_width: Optional[float] = None
    canvas_height: Optional[float] = None
    weight: Optional[float] = None


class DeviceCreate(BaseModel):
    name: str
    device_type_id: int
    role_id: int
    site_id: int
    location_id: Optional[int] = None
    rack_id: Optional[int] = None
    position: Optional[int] = None
    face: Optional[str] = None
    status: str = "active"
    serial: Optional[str] = None
    asset_tag: Optional[str] = None
    description: Optional[str] = None
    parent_device_id: Optional[int] = None
    bay_role: Optional[str] = None  # "frame", "holder", "bay", "card", "module"
    bay_capacity: Optional[int] = None  # number of slots (1-20)
    slot_number: Optional[int] = None  # slot position when installed in frame/holder (1-based)


class DeviceUpdate(BaseModel):
    name: Optional[str] = None
    role_id: Optional[int] = None
    site_id: Optional[int] = None
    location_id: Optional[int] = None
    rack_id: Optional[int] = None
    position: Optional[int] = None
    face: Optional[str] = None
    status: Optional[str] = None
    serial: Optional[str] = None
    asset_tag: Optional[str] = None
    description: Optional[str] = None
    parent_device_id: Optional[int] = None
    bay_role: Optional[str] = None  # "frame", "holder", "bay", "card", "module"
    bay_capacity: Optional[int] = None  # number of slots (1-20)
    slot_number: Optional[int] = None  # slot position when installed in frame/holder (1-based)


class InterfaceTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    label: Optional[str] = None
    description: Optional[str] = None


class RearPortTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind
    positions: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class FrontPortTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind
    rear_port_template_id: Optional[int] = None
    rear_port_position: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class DeviceBayTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    label: Optional[str] = None
    position: Optional[int] = None
    description: Optional[str] = None


class ModuleBayTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    label: Optional[str] = None
    position: Optional[int] = None
    description: Optional[str] = None


class InterfaceCreate(BaseModel):
    device_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    direction: Optional[str] = None  # IN, OUT, BIDI
    label: Optional[str] = None
    enabled: bool = True
    description: Optional[str] = None


class InterfaceUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    kind: Optional[str] = None
    direction: Optional[str] = None
    enabled: Optional[bool] = None
    description: Optional[str] = None


class RearPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind
    direction: Optional[str] = None  # IN, OUT, BIDI
    positions: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class RearPortUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    kind: Optional[str] = None
    direction: Optional[str] = None
    positions: Optional[int] = None
    description: Optional[str] = None


class FrontPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    kind: Optional[str] = None  # signal kind
    direction: Optional[str] = None  # IN, OUT, BIDI
    rear_port_id: Optional[int] = None
    rear_port_position: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class FrontPortUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    kind: Optional[str] = None
    direction: Optional[str] = None
    rear_port_id: Optional[int] = None
    rear_port_position: Optional[int] = None
    description: Optional[str] = None


class CableCreate(BaseModel):
    termination_a_type: str
    termination_a_id: int
    termination_b_type: str
    termination_b_id: int
    project_id: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    status: str = "connected"
    color: Optional[str] = None
    length: Optional[float] = None
    length_unit: Optional[str] = None
    description: Optional[str] = None


class CableUpdate(BaseModel):
    label: Optional[str] = None
    type: Optional[str] = None
    status: Optional[str] = None
    color: Optional[str] = None
    length: Optional[float] = None
    length_unit: Optional[str] = None
    description: Optional[str] = None


class DeviceLicenseCreate(BaseModel):
    device_id: int
    license_name: str
    product_code: Optional[str] = None
    model: Optional[str] = None
    description: Optional[str] = None


class DeviceLicenseUpdate(BaseModel):
    license_name: Optional[str] = None
    product_code: Optional[str] = None
    model: Optional[str] = None
    description: Optional[str] = None


# ==================
# Health & Stats
# ==================

@router.get("/health")
def health():
    """Check SoT-DB health status."""
    return {"ok": True, "service": "sotdb"}


@router.get("/netbox-status")
def netbox_status():
    """Check whether NetBox integration is enabled."""
    netbox_enabled = os.getenv("NETBOX_ENABLED", "true").lower() in ("1", "true", "yes", "on")
    return {"netbox_enabled": netbox_enabled}


@router.get("/stats")
def get_stats(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get SoT-DB statistics."""
    return repo.get_stats(session)


# ==================
# Sites
# ==================

@router.get("/sites")
def list_sites(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List all sites."""
    return repo.list_sites(session)


@router.get("/sites/{site_id}")
def get_site(
    site_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific site."""
    site = repo.get_site(session, site_id)
    if not site:
        raise HTTPException(status_code=404, detail="Site not found")
    return site


@router.post("/sites")
def create_site(
    body: SiteCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new site."""
    return repo.create_site(session, **body.model_dump())


@router.patch("/sites/{site_id}")
def update_site(
    site_id: int,
    body: SiteUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing site."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    site = repo.update_site(session, site_id, **update_data)
    if not site:
        raise HTTPException(status_code=404, detail="Site not found")
    return site


@router.delete("/sites/{site_id}")
def delete_site(
    site_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a site."""
    result = repo.delete_site(session, site_id)
    if result is False:
        raise HTTPException(status_code=404, detail="Site not found")
    if isinstance(result, str):
        raise HTTPException(status_code=409, detail=result)
    return {"ok": True}


# ==================
# Locations
# ==================

@router.get("/locations")
def list_locations(
    site_id: Optional[int] = Query(None),
    site_slug: Optional[str] = Query(None, alias="site"),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List locations, optionally filtered by site."""
    return repo.list_locations(session, site_id=site_id, site_slug=site_slug)


@router.get("/locations/{location_id}")
def get_location(
    location_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific location."""
    location = repo.get_location(session, location_id)
    if not location:
        raise HTTPException(status_code=404, detail="Location not found")
    return location


@router.post("/locations")
def create_location(
    body: LocationCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new location."""
    return repo.create_location(session, **body.model_dump())


@router.patch("/locations/{location_id}")
def update_location(
    location_id: int,
    body: LocationUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing location."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    location = repo.update_location(session, location_id, **update_data)
    if not location:
        raise HTTPException(status_code=404, detail="Location not found")
    return location


@router.delete("/locations/{location_id}")
def delete_location(
    location_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a location."""
    if not repo.delete_location(session, location_id):
        raise HTTPException(status_code=404, detail="Location not found")
    return {"ok": True}


# ==================
# Racks
# ==================

@router.get("/racks")
def list_racks(
    site_id: Optional[int] = Query(None),
    site_slug: Optional[str] = Query(None, alias="site"),
    location_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List racks, optionally filtered by site and/or location."""
    return repo.list_racks(session, site_id=site_id, site_slug=site_slug, location_id=location_id)


@router.get("/racks/{rack_id}")
def get_rack(
    rack_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific rack."""
    rack = repo.get_rack(session, rack_id)
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found")
    return rack


@router.post("/racks")
def create_rack(
    body: RackCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new rack."""
    return repo.create_rack(session, **body.model_dump())


@router.patch("/racks/{rack_id}")
def update_rack(
    rack_id: int,
    body: RackUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing rack."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    rack = repo.update_rack(session, rack_id, **update_data)
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found")
    return rack


@router.delete("/racks/{rack_id}")
def delete_rack(
    rack_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a rack."""
    if not repo.delete_rack(session, rack_id):
        raise HTTPException(status_code=404, detail="Rack not found")
    return {"ok": True}


# ==================
# Manufacturers
# ==================

@router.get("/manufacturers")
def list_manufacturers(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List all manufacturers."""
    return repo.list_manufacturers(session)


@router.get("/manufacturers/{manufacturer_id}")
def get_manufacturer(
    manufacturer_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific manufacturer."""
    mfr = repo.get_manufacturer(session, manufacturer_id)
    if not mfr:
        raise HTTPException(status_code=404, detail="Manufacturer not found")
    return mfr


@router.post("/manufacturers")
def create_manufacturer(
    body: ManufacturerCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new manufacturer."""
    return repo.create_manufacturer(session, **body.model_dump())


@router.patch("/manufacturers/{manufacturer_id}")
def update_manufacturer(
    manufacturer_id: int,
    body: ManufacturerUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing manufacturer."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    mfr = repo.update_manufacturer(session, manufacturer_id, **update_data)
    if not mfr:
        raise HTTPException(status_code=404, detail="Manufacturer not found")
    return mfr


@router.delete("/manufacturers/{manufacturer_id}")
def delete_manufacturer(
    manufacturer_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a manufacturer."""
    result = repo.delete_manufacturer(session, manufacturer_id)
    if result is False:
        raise HTTPException(status_code=404, detail="Manufacturer not found")
    if isinstance(result, str):
        raise HTTPException(status_code=409, detail=result)
    return {"ok": True}


# ==================
# Device Roles
# ==================

@router.get("/roles")
def list_device_roles(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List all device roles."""
    return repo.list_device_roles(session)


@router.get("/roles/{role_id}")
def get_device_role(
    role_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific device role."""
    role = repo.get_device_role(session, role_id)
    if not role:
        raise HTTPException(status_code=404, detail="Device role not found")
    return role


@router.post("/roles")
def create_device_role(
    body: DeviceRoleCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new device role."""
    return repo.create_device_role(session, **body.model_dump())


@router.patch("/roles/{role_id}")
def update_device_role(
    role_id: int,
    body: DeviceRoleUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device role."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    role = repo.update_device_role(session, role_id, **update_data)
    if not role:
        raise HTTPException(status_code=404, detail="Device role not found")
    return role


@router.delete("/roles/{role_id}")
def delete_device_role(
    role_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device role."""
    result = repo.delete_device_role(session, role_id)
    if result is False:
        raise HTTPException(status_code=404, detail="Device role not found")
    if isinstance(result, str):
        raise HTTPException(status_code=409, detail=result)
    return {"ok": True}


# ==================
# Device Types
# ==================

@router.get("/device-types")
def list_device_types(
    manufacturer_id: Optional[int] = Query(None),
    manufacturer: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List device types, optionally filtered by manufacturer."""
    return repo.list_device_types(session, manufacturer_id=manufacturer_id, manufacturer_slug=manufacturer)


@router.get("/device-types/{device_type_id}")
def get_device_type(
    device_type_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific device type."""
    dt = repo.get_device_type(session, device_type_id)
    if not dt:
        raise HTTPException(status_code=404, detail="Device type not found")
    return dt


@router.post("/device-types")
def create_device_type(
    body: DeviceTypeCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new device type."""
    return repo.create_device_type(session, **body.model_dump())


@router.patch("/device-types/{device_type_id}")
def update_device_type(
    device_type_id: int,
    body: DeviceTypeUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device type."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    dt = repo.update_device_type(session, device_type_id, **update_data)
    if not dt:
        raise HTTPException(status_code=404, detail="Device type not found")
    return dt


@router.delete("/device-types/{device_type_id}")
def delete_device_type(
    device_type_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device type."""
    result = repo.delete_device_type(session, device_type_id)
    if result is False:
        raise HTTPException(status_code=404, detail="Device type not found")
    if isinstance(result, str):
        raise HTTPException(status_code=409, detail=result)
    return {"ok": True}


@router.delete("/device-types/{device_type_id}/templates")
def delete_device_type_templates(
    device_type_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete all port/interface templates from a device type."""
    result = repo.delete_all_templates_for_device_type(session, device_type_id)
    if not result.get("deleted"):
        raise HTTPException(status_code=404, detail="Device type not found")
    return result


# ==================
# Device Type Images
# ==================

ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg"}
MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10 MB


def _image_dir(device_type_id: int) -> Path:
    return CONFIG_DIR / "device-type-images" / str(device_type_id)


@router.post("/device-types/{device_type_id}/images/{face}")
async def upload_device_type_image(
    device_type_id: int,
    face: str,
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Upload a front or rear image for a device type."""
    if face not in ("front", "rear"):
        raise HTTPException(status_code=400, detail="face must be 'front' or 'rear'")

    dt = repo.get_device_type(session, device_type_id)
    if not dt:
        raise HTTPException(status_code=404, detail="Device type not found")

    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only PNG and JPEG images are allowed")

    content = await file.read()
    if len(content) > MAX_IMAGE_SIZE:
        raise HTTPException(status_code=400, detail="Image file too large (max 10 MB)")

    ext = "png" if file.content_type == "image/png" else "jpg"
    img_dir = _image_dir(device_type_id)
    img_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{face}.{ext}"
    filepath = img_dir / filename

    # Remove old image if extension changed
    for old in img_dir.glob(f"{face}.*"):
        old.unlink(missing_ok=True)

    filepath.write_bytes(content)

    rel_path = f"device-type-images/{device_type_id}/{filename}"
    update_data = {f"{face}_image": rel_path}
    repo.update_device_type(session, device_type_id, **update_data)

    return {"ok": True, "path": rel_path}


@router.get("/device-types/{device_type_id}/images/{face}")
def get_device_type_image(
    device_type_id: int,
    face: str,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
):
    """Serve the front or rear image for a device type (no auth — used by <img> tags)."""
    if face not in ("front", "rear"):
        raise HTTPException(status_code=400, detail="face must be 'front' or 'rear'")

    dt = repo.get_device_type(session, device_type_id)
    if not dt:
        raise HTTPException(status_code=404, detail="Device type not found")

    rel_path = dt.get(f"{face}_image")
    if not rel_path:
        raise HTTPException(status_code=404, detail=f"No {face} image uploaded")

    filepath = CONFIG_DIR / rel_path
    if not filepath.is_file():
        raise HTTPException(status_code=404, detail="Image file not found on disk")

    media_type = "image/png" if filepath.suffix == ".png" else "image/jpeg"
    return FileResponse(filepath, media_type=media_type)


@router.delete("/device-types/{device_type_id}/images/{face}")
def delete_device_type_image(
    device_type_id: int,
    face: str,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete the front or rear image for a device type."""
    if face not in ("front", "rear"):
        raise HTTPException(status_code=400, detail="face must be 'front' or 'rear'")

    dt = repo.get_device_type(session, device_type_id)
    if not dt:
        raise HTTPException(status_code=404, detail="Device type not found")

    rel_path = dt.get(f"{face}_image")
    if rel_path:
        filepath = CONFIG_DIR / rel_path
        filepath.unlink(missing_ok=True)

    repo.update_device_type(session, device_type_id, **{f"{face}_image": None})
    return {"ok": True}


# ==================
# Devices
# ==================

@router.get("/devices")
def list_devices(
    site_id: Optional[int] = Query(None),
    site_slug: Optional[str] = Query(None, alias="site"),
    rack_id: Optional[int] = Query(None),
    role_id: Optional[int] = Query(None),
    location_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List devices, optionally filtered by site, rack, role, or location."""
    return repo.list_devices(session, site_id=site_id, site_slug=site_slug, rack_id=rack_id, role_id=role_id, location_id=location_id)


@router.get("/devices/{device_id}")
def get_device(
    device_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific device with all its ports."""
    device = repo.get_device(session, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    return device


@router.post("/devices")
def create_device(
    body: DeviceCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new device and instantiate ports from device type templates."""
    # If device has a parent (child card/module), clear rack unit placement
    # and inherit rack_id from the parent device.
    data = body.model_dump()
    if data.get("parent_device_id"):
        from .models import SotDevice as SotDeviceModel
        parent = session.get(SotDeviceModel, data["parent_device_id"])
        if parent:
            data["rack_id"] = parent.rack_id
        data["position"] = None
        data["face"] = None
    device = repo.create_device(session, **data)
    if isinstance(device, str):
        raise HTTPException(status_code=409, detail=device)
    dev_id = device["id"]
    dt_id = body.device_type_id

    # Auto-instantiate ports from device type templates (with signal kind)
    for it in repo.list_interface_templates(session, device_type_id=dt_id):
        try:
            repo.create_interface(
                session, device_id=dev_id, name=it["name"],
                type=it.get("type", "other"),
                kind=it.get("kind"),
                label=it.get("label") or "", description=it.get("description") or "",
            )
        except Exception:
            logger.warning("Failed to instantiate interface %s on device %d", it["name"], dev_id)

    rp_map: dict[int, int] = {}
    for rpt in repo.list_rear_port_templates(session, device_type_id=dt_id):
        try:
            created_rp = repo.create_rear_port(
                session, device_id=dev_id, name=rpt["name"],
                type=rpt.get("type", "other"), positions=rpt.get("positions", 1),
                kind=rpt.get("kind"),
                label=rpt.get("label") or "", description=rpt.get("description") or "",
            )
            rp_map[rpt["id"]] = created_rp["id"]
        except Exception:
            logger.warning("Failed to instantiate rear port %s on device %d", rpt["name"], dev_id)

    for fpt in repo.list_front_port_templates(session, device_type_id=dt_id):
        try:
            rp_instance_id = rp_map.get(fpt.get("rear_port_template_id"))
            repo.create_front_port(
                session, device_id=dev_id, name=fpt["name"],
                type=fpt.get("type", "other"),
                kind=fpt.get("kind"),
                rear_port_id=rp_instance_id,
                rear_port_position=fpt.get("rear_port_position", 1),
                label=fpt.get("label") or "", description=fpt.get("description") or "",
            )
        except Exception:
            logger.warning("Failed to instantiate front port %s on device %d", fpt["name"], dev_id)

    # Return the device with its newly created ports
    return repo.get_device(session, dev_id) or device


@router.patch("/devices/{device_id}")
def update_device(
    device_id: int,
    body: DeviceUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device."""
    # Allow nullable FK fields to be explicitly set to None (clearing them)
    _nullable_fields = {"rack_id", "location_id", "position", "face", "parent_device_id", "bay_role", "bay_capacity", "slot_number"}
    raw = body.model_dump(exclude_unset=True)
    # Include all explicitly provided fields; for nullable FKs include even None
    update_data = {k: v for k, v in raw.items() if v is not None or k in _nullable_fields}

    # When parent_device_id is cleared, also clear slot_number
    if "parent_device_id" in update_data and update_data["parent_device_id"] is None:
        update_data["slot_number"] = None

    # When parent_device_id is set (device becomes a child of a frame/holder),
    # clear rack unit placement (position/face) so the card does not overlap the
    # frame in the rack view, and inherit rack_id from the parent device.
    from .models import SotDevice as SotDeviceModel
    new_parent_id = update_data.get("parent_device_id")
    if new_parent_id is not None and "parent_device_id" in update_data:
        parent = session.get(SotDeviceModel, new_parent_id)
        if parent:
            update_data["rack_id"] = parent.rack_id
        update_data["position"] = None
        update_data["face"] = None
    elif "parent_device_id" not in update_data:
        # If not changing parent, check whether the device is already a child.
        # If so, prevent setting rack unit placement (position/face).
        db_dev = session.get(SotDeviceModel, device_id)
        if db_dev and db_dev.parent_device_id:
            update_data.pop("position", None)
            update_data.pop("face", None)

    # When bay_role is set to "card" or "module", auto-set device type's
    # subdevice_role to "child" and u_height to 0
    new_bay_role = update_data.get("bay_role")
    if new_bay_role in ("card", "module"):
        from .models import SotDeviceType
        db_device = session.get(SotDeviceModel, device_id)
        if db_device and db_device.device_type_id:
            dt = session.get(SotDeviceType, db_device.device_type_id)
            if dt:
                if dt.subdevice_role != "child":
                    dt.subdevice_role = "child"
                if dt.u_height != 0:
                    dt.u_height = 0
                session.flush()

    device = repo.update_device(session, device_id, **update_data)
    if device is None:
        raise HTTPException(status_code=404, detail="Device not found")
    if isinstance(device, str):
        raise HTTPException(status_code=409, detail=device)
    return device


@router.delete("/devices/{device_id}")
def delete_device(
    device_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device."""
    if not repo.delete_device(session, device_id):
        raise HTTPException(status_code=404, detail="Device not found")
    return {"ok": True}


# ====================
# Device Config Files
# ====================

MAX_CONFIG_SIZE = 10 * 1024 * 1024  # 10 MB


def _device_config_dir(device_id: int) -> Path:
    return CONFIG_DIR / "device-configs" / str(device_id)


@router.post("/devices/{device_id}/config")
async def upload_device_config(
    device_id: int,
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Upload a configuration file for a device."""
    device = repo.get_device(session, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")

    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided")

    content = await file.read()
    if len(content) > MAX_CONFIG_SIZE:
        raise HTTPException(status_code=400, detail="Config file too large (max 10 MB)")

    cfg_dir = _device_config_dir(device_id)
    cfg_dir.mkdir(parents=True, exist_ok=True)

    # Remove any previously uploaded config files
    for old in cfg_dir.iterdir():
        old.unlink(missing_ok=True)

    # Preserve the original filename
    safe_name = Path(file.filename).name  # strip any directory components
    filepath = cfg_dir / safe_name
    filepath.write_bytes(content)

    rel_path = f"device-configs/{device_id}/{safe_name}"
    repo.update_device(session, device_id, config_file=rel_path)

    return {"ok": True, "path": rel_path, "filename": safe_name}


@router.get("/devices/{device_id}/config")
def get_device_config(
    device_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
):
    """Download the configuration file for a device (no auth — used by download links)."""
    device = repo.get_device(session, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")

    rel_path = device.get("config_file")
    if not rel_path:
        raise HTTPException(status_code=404, detail="No config file uploaded")

    filepath = CONFIG_DIR / rel_path
    if not filepath.is_file():
        raise HTTPException(status_code=404, detail="Config file not found on disk")

    media_type = mimetypes.guess_type(filepath.name)[0] or "application/octet-stream"
    return FileResponse(filepath, media_type=media_type, filename=filepath.name)


@router.delete("/devices/{device_id}/config")
def delete_device_config(
    device_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete the configuration file for a device."""
    device = repo.get_device(session, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")

    rel_path = device.get("config_file")
    if rel_path:
        filepath = CONFIG_DIR / rel_path
        filepath.unlink(missing_ok=True)

    repo.update_device(session, device_id, config_file=None)
    return {"ok": True}


# ==================
# Interface Templates
# ==================

@router.get("/interface-templates")
def list_interface_templates(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List interface templates, optionally filtered by device type."""
    return repo.list_interface_templates(session, device_type_id=device_type_id)


@router.get("/interface-templates/{template_id}")
def get_interface_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific interface template."""
    tpl = repo.get_interface_template(session, template_id)
    if not tpl:
        raise HTTPException(status_code=404, detail="Interface template not found")
    return tpl


@router.post("/interface-templates")
def create_interface_template(
    body: InterfaceTemplateCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create an interface template for a device type."""
    return repo.create_interface_template(session, **body.model_dump())


@router.delete("/interface-templates/{template_id}")
def delete_interface_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete an interface template."""
    if not repo.delete_interface_template(session, template_id):
        raise HTTPException(status_code=404, detail="Interface template not found")
    return {"ok": True}


# ==================
# Rear Port Templates
# ==================

@router.get("/rear-port-templates")
def list_rear_port_templates(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List rear port templates, optionally filtered by device type."""
    return repo.list_rear_port_templates(session, device_type_id=device_type_id)


@router.get("/rear-port-templates/{template_id}")
def get_rear_port_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific rear port template."""
    tpl = repo.get_rear_port_template(session, template_id)
    if not tpl:
        raise HTTPException(status_code=404, detail="Rear port template not found")
    return tpl


@router.post("/rear-port-templates")
def create_rear_port_template(
    body: RearPortTemplateCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a rear port template for a device type."""
    return repo.create_rear_port_template(session, **body.model_dump())


@router.delete("/rear-port-templates/{template_id}")
def delete_rear_port_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a rear port template."""
    if not repo.delete_rear_port_template(session, template_id):
        raise HTTPException(status_code=404, detail="Rear port template not found")
    return {"ok": True}


# ==================
# Front Port Templates
# ==================

@router.get("/front-port-templates")
def list_front_port_templates(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List front port templates, optionally filtered by device type."""
    return repo.list_front_port_templates(session, device_type_id=device_type_id)


@router.get("/front-port-templates/{template_id}")
def get_front_port_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific front port template."""
    tpl = repo.get_front_port_template(session, template_id)
    if not tpl:
        raise HTTPException(status_code=404, detail="Front port template not found")
    return tpl


@router.post("/front-port-templates")
def create_front_port_template(
    body: FrontPortTemplateCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a front port template for a device type."""
    return repo.create_front_port_template(session, **body.model_dump())


@router.delete("/front-port-templates/{template_id}")
def delete_front_port_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a front port template."""
    if not repo.delete_front_port_template(session, template_id):
        raise HTTPException(status_code=404, detail="Front port template not found")
    return {"ok": True}


# ==================
# Device Bay Templates
# ==================

@router.get("/device-bay-templates")
def list_device_bay_templates(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List device bay templates, optionally filtered by device type."""
    return repo.list_device_bay_templates(session, device_type_id=device_type_id)


@router.post("/device-bay-templates")
def create_device_bay_template(
    body: DeviceBayTemplateCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a device bay template for a device type."""
    return repo.create_device_bay_template(session, **body.model_dump())


@router.delete("/device-bay-templates/{template_id}")
def delete_device_bay_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device bay template."""
    if not repo.delete_device_bay_template(session, template_id):
        raise HTTPException(status_code=404, detail="Device bay template not found")
    return {"ok": True}


# ==================
# Module Bay Templates
# ==================

@router.get("/module-bay-templates")
def list_module_bay_templates(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List module bay templates, optionally filtered by device type."""
    return repo.list_module_bay_templates(session, device_type_id=device_type_id)


@router.post("/module-bay-templates")
def create_module_bay_template(
    body: ModuleBayTemplateCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a module bay template for a device type."""
    return repo.create_module_bay_template(session, **body.model_dump())


@router.delete("/module-bay-templates/{template_id}")
def delete_module_bay_template(
    template_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a module bay template."""
    if not repo.delete_module_bay_template(session, template_id):
        raise HTTPException(status_code=404, detail="Module bay template not found")
    return {"ok": True}


# ==================
# Device Interfaces
# ==================

@router.get("/interfaces")
def list_interfaces(
    device_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List interfaces, optionally filtered by device."""
    return repo.list_interfaces(session, device_id=device_id)


@router.get("/interfaces/{interface_id}")
def get_interface(
    interface_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific interface."""
    iface = repo.get_interface(session, interface_id)
    if not iface:
        raise HTTPException(status_code=404, detail="Interface not found")
    return iface


@router.post("/interfaces")
def create_interface(
    body: InterfaceCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create an interface on a device."""
    try:
        return repo.create_interface(session, **body.model_dump())
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Interface conflicts with an existing record")


@router.patch("/interfaces/{interface_id}")
def update_interface(
    interface_id: int,
    body: InterfaceUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing interface."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    iface = repo.update_interface(session, interface_id, **update_data)
    if not iface:
        raise HTTPException(status_code=404, detail="Interface not found")
    return iface


@router.delete("/interfaces/{interface_id}")
def delete_interface(
    interface_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete an interface."""
    if not repo.delete_interface(session, interface_id):
        raise HTTPException(status_code=404, detail="Interface not found")
    return {"ok": True}


# ==================
# Device Rear Ports
# ==================

@router.get("/rear-ports")
def list_rear_ports(
    device_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List rear ports, optionally filtered by device."""
    return repo.list_rear_ports(session, device_id=device_id)


@router.get("/rear-ports/{rear_port_id}")
def get_rear_port(
    rear_port_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific rear port."""
    rp = repo.get_rear_port(session, rear_port_id)
    if not rp:
        raise HTTPException(status_code=404, detail="Rear port not found")
    return rp


@router.post("/rear-ports")
def create_rear_port(
    body: RearPortCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a rear port on a device."""
    try:
        return repo.create_rear_port(session, **body.model_dump())
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Rear port conflicts with an existing record")


@router.patch("/rear-ports/{rear_port_id}")
def update_rear_port(
    rear_port_id: int,
    body: RearPortUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing rear port."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    rp = repo.update_rear_port(session, rear_port_id, **update_data)
    if not rp:
        raise HTTPException(status_code=404, detail="Rear port not found")
    return rp


@router.delete("/rear-ports/{rear_port_id}")
def delete_rear_port(
    rear_port_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a rear port."""
    if not repo.delete_rear_port(session, rear_port_id):
        raise HTTPException(status_code=404, detail="Rear port not found")
    return {"ok": True}


# ==================
# Device Front Ports
# ==================

@router.get("/front-ports")
def list_front_ports(
    device_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List front ports, optionally filtered by device."""
    return repo.list_front_ports(session, device_id=device_id)


@router.get("/front-ports/{front_port_id}")
def get_front_port(
    front_port_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific front port."""
    fp = repo.get_front_port(session, front_port_id)
    if not fp:
        raise HTTPException(status_code=404, detail="Front port not found")
    return fp


@router.post("/front-ports")
def create_front_port(
    body: FrontPortCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a front port on a device."""
    try:
        return repo.create_front_port(session, **body.model_dump())
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Front port conflicts with an existing record")


@router.patch("/front-ports/{front_port_id}")
def update_front_port(
    front_port_id: int,
    body: FrontPortUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing front port."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    fp = repo.update_front_port(session, front_port_id, **update_data)
    if not fp:
        raise HTTPException(status_code=404, detail="Front port not found")
    return fp


@router.delete("/front-ports/{front_port_id}")
def delete_front_port(
    front_port_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a front port."""
    if not repo.delete_front_port(session, front_port_id):
        raise HTTPException(status_code=404, detail="Front port not found")
    return {"ok": True}


# ==================
# License Catalog
# ==================


class LicenseCatalogCreate(BaseModel):
    license_name: str
    product_code: Optional[str] = None
    model: Optional[str] = None
    description: Optional[str] = None


class LicenseCatalogUpdate(BaseModel):
    license_name: Optional[str] = None
    product_code: Optional[str] = None
    model: Optional[str] = None
    description: Optional[str] = None


@router.get("/licenses")
def list_licenses(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    return repo.list_licenses(session)


@router.get("/licenses/{license_id}")
def get_license(
    license_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    result = repo.get_license(session, license_id)
    if not result:
        raise HTTPException(404, "License not found")
    return result


@router.post("/licenses")
def create_license(
    body: LicenseCatalogCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    return repo.create_license(session, **body.model_dump())


@router.patch("/licenses/{license_id}")
def update_license(
    license_id: int,
    body: LicenseCatalogUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    result = repo.update_license(session, license_id, **{k: v for k, v in body.model_dump().items() if v is not None})
    if not result:
        raise HTTPException(404, "License not found")
    return result


@router.delete("/licenses/{license_id}")
def delete_license(
    license_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    if not repo.delete_license(session, license_id):
        raise HTTPException(404, "License not found")
    return {"ok": True}


# ==================
# Device Licenses
# ==================

@router.get("/device-licenses")
def list_device_licenses(
    device_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List device licenses, optionally filtered by device."""
    return repo.list_device_licenses(session, device_id=device_id)


@router.get("/device-licenses/{license_id}")
def get_device_license(
    license_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific device license."""
    lic = repo.get_device_license(session, license_id)
    if not lic:
        raise HTTPException(status_code=404, detail="Device license not found")
    return lic


@router.post("/device-licenses")
def create_device_license(
    body: DeviceLicenseCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a license entry on a device."""
    return repo.create_device_license(session, **body.model_dump())


@router.patch("/device-licenses/{license_id}")
def update_device_license(
    license_id: int,
    body: DeviceLicenseUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device license."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    lic = repo.update_device_license(session, license_id, **update_data)
    if not lic:
        raise HTTPException(status_code=404, detail="Device license not found")
    return lic


@router.delete("/device-licenses/{license_id}")
def delete_device_license(
    license_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device license."""
    if not repo.delete_device_license(session, license_id):
        raise HTTPException(status_code=404, detail="Device license not found")
    return {"ok": True}


# ==================
# Ghost Port Cleanup
# ==================

@router.post("/cleanup-ghost-ports")
def cleanup_ghost_ports(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Remove orphaned interfaces and ports whose parent device no longer exists."""
    result = repo.cleanup_ghost_ports(session)
    return result


# ==================
# Port Type Choices (NetBox-compatible)
# ==================

INTERFACE_TYPE_CHOICES = [
    {"value": "virtual", "label": "Virtual"},
    {"value": "bridge", "label": "Bridge"},
    {"value": "lag", "label": "Link Aggregation Group (LAG)"},
    {"value": "100base-tx", "label": "100BASE-TX (10/100ME)"},
    {"value": "1000base-t", "label": "1000BASE-T (1GE)"},
    {"value": "2.5gbase-t", "label": "2.5GBASE-T (2.5GE)"},
    {"value": "5gbase-t", "label": "5GBASE-T (5GE)"},
    {"value": "10gbase-t", "label": "10GBASE-T (10GE)"},
    {"value": "10gbase-cx4", "label": "10GBASE-CX4 (10GE)"},
    {"value": "1000base-x-gbic", "label": "GBIC (1GE)"},
    {"value": "1000base-x-sfp", "label": "SFP (1GE)"},
    {"value": "10gbase-x-sfpp", "label": "SFP+ (10GE)"},
    {"value": "10gbase-x-xfp", "label": "XFP (10GE)"},
    {"value": "10gbase-x-xenpak", "label": "XENPAK (10GE)"},
    {"value": "10gbase-x-x2", "label": "X2 (10GE)"},
    {"value": "25gbase-x-sfp28", "label": "SFP28 (25GE)"},
    {"value": "50gbase-x-sfp56", "label": "SFP56 (50GE)"},
    {"value": "40gbase-x-qsfpp", "label": "QSFP+ (40GE)"},
    {"value": "50gbase-x-sfp28", "label": "QSFP28 (50GE)"},
    {"value": "100gbase-x-cfp", "label": "CFP (100GE)"},
    {"value": "100gbase-x-cfp2", "label": "CFP2 (100GE)"},
    {"value": "100gbase-x-cfp4", "label": "CFP4 (100GE)"},
    {"value": "100gbase-x-cpak", "label": "Cisco CPAK (100GE)"},
    {"value": "100gbase-x-qsfp28", "label": "QSFP28 (100GE)"},
    {"value": "200gbase-x-cfp2", "label": "CFP2 (200GE)"},
    {"value": "200gbase-x-qsfp56", "label": "QSFP56 (200GE)"},
    {"value": "400gbase-x-qsfpdd", "label": "QSFP-DD (400GE)"},
    {"value": "400gbase-x-osfp", "label": "OSFP (400GE)"},
    {"value": "ieee802.11a", "label": "IEEE 802.11a"},
    {"value": "ieee802.11g", "label": "IEEE 802.11g"},
    {"value": "ieee802.11n", "label": "IEEE 802.11n"},
    {"value": "ieee802.11ac", "label": "IEEE 802.11ac"},
    {"value": "ieee802.11ad", "label": "IEEE 802.11ad"},
    {"value": "ieee802.11ax", "label": "IEEE 802.11ax"},
    {"value": "gsm", "label": "GSM"},
    {"value": "cdma", "label": "CDMA"},
    {"value": "lte", "label": "LTE"},
    {"value": "sonet-oc3", "label": "OC-3/STM-1"},
    {"value": "sonet-oc12", "label": "OC-12/STM-4"},
    {"value": "sonet-oc48", "label": "OC-48/STM-16"},
    {"value": "sonet-oc192", "label": "OC-192/STM-64"},
    {"value": "sonet-oc768", "label": "OC-768/STM-256"},
    {"value": "sonet-oc1920", "label": "OC-1920/STM-640"},
    {"value": "sonet-oc3840", "label": "OC-3840/STM-1234"},
    {"value": "1gfc-sfp", "label": "SFP (1GFC)"},
    {"value": "2gfc-sfp", "label": "SFP (2GFC)"},
    {"value": "4gfc-sfp", "label": "SFP (4GFC)"},
    {"value": "8gfc-sfpp", "label": "SFP+ (8GFC)"},
    {"value": "16gfc-sfpp", "label": "SFP+ (16GFC)"},
    {"value": "32gfc-sfp28", "label": "SFP28 (32GFC)"},
    {"value": "other", "label": "Other"},
]

PORT_TYPE_CHOICES = [
    {"value": "8p8c", "label": "8P8C (RJ45)"},
    {"value": "8p6c", "label": "8P6C"},
    {"value": "8p4c", "label": "8P4C"},
    {"value": "8p2c", "label": "8P2C"},
    {"value": "6p6c", "label": "6P6C"},
    {"value": "6p4c", "label": "6P4C"},
    {"value": "6p2c", "label": "6P2C"},
    {"value": "4p4c", "label": "4P4C"},
    {"value": "4p2c", "label": "4P2C"},
    {"value": "gg45", "label": "GG45"},
    {"value": "tera-4p", "label": "TERA 4P"},
    {"value": "tera-2p", "label": "TERA 2P"},
    {"value": "tera-1p", "label": "TERA 1P"},
    {"value": "110-punch", "label": "110 Punch"},
    {"value": "bnc", "label": "BNC"},
    {"value": "f", "label": "F Connector"},
    {"value": "n", "label": "N Connector"},
    {"value": "mrj21", "label": "MRJ21"},
    {"value": "fc", "label": "FC"},
    {"value": "lc", "label": "LC"},
    {"value": "lc-pc", "label": "LC/PC"},
    {"value": "lc-upc", "label": "LC/UPC"},
    {"value": "lc-apc", "label": "LC/APC"},
    {"value": "lsh", "label": "LSH"},
    {"value": "lsh-pc", "label": "LSH/PC"},
    {"value": "lsh-upc", "label": "LSH/UPC"},
    {"value": "lsh-apc", "label": "LSH/APC"},
    {"value": "mpo", "label": "MPO"},
    {"value": "mtrj", "label": "MTRJ"},
    {"value": "sc", "label": "SC"},
    {"value": "sc-pc", "label": "SC/PC"},
    {"value": "sc-upc", "label": "SC/UPC"},
    {"value": "sc-apc", "label": "SC/APC"},
    {"value": "st", "label": "ST"},
    {"value": "cs", "label": "CS"},
    {"value": "sn", "label": "SN"},
    {"value": "sma-905", "label": "SMA 905"},
    {"value": "sma-906", "label": "SMA 906"},
    {"value": "urm-p2", "label": "URM-P2"},
    {"value": "urm-p4", "label": "URM-P4"},
    {"value": "urm-p8", "label": "URM-P8"},
    {"value": "splice", "label": "Splice"},
    {"value": "other", "label": "Other"},
]

# =========================
# Port Signal Kind Choices
# =========================

PORT_KIND_CHOICES = [
    {"value": "video", "label": "Video"},
    {"value": "audio", "label": "Audio"},
    {"value": "sync", "label": "Sync"},
    {"value": "communication", "label": "Communication"},
    {"value": "ip", "label": "IP"},
    {"value": "fiber", "label": "Fiber"},
    {"value": "control", "label": "Control"},
    {"value": "power", "label": "Power"},
]

# Video port types (SDI, HDMI, DisplayPort, etc.)
VIDEO_PORT_TYPE_CHOICES = [
    {"value": "sdi", "label": "SDI"},
    {"value": "hdsdi", "label": "HD-SDI"},
    {"value": "3gsdi", "label": "3G-SDI"},
    {"value": "6gsdi", "label": "6G-SDI"},
    {"value": "12gsdi", "label": "12G-SDI"},
    {"value": "24gsdi", "label": "24G-SDI"},
    {"value": "hdmi", "label": "HDMI"},
    {"value": "hdmi-2.0", "label": "HDMI 2.0"},
    {"value": "hdmi-2.1", "label": "HDMI 2.1"},
    {"value": "displayport", "label": "DisplayPort"},
    {"value": "displayport-1.4", "label": "DisplayPort 1.4"},
    {"value": "displayport-2.0", "label": "DisplayPort 2.0"},
    {"value": "dvi", "label": "DVI"},
    {"value": "dvi-d", "label": "DVI-D"},
    {"value": "dvi-i", "label": "DVI-I"},
    {"value": "vga", "label": "VGA"},
    {"value": "component", "label": "Component (YPbPr)"},
    {"value": "composite", "label": "Composite"},
    {"value": "s-video", "label": "S-Video"},
    {"value": "bnc-video", "label": "BNC (Video)"},
    {"value": "ndi", "label": "NDI"},
    {"value": "ndi-hx", "label": "NDI|HX"},
    {"value": "srt", "label": "SRT"},
    {"value": "st2110-video", "label": "SMPTE ST 2110 (Video)"},
    {"value": "other-video", "label": "Other Video"},
]

# Audio port types (XLR, AES, MADI, Dante, etc.)
AUDIO_PORT_TYPE_CHOICES = [
    {"value": "xlr-analog", "label": "XLR (Analog)"},
    {"value": "xlr-3-analog", "label": "XLR 3-pin (Analog)"},
    {"value": "xlr-5-analog", "label": "XLR 5-pin (Analog)"},
    {"value": "xlr-aes", "label": "XLR (AES/EBU)"},
    {"value": "xlr-3-aes", "label": "XLR 3-pin (AES/EBU)"},
    {"value": "trs", "label": "TRS (1/4\")"},
    {"value": "ts", "label": "TS (1/4\")"},
    {"value": "mini-trs", "label": "Mini TRS (3.5mm)"},
    {"value": "rca", "label": "RCA"},
    {"value": "bnc-aes", "label": "BNC (AES-3id)"},
    {"value": "toslink", "label": "TOSLINK (S/PDIF)"},
    {"value": "madi", "label": "MADI"},
    {"value": "madi-bnc", "label": "MADI (BNC)"},
    {"value": "madi-fiber", "label": "MADI (Fiber)"},
    {"value": "dante", "label": "Dante"},
    {"value": "aes67", "label": "AES67"},
    {"value": "ravenna", "label": "Ravenna"},
    {"value": "st2110-audio", "label": "SMPTE ST 2110 (Audio)"},
    {"value": "speakon", "label": "speakON"},
    {"value": "other-audio", "label": "Other Audio"},
]

# Sync port types (Genlock, PTP, LTC, etc.)
SYNC_PORT_TYPE_CHOICES = [
    {"value": "bnc-sync", "label": "BNC (Sync/BB)"},
    {"value": "genlock", "label": "Genlock"},
    {"value": "blackburst", "label": "Black Burst"},
    {"value": "tri-level", "label": "Tri-Level Sync"},
    {"value": "wordclock", "label": "Word Clock"},
    {"value": "ptp", "label": "PTP (IEEE 1588)"},
    {"value": "ltc", "label": "LTC (Timecode)"},
    {"value": "vitc", "label": "VITC (Timecode)"},
    {"value": "10mhz", "label": "10 MHz Reference"},
    {"value": "gps", "label": "GPS (1PPS)"},
    {"value": "ntp", "label": "NTP"},
    {"value": "other-sync", "label": "Other Sync"},
]

# Communication port types (Intercom, Tally, etc.)
COMMUNICATION_PORT_TYPE_CHOICES = [
    {"value": "intercom-2wire", "label": "Intercom (2-Wire)"},
    {"value": "intercom-4wire", "label": "Intercom (4-Wire)"},
    {"value": "intercom-digital", "label": "Intercom (Digital/IP)"},
    {"value": "partyline", "label": "Party Line"},
    {"value": "ifb", "label": "IFB"},
    {"value": "tally", "label": "Tally"},
    {"value": "tsl-umd", "label": "TSL UMD"},
    {"value": "xlr-intercom", "label": "XLR (Intercom)"},
    {"value": "rj45-intercom", "label": "RJ45 (Intercom)"},
    {"value": "other-comm", "label": "Other Communication"},
]

# IP/Network port types
IP_PORT_TYPE_CHOICES = [
    {"value": "100base-tx", "label": "100BASE-TX (10/100ME)"},
    {"value": "1000base-t", "label": "1000BASE-T (1GE)"},
    {"value": "2.5gbase-t", "label": "2.5GBASE-T (2.5GE)"},
    {"value": "5gbase-t", "label": "5GBASE-T (5GE)"},
    {"value": "10gbase-t", "label": "10GBASE-T (10GE)"},
    {"value": "25gbase-t", "label": "25GBASE-T (25GE)"},
    {"value": "rj45", "label": "RJ45"},
    {"value": "sfp-1g", "label": "SFP (1GE)"},
    {"value": "sfp-plus-10g", "label": "SFP+ (10GE)"},
    {"value": "sfp28-25g", "label": "SFP28 (25GE)"},
    {"value": "qsfp-plus-40g", "label": "QSFP+ (40GE)"},
    {"value": "qsfp28-100g", "label": "QSFP28 (100GE)"},
    {"value": "st2110", "label": "SMPTE ST 2110"},
    {"value": "other-ip", "label": "Other IP/Network"},
]

# Fiber port types
FIBER_PORT_TYPE_CHOICES = [
    {"value": "lc-sm", "label": "LC (Single-Mode)"},
    {"value": "lc-mm", "label": "LC (Multi-Mode)"},
    {"value": "sc-sm", "label": "SC (Single-Mode)"},
    {"value": "sc-mm", "label": "SC (Multi-Mode)"},
    {"value": "st-fiber", "label": "ST (Fiber)"},
    {"value": "fc-fiber", "label": "FC (Fiber)"},
    {"value": "mpo-fiber", "label": "MPO (Fiber)"},
    {"value": "mtrj-fiber", "label": "MTRJ (Fiber)"},
    {"value": "lc-apc", "label": "LC/APC"},
    {"value": "lc-upc", "label": "LC/UPC"},
    {"value": "sc-apc", "label": "SC/APC"},
    {"value": "sc-upc", "label": "SC/UPC"},
    {"value": "fiber-sdi", "label": "Fiber SDI"},
    {"value": "cwdm", "label": "CWDM"},
    {"value": "dwdm", "label": "DWDM"},
    {"value": "other-fiber", "label": "Other Fiber"},
]

# Control port types (GPIO, Serial, USB, etc.)
CONTROL_PORT_TYPE_CHOICES = [
    {"value": "gpio", "label": "GPIO"},
    {"value": "gpi", "label": "GPI"},
    {"value": "gpo", "label": "GPO"},
    {"value": "rs232", "label": "RS-232"},
    {"value": "rs422", "label": "RS-422"},
    {"value": "rs485", "label": "RS-485"},
    {"value": "serial", "label": "Serial (DB9/DB25)"},
    {"value": "usb-a", "label": "USB-A"},
    {"value": "usb-b", "label": "USB-B"},
    {"value": "usb-c", "label": "USB-C"},
    {"value": "usb-mini", "label": "USB Mini"},
    {"value": "usb-micro", "label": "USB Micro"},
    {"value": "midi", "label": "MIDI"},
    {"value": "dmx", "label": "DMX (XLR-5)"},
    {"value": "ember-plus", "label": "Ember+"},
    {"value": "nmos", "label": "NMOS (IS-04/IS-05)"},
    {"value": "other-control", "label": "Other Control"},
]

# Power port types
POWER_PORT_TYPE_CHOICES = [
    {"value": "iec-c13", "label": "IEC C13"},
    {"value": "iec-c14", "label": "IEC C14"},
    {"value": "iec-c19", "label": "IEC C19"},
    {"value": "iec-c20", "label": "IEC C20"},
    {"value": "powercon-20a", "label": "powerCON 20A"},
    {"value": "powercon-32a", "label": "powerCON 32A"},
    {"value": "powercon-true1", "label": "powerCON TRUE1"},
    {"value": "dc-barrel", "label": "DC Barrel"},
    {"value": "dc-12v", "label": "DC 12V"},
    {"value": "dc-24v", "label": "DC 24V"},
    {"value": "dc-48v", "label": "DC 48V"},
    {"value": "poe", "label": "PoE"},
    {"value": "poe-plus", "label": "PoE+"},
    {"value": "poe-plus-plus", "label": "PoE++"},
    {"value": "v-mount", "label": "V-Mount (Battery)"},
    {"value": "gold-mount", "label": "Gold Mount (Battery)"},
    {"value": "xlr-4-power", "label": "XLR 4-pin (Power)"},
    {"value": "lemo-power", "label": "LEMO (Power)"},
    {"value": "hirose-power", "label": "Hirose (Power)"},
    {"value": "other-power", "label": "Other Power"},
]

# Mapping from port type to signal kind for auto-classification
PORT_TYPE_TO_KIND: dict[str, str] = {}
for _entry in VIDEO_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "video"
for _entry in AUDIO_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "audio"
for _entry in SYNC_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "sync"
for _entry in COMMUNICATION_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "communication"
for _entry in IP_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "ip"
for _entry in FIBER_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "fiber"
for _entry in CONTROL_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "control"
for _entry in POWER_PORT_TYPE_CHOICES:
    PORT_TYPE_TO_KIND[_entry["value"]] = "power"

# Also map common AI-generated / display-label port types to a kind.
# NOTE: The SYNC_PORT_TYPE_CHOICES values (bnc-sync, genlock, blackburst, tri-level, etc.)
# are already mapped above via the for-loop. The entries below cover alternate spellings,
# display labels (with spaces/parens), and AI-generated variants.
PORT_TYPE_TO_KIND.update({
    "sdi": "video", "hdsdi": "video", "3gsdi": "video", "12gsdi": "video",
    "6gsdi": "video",
    "hdmi": "video", "displayport": "video", "vga": "video", "dvi": "video",
    "ndi": "video", "srt": "video",
    "xlr_analog": "audio", "xlr_aes": "audio", "madi": "audio",
    "dante": "audio", "aes67": "audio",
    "bnc": "video",  # BNC defaults to video in broadcast
    # Sync display labels and alternate spellings
    "black burst": "sync", "black-burst": "sync",
    "tri-level sync": "sync", "tri-level": "sync",
    "word clock": "sync",
    "gps (1pps)": "sync", "gps 1pps": "sync", "1pps": "sync",
    "ptp (ieee 1588)": "sync", "ieee 1588": "sync", "ieee1588": "sync",
    "ltc (timecode)": "sync", "vitc (timecode)": "sync",
    "10 mhz reference": "sync", "10 mhz": "sync", "10mhz reference": "sync",
    "other sync": "sync", "other-sync": "sync",
    "bnc (sync/bb)": "sync", "bnc sync": "sync",
    "ethernet": "ip", "rj45": "ip",
    "fiber": "fiber",
    "usb": "control", "serial": "control", "gpio": "control",
    "coax": "video",
    # NetBox rear/front port connector types → signal kind mapping
    "8p8c": "ip", "8p6c": "ip", "8p4c": "ip", "8p2c": "ip",
    "6p6c": "ip", "6p4c": "ip", "6p2c": "ip",
    "4p4c": "ip", "4p2c": "ip",
    "gg45": "ip", "tera-4p": "ip", "tera-2p": "ip", "tera-1p": "ip",
    "110-punch": "ip", "mrj21": "ip",
    "f": "video", "n": "video",
    "fc": "fiber", "lc": "fiber", "lc-pc": "fiber", "lc-upc": "fiber", "lc-apc": "fiber",
    "lsh": "fiber", "lsh-pc": "fiber", "lsh-upc": "fiber", "lsh-apc": "fiber",
    "mpo": "fiber", "mtrj": "fiber",
    "sc": "fiber", "sc-pc": "fiber", "sc-upc": "fiber", "sc-apc": "fiber",
    "st": "fiber", "cs": "fiber", "sn": "fiber",
    "sma-905": "fiber", "sma-906": "fiber",
    "urm-p2": "fiber", "urm-p4": "fiber", "urm-p8": "fiber",
    "splice": "fiber",
    # NetBox interface types → signal kind mapping
    "virtual": "ip", "bridge": "ip", "lag": "ip",
    "100base-tx": "ip", "1000base-t": "ip", "2.5gbase-t": "ip",
    "5gbase-t": "ip", "10gbase-t": "ip", "10gbase-cx4": "ip",
    "1000base-x-gbic": "ip", "1000base-x-sfp": "ip",
    "10gbase-x-sfpp": "ip", "10gbase-x-xfp": "ip",
    "10gbase-x-xenpak": "ip", "10gbase-x-x2": "ip",
    "25gbase-x-sfp28": "ip", "50gbase-x-sfp56": "ip",
    "40gbase-x-qsfpp": "ip", "50gbase-x-sfp28": "ip",
    "100gbase-x-cfp": "ip", "100gbase-x-cfp2": "ip",
    "100gbase-x-cfp4": "ip", "100gbase-x-cpak": "ip",
    "100gbase-x-qsfp28": "ip", "200gbase-x-cfp2": "ip",
    "200gbase-x-qsfp56": "ip", "400gbase-x-qsfpdd": "ip",
    "400gbase-x-osfp": "ip",
})


def infer_port_kind(port_type: str) -> str | None:
    """Infer signal kind from port type string.

    Tries exact lowercase match first, then tries with parens stripped,
    to handle display labels like 'GPS (1PPS)' or 'PTP (IEEE 1588)'.
    """
    if not port_type:
        return None
    normalized = port_type.lower().strip()
    result = PORT_TYPE_TO_KIND.get(normalized)
    if result:
        return result
    # Try without parenthetical content for display labels
    no_parens = normalized.replace("(", "").replace(")", "").strip()
    result = PORT_TYPE_TO_KIND.get(no_parens)
    if result:
        return result
    return None


CABLE_TYPE_CHOICES = [
    {"value": "cat3", "label": "CAT3"},
    {"value": "cat5", "label": "CAT5"},
    {"value": "cat5e", "label": "CAT5e"},
    {"value": "cat6", "label": "CAT6"},
    {"value": "cat6a", "label": "CAT6a"},
    {"value": "cat7", "label": "CAT7"},
    {"value": "cat7a", "label": "CAT7a"},
    {"value": "cat8", "label": "CAT8"},
    {"value": "dac-active", "label": "Direct Attach Copper (Active)"},
    {"value": "dac-passive", "label": "Direct Attach Copper (Passive)"},
    {"value": "coaxial", "label": "Coaxial"},
    {"value": "mmf", "label": "Multimode Fiber"},
    {"value": "mmf-om1", "label": "Multimode Fiber (OM1)"},
    {"value": "mmf-om2", "label": "Multimode Fiber (OM2)"},
    {"value": "mmf-om3", "label": "Multimode Fiber (OM3)"},
    {"value": "mmf-om4", "label": "Multimode Fiber (OM4)"},
    {"value": "mmf-om5", "label": "Multimode Fiber (OM5)"},
    {"value": "smf", "label": "Singlemode Fiber"},
    {"value": "smf-os1", "label": "Singlemode Fiber (OS1)"},
    {"value": "smf-os2", "label": "Singlemode Fiber (OS2)"},
    {"value": "aoc", "label": "Active Optical Cabling (AOC)"},
    {"value": "power", "label": "Power"},
    {"value": "sdi", "label": "SDI"},
    {"value": "hdmi", "label": "HDMI"},
    {"value": "displayport", "label": "DisplayPort"},
    {"value": "xlr-3", "label": "XLR (3-pin)"},
    {"value": "xlr-5", "label": "XLR (5-pin)"},
    {"value": "other", "label": "Other"},
]


ROLE_COLOR_CHOICES = [
    "9e9e9e", "607d8b", "795548", "f44336", "e91e63",
    "9c27b0", "673ab7", "3f51b5", "2196f3", "03a9f4",
    "00bcd4", "009688", "4caf50", "8bc34a", "cddc39",
    "ffeb3b", "ffc107", "ff9800", "ff5722", "000000",
]


@router.get("/choices")
def get_choices(
    user: User = Depends(get_current_user),
):
    """Get available port/cable type choices and role colors (NetBox-compatible)."""
    return {
        "interface_types": INTERFACE_TYPE_CHOICES,
        "rear_port_types": PORT_TYPE_CHOICES,
        "front_port_types": PORT_TYPE_CHOICES,
        "cable_types": CABLE_TYPE_CHOICES,
        "role_colors": ROLE_COLOR_CHOICES,
        # Signal-kind port type choices
        "port_kinds": PORT_KIND_CHOICES,
        "video_port_types": VIDEO_PORT_TYPE_CHOICES,
        "audio_port_types": AUDIO_PORT_TYPE_CHOICES,
        "sync_port_types": SYNC_PORT_TYPE_CHOICES,
        "communication_port_types": COMMUNICATION_PORT_TYPE_CHOICES,
        "ip_port_types": IP_PORT_TYPE_CHOICES,
        "fiber_port_types": FIBER_PORT_TYPE_CHOICES,
        "control_port_types": CONTROL_PORT_TYPE_CHOICES,
        "power_port_types": POWER_PORT_TYPE_CHOICES,
    }


# ==================
# Cables
# ==================

@router.get("/cables")
def list_cables(
    project_id: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List cables, optionally filtered by project."""
    return repo.list_cables(session, project_id=project_id)


@router.get("/cables/{cable_id}")
def get_cable(
    cable_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific cable."""
    cable = repo.get_cable(session, cable_id)
    if not cable:
        raise HTTPException(status_code=404, detail="Cable not found")
    return cable


@router.post("/cables")
def create_cable(
    body: CableCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new cable."""
    return repo.create_cable(session, **body.model_dump())


@router.patch("/cables/{cable_id}")
def update_cable(
    cable_id: int,
    body: CableUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing cable."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    cable = repo.update_cable(session, cable_id, **update_data)
    if not cable:
        raise HTTPException(status_code=404, detail="Cable not found")
    return cable


@router.post("/cables/reresolve")
def reresolve_cables(
    project_id: str = Query(...),
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Re-resolve cables with termination_id=0 after device registration."""
    try:
        from ..projects import reresolve_unresolved_cables
        reresolve_unresolved_cables(project_id)
    except Exception as exc:
        logger.warning("reresolve_cables failed: %s", exc)
    return {"ok": True}


@router.delete("/cables/{cable_id}")
def delete_cable(
    cable_id: int,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a cable."""
    if not repo.delete_cable(session, cable_id):
        raise HTTPException(status_code=404, detail="Cable not found")
    return {"ok": True}


# ==================
# Device Snapshots
# ==================


class SnapshotCreate(BaseModel):
    name: str
    device_type_id: int
    data: dict  # { w, h, ports, portSeparators, comments }
    description: Optional[str] = None


class SnapshotUpdate(BaseModel):
    name: Optional[str] = None
    data: Optional[dict] = None
    description: Optional[str] = None


@router.get("/snapshots")
def list_snapshots(
    device_type_id: Optional[int] = Query(None),
    session: Session = Depends(get_session),
    repo: "SotDbRepository" = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List device snapshots, optionally filtered by device type."""
    return repo.list_snapshots(session, device_type_id=device_type_id)


@router.get("/snapshots/{snapshot_id}")
def get_snapshot(
    snapshot_id: int,
    session: Session = Depends(get_session),
    repo: "SotDbRepository" = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Get a specific device snapshot."""
    snap = repo.get_snapshot(session, snapshot_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return snap


@router.post("/snapshots")
def create_snapshot(
    body: SnapshotCreate,
    session: Session = Depends(get_session),
    repo: "SotDbRepository" = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a new device snapshot."""
    try:
        return repo.create_snapshot(session, **body.model_dump())
    except IntegrityError:
        raise HTTPException(status_code=409, detail="Snapshot creation failed (integrity error)")


@router.patch("/snapshots/{snapshot_id}")
def update_snapshot(
    snapshot_id: int,
    body: SnapshotUpdate,
    session: Session = Depends(get_session),
    repo: "SotDbRepository" = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device snapshot."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    snap = repo.update_snapshot(session, snapshot_id, **update_data)
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return snap


@router.delete("/snapshots/{snapshot_id}")
def delete_snapshot(
    snapshot_id: int,
    session: Session = Depends(get_session),
    repo: "SotDbRepository" = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Delete a device snapshot."""
    result = repo.delete_snapshot(session, snapshot_id)
    if not result:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return {"ok": True}


# ==================
# Network Switch Designations
# ==================


class NetworkSwitchCreate(BaseModel):
    deviceId: str
    projectId: str = "default"


class NetworkSwitchUpdate(BaseModel):
    management_ip: Optional[str] = None
    gateway: Optional[str] = None
    subnet: Optional[str] = None
    hostname: Optional[str] = None
    loopback_ip: Optional[str] = None
    status: Optional[str] = None


# In-memory storage for network switches (when DB is not enabled)
_network_switches_store: dict = {}


@router.post("/network-switches")
def designate_network_switch(
    body: NetworkSwitchCreate,
    session: Session = Depends(get_session) if USE_DB else None,
    user: User = Depends(get_current_user),
):
    """
    Designate a device as a network switch in SoT-DB.

    Payload:
    {
      "deviceId": "device-123",
      "projectId": "project-456"
    }
    """
    device_id = body.deviceId
    project_id = body.projectId

    if not device_id:
        raise HTTPException(status_code=400, detail="deviceId is required")

    if USE_DB and session:
        from sqlalchemy import text

        try:
            # Check if already designated
            existing = session.execute(
                text("""
                    SELECT id FROM network_switches
                    WHERE device_id = :device_id AND project_id = :project_id
                """),
                {"device_id": device_id, "project_id": project_id}
            ).first()

            if existing:
                return {"message": "Device already designated as network switch", "device_id": device_id}

            # Insert designation
            session.execute(
                text("""
                    INSERT INTO network_switches (device_id, project_id, status, vlan_count, ports_configured, total_ports, created_at, updated_at)
                    VALUES (:device_id, :project_id, 'pending', 0, 0, 0, NOW(), NOW())
                """),
                {"device_id": device_id, "project_id": project_id}
            )
            session.commit()

            return {"message": "Device designated as network switch", "device_id": device_id}

        except Exception as exc:
            session.rollback()
            logger.error("Failed to designate network switch", exc_info=exc)
            raise HTTPException(status_code=500, detail=str(exc))
    else:
        # In-memory storage fallback
        key = f"{project_id}:{device_id}"
        if key in _network_switches_store:
            return {"message": "Device already designated as network switch", "device_id": device_id}

        _network_switches_store[key] = {
            "id": len(_network_switches_store) + 1,
            "device_id": device_id,
            "project_id": project_id,
            "status": "pending",
            "management_ip": None,
            "gateway": None,
            "subnet": None,
            "hostname": None,
            "vlan_count": 0,
            "ports_configured": 0,
            "total_ports": 0,
        }
        return {"message": "Device designated as network switch", "device_id": device_id}


@router.get("/network-switches")
def list_network_switches(
    project_id: str = Query(default=None),
    session: Session = Depends(get_session) if USE_DB else None,
    user: User = Depends(get_current_user),
):
    """
    Get all network switch designations, optionally filtered by project.
    """
    if USE_DB and session:
        from sqlalchemy import text

        try:
            if project_id:
                rows = session.execute(
                    text("""
                        SELECT
                            ns.*,
                            d.name as device_name,
                            dr.name as device_role
                        FROM network_switches ns
                        LEFT JOIN sot_devices d ON ns.device_id = CAST(d.id AS VARCHAR)
                        LEFT JOIN sot_device_roles dr ON d.role_id = dr.id
                        WHERE ns.project_id = :project_id
                        ORDER BY ns.created_at DESC
                    """),
                    {"project_id": project_id}
                ).fetchall()
            else:
                rows = session.execute(
                    text("""
                        SELECT
                            ns.*,
                            d.name as device_name,
                            dr.name as device_role
                        FROM network_switches ns
                        LEFT JOIN sot_devices d ON ns.device_id = CAST(d.id AS VARCHAR)
                        LEFT JOIN sot_device_roles dr ON d.role_id = dr.id
                        ORDER BY ns.created_at DESC
                    """)
                ).fetchall()

            switches = [dict(row._mapping) for row in rows]
            return {"switches": switches}

        except Exception as exc:
            logger.error("Failed to list network switches", exc_info=exc)
            return {"switches": []}
    else:
        # In-memory storage fallback
        switches = list(_network_switches_store.values())
        if project_id:
            switches = [s for s in switches if s.get("project_id") == project_id]
        return {"switches": switches}


@router.get("/network-switches/{device_id}")
def get_network_switch(
    device_id: str,
    session: Session = Depends(get_session) if USE_DB else None,
    user: User = Depends(get_current_user),
):
    """
    Get a specific network switch designation by device ID.
    """
    if USE_DB and session:
        from sqlalchemy import text

        try:
            row = session.execute(
                text("""
                    SELECT
                        ns.*,
                        d.name as device_name,
                        dr.name as device_role
                    FROM network_switches ns
                    LEFT JOIN sot_devices d ON ns.device_id = CAST(d.id AS VARCHAR)
                    LEFT JOIN sot_device_roles dr ON d.role_id = dr.id
                    WHERE ns.device_id = :device_id
                """),
                {"device_id": device_id}
            ).first()

            if not row:
                raise HTTPException(status_code=404, detail="Network switch not found")

            return dict(row._mapping)

        except HTTPException:
            raise
        except Exception as exc:
            logger.error("Failed to get network switch", exc_info=exc)
            raise HTTPException(status_code=500, detail=str(exc))
    else:
        # In-memory storage fallback
        for key, switch in _network_switches_store.items():
            if switch.get("device_id") == device_id:
                return switch
        raise HTTPException(status_code=404, detail="Network switch not found")


@router.patch("/network-switches/{device_id}")
def update_network_switch(
    device_id: str,
    body: NetworkSwitchUpdate,
    session: Session = Depends(get_session) if USE_DB else None,
    user: User = Depends(get_current_user),
):
    """
    Update a network switch designation.
    """
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}

    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    if USE_DB and session:
        from sqlalchemy import text

        try:
            # Build SET clause dynamically
            set_clauses = [f"{k} = :{k}" for k in update_data.keys()]
            set_clauses.append("updated_at = NOW()")
            set_sql = ", ".join(set_clauses)

            update_data["device_id"] = device_id

            result = session.execute(
                text(f"""
                    UPDATE network_switches
                    SET {set_sql}
                    WHERE device_id = :device_id
                    RETURNING *
                """),
                update_data
            ).first()

            if not result:
                raise HTTPException(status_code=404, detail="Network switch not found")

            session.commit()
            return dict(result._mapping)

        except HTTPException:
            raise
        except Exception as exc:
            session.rollback()
            logger.error("Failed to update network switch", exc_info=exc)
            raise HTTPException(status_code=500, detail=str(exc))
    else:
        # In-memory storage fallback
        for key, switch in _network_switches_store.items():
            if switch.get("device_id") == device_id:
                switch.update(update_data)
                return switch
        raise HTTPException(status_code=404, detail="Network switch not found")


@router.delete("/network-switches/{device_id}")
def remove_network_switch(
    device_id: str,
    session: Session = Depends(get_session) if USE_DB else None,
    user: User = Depends(get_current_user),
):
    """
    Remove network switch designation.
    """
    if USE_DB and session:
        from sqlalchemy import text

        try:
            result = session.execute(
                text("DELETE FROM network_switches WHERE device_id = :device_id RETURNING id"),
                {"device_id": device_id}
            ).first()

            if not result:
                raise HTTPException(status_code=404, detail="Network switch not found")

            session.commit()
            return {"message": "Network switch designation removed", "device_id": device_id}

        except HTTPException:
            raise
        except Exception as exc:
            session.rollback()
            logger.error("Failed to remove network switch", exc_info=exc)
            raise HTTPException(status_code=500, detail=str(exc))
    else:
        # In-memory storage fallback
        key_to_remove = None
        for key, switch in _network_switches_store.items():
            if switch.get("device_id") == device_id:
                key_to_remove = key
                break

        if key_to_remove:
            del _network_switches_store[key_to_remove]
            return {"message": "Network switch designation removed", "device_id": device_id}
        else:
            raise HTTPException(status_code=404, detail="Network switch not found")


# ==================
# Excel Import
# ==================

from fastapi import File, UploadFile


@router.post("/import/parse-excel")
async def parse_excel_upload(
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
):
    """
    Parse an uploaded equipment proposal Excel file.
    Returns structured product data for preview before AI-assisted import.
    """
    from .excel_import import parse_equipment_excel

    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Only .xlsx / .xls files are supported")

    contents = await file.read()
    if len(contents) > 20 * 1024 * 1024:  # 20MB limit
        raise HTTPException(status_code=400, detail="File too large (max 20MB)")

    result = parse_equipment_excel(contents, sheet_name)
    return result.model_dump()


@router.post("/import/parse-excel-manual")
async def parse_excel_manual_upload(
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
):
    """Parse Excel for manual equipment registration — returns aggregated unique items."""
    from .excel_import_manual import parse_equipment_excel_manual

    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Only .xlsx / .xls files are supported")

    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large (max 20MB)")

    result = parse_equipment_excel_manual(content, sheet_name)
    if not result.ok:
        raise HTTPException(status_code=400, detail=result.errors[0] if result.errors else "Parse failed")
    return result.model_dump()


async def _web_search_product(
    client: "httpx.AsyncClient",
    query: str,
    brave_key: str | None = None,
) -> str:
    """Search the web for a broadcast product and return relevant snippets.

    Uses Brave Search API if a key is available, otherwise falls back to
    DuckDuckGo Lite HTML search (no API key required).
    """
    import re as _re

    if not query or len(query.strip()) < 3:
        return ""

    try:
        if brave_key:
            resp = await client.get(
                "https://api.search.brave.com/res/v1/web/search",
                params={"q": query, "count": 3},
                headers={
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip",
                    "X-Subscription-Token": brave_key,
                },
                timeout=10.0,
            )
            if resp.status_code == 200:
                data = resp.json()
                snippets = []
                for r in (data.get("web", {}).get("results") or [])[:3]:
                    title = r.get("title", "")
                    desc = r.get("description", "")
                    if title or desc:
                        snippets.append(f"{title}: {desc}")
                return " | ".join(snippets)

        # Fallback: DuckDuckGo Lite HTML search
        resp = await client.post(
            "https://lite.duckduckgo.com/lite/",
            data={"q": query},
            headers={"User-Agent": "Mozilla/5.0 (compatible; Leonardo/1.0)"},
            timeout=10.0,
        )
        if resp.status_code == 200:
            text = resp.text
            snippets = []
            # DuckDuckGo Lite puts results in <td> with class "result-snippet"
            for match in _re.finditer(
                r'class="result-snippet"[^>]*>(.*?)</td>', text, _re.DOTALL
            ):
                snippet = _re.sub(r"<[^>]+>", "", match.group(1)).strip()
                if snippet and len(snippet) > 20:
                    snippets.append(snippet)
                if len(snippets) >= 3:
                    break
            return " | ".join(snippets)
    except Exception as exc:
        logger.debug("Web search failed for %r: %s", query, exc)

    return ""


async def _batch_web_search(
    products: list[dict],
    brave_key: str | None = None,
) -> dict[str, str]:
    """Search the web for each unique model/manufacturer combination.

    Returns a dict mapping "model_code" → search result snippets.
    Deduplicates queries to avoid redundant searches.
    """
    import asyncio

    unique_queries: dict[str, str] = {}  # model_code → search query
    for p in products:
        model_code = p.get("model_code", "").strip()
        if not model_code or model_code in unique_queries:
            continue
        manufacturer = p.get("manufacturer") or p.get("supplier") or ""
        model = p.get("model") or model_code
        description = p.get("description") or ""
        # Build a search query from available fields
        query_parts = []
        if manufacturer:
            query_parts.append(manufacturer)
        if model and model != model_code:
            query_parts.append(model)
        else:
            query_parts.append(model_code)
        # Add "broadcast" to help focus results
        query_parts.append("broadcast specifications")
        unique_queries[model_code] = " ".join(query_parts)

    if not unique_queries:
        return {}

    results: dict[str, str] = {}
    # Limit concurrency to avoid being rate-limited
    sem = asyncio.Semaphore(5)

    async def _search_one(client: "httpx.AsyncClient", mc: str, q: str):
        async with sem:
            result = await _web_search_product(client, q, brave_key)
            results[mc] = result

    async with httpx.AsyncClient() as client:
        tasks = [
            _search_one(client, mc, q) for mc, q in unique_queries.items()
        ]
        await asyncio.gather(*tasks, return_exceptions=True)

    return results


@router.post("/import/ai-enrich")
async def ai_enrich_products(
    body: dict,
    user: User = Depends(get_current_user),
):
    """
    Send parsed product rows to AI (OpenAI/Anthropic) to enrich with:
    - Device role classification
    - Port/interface specifications
    - U height estimation
    - Corrected manufacturer names

    First performs web searches for each unique product to gather real-world
    specifications, then sends the combined data to AI for classification.

    Uses Server-Sent Events (SSE) streaming to avoid gateway timeouts
    on large imports. Each batch of products is streamed as it completes.

    Expects: { "products": [...ExcelProductRow], "site_id": int }
    Streams: SSE events with batch results, then a final summary event.
    """
    import json as _json

    import httpx

    products = body.get("products", [])
    if not products:
        raise HTTPException(status_code=400, detail="No products to enrich")

    # Process all products in batches to avoid token overflow
    MAX_BATCH = 30

    system_prompt = """You are a broadcast systems engineer. You receive a list of broadcast/AV equipment from a supplier proposal. Each item has a product code, model name, description, quantity, and a "supplier" name (which may be the actual manufacturer OR a reseller/distributor).

CRITICAL RULES:
- You will receive WEB SEARCH RESULTS for each product. Base your answers PRIMARILY on the web search data.
- If web search returned no results and you cannot identify the EXACT product from the product code and model name, set "is_device" to false with "skip_reason" = "unrecognized_product".
- Do NOT guess or predict. Do NOT fabricate specifications. Only classify a product as a device if you can identify it with certainty from the provided data (product code, model, description, or web search results).
- If you are unsure about the role, ports, or manufacturer, set "is_device" to false with "skip_reason" = "insufficient_data".
- NEVER invent port specifications from memory. Only provide ports if you have concrete data from the product description or web search results.

## JOB 1: Classify DEVICE vs NON-DEVICE

DEVICES have active engineering logic — they process, convert, route, switch, generate, encode, decode, display, or handle signals. They have inputs, outputs, or both.

NON-DEVICES must be EXCLUDED (set is_device=false):
- Software/feature/option licenses ("Software License enabling...", "Perpetual UHD option", "License;...")
- Cables, adapters, connectors, SFP modules
- Training, maintenance, service contracts, warranties ("hiData", "hiTrainingDay")
- Batteries, chargers, spare parts
- Rack mount kits, shelves, blanking panels, screws ("KPU-SHELF", "2RU Shelf")
- Mounting hardware, brackets, arms, stands, tripods
- Cases, bags, covers
- Storage media (SSD modules, memory cards — "PAK2000-X4", "SSD Module")
- Power adapters/cables ("20W USB-C Power Adapter", "C13PWREU")
- Docking stations ("PAK-DOCK-PRO")
- CAN-USB adapters, remote maintenance dongles
- Software-only base licenses ("hiBase", "hiGlue")
- iPads, tablets, consumer electronics used as accessories
- Hydraulic components, vehicle parts, cleaning supplies
- ANY product you cannot positively identify as a real broadcast/AV device

## JOB 2: Determine REAL manufacturer

Use the web search results to confirm the actual manufacturer. The "Supplier" column often lists a distributor, NOT the manufacturer.
- "UAB ACC Distribution" selling "KA7170" or "KN1116VA" → actual manufacturer is "ATEN"
- "UAB iDeal LT" selling "MC9W4HC/A" or Apple products → "Apple"
- "Thomann GmbH" selling "LIVE 12 INTRO" → "Ableton"
- "Vocas Sales & Services" selling "V150MICRO" → "BeBob" or determine from model
- "Broadcast Solutions Produkte und Service GmbH" selling "KVM-IP-Rx-P" → determine actual OEM
- If the supplier IS the manufacturer (e.g., "AJA VIDEO SYSTEMS INC", "Grass Valley Nederland BV", "Sony Europe B.V."), normalize the name: "AJA VIDEO SYSTEMS INC" → "AJA Video Systems", "Grass Valley Nederland BV" → "Grass Valley", "Sony Europe B.V." → "Sony", "RIEDEL Communications GmbH Co KG" → "Riedel Communications", "ROSS VIDEO LIMITED" → "Ross Video", "Blackmagic Design Limited NL" → "Blackmagic Design", "EVS Broadcast Equipment S.A." → "EVS", "LYNX Technik AG." → "Lynx Technik", "Lawo AG" → "Lawo", "Cobalt Digital Inc." → "Cobalt Digital", "Wohler Technologies Inc." → "Wohler", "DirectOut GmbH" → "DirectOut", "TELESTREAM" → "Telestream"
- If you cannot determine the real manufacturer from web search or product data, keep the supplier name as-is.

## JOB 3: For each DEVICE, provide specifications

For each item, respond with a JSON object:

1. "is_device" — boolean. MUST be false if you cannot positively identify the product.
2. "skip_reason" — string or null. Use "unrecognized_product" if you don't know what this is. Use descriptive reasons for non-devices: "software license", "cable", "rack shelf", "storage media", "power adapter", "tablet accessory", "insufficient_data", etc.
3. "confidence" — one of "high", "medium", "low". "high" = you found this exact product in web search results or know it with certainty. "medium" = you can identify the product family but not exact specs. "low" = you are guessing. Items with "low" confidence should have is_device=false.
4. "manufacturer" — the REAL manufacturer name, normalized and clean. Only set if you are certain.
5. "role" — one of: camera, switcher, router, monitor, recorder, encoder, decoder, embedder, deembedder, distribution_amp, ccu, multiviewer, sync, framesync, converter, patch_panel, power_supply, server, network_switch, audio_mixer, intercom, test_generator, media_player, graphics, tally, antenna, transmitter, receiver, control_panel, frame, processor, other. Use "other" if uncertain.
6. "name_prefix" — broadcast device naming prefix: CAM, SWR, RTR, MON, MVW, REC, ENC, DEC, DEMB, EMB, DA, FS, CCU, SYNC, ICP, ICM, SRV, NSW, MIX, TSG, CNV, PP, GFX, PSU, FRM, PRC, CPNL, MPL, TX, RX, TLY, ANT, DEV
7. "u_height" — integer, use description or web search clues ("1RU"=1, "2RU"=2, "8RU"=8, 0 for non-rack items). Default to 1 only if you have evidence it's rack-mounted.
8. "ports" — array of ports for this device (max 12). ONLY include ports you can confirm from web search results or product description. Do NOT guess ports. If you have no port data, return an empty array []. Each port: {"name": "SDI Out 1", "type": "12gsdi", "kind": "video", "direction": "output"}.

   IMPORTANT: Use ONLY these signal-kind based port classifications. Do NOT use old-style Interface/Rear/Front port categories.

   Port types MUST use one of these "kind" values and corresponding "type" values:
   - "video" kind: sdi, hdsdi, 3gsdi, 6gsdi, 12gsdi, 24gsdi, hdmi, hdmi-2.0, hdmi-2.1, displayport, dvi, vga, component, composite, s-video, bnc-video, ndi, ndi-hx, srt, st2110-video, other-video
   - "audio" kind: xlr-analog, xlr-3-analog, xlr-5-analog, xlr-aes, xlr-3-aes, trs, ts, mini-trs, rca, bnc-aes, toslink, madi, madi-bnc, madi-fiber, dante, aes67, ravenna, st2110-audio, speakon, other-audio
   - "sync" kind: bnc-sync, genlock, blackburst, tri-level, wordclock, ptp, ltc, vitc, 10mhz, gps, ntp, other-sync
   - "communication" kind: intercom-2wire, intercom-4wire, intercom-digital, partyline, ifb, tally, tsl-umd, xlr-intercom, rj45-intercom, other-comm
   - "ip" kind: 100base-tx, 1000base-t, 2.5gbase-t, 5gbase-t, 10gbase-t, 25gbase-t, rj45, sfp-1g, sfp-plus-10g, sfp28-25g, qsfp-plus-40g, qsfp28-100g, st2110, other-ip
   - "fiber" kind: lc-sm, lc-mm, sc-sm, sc-mm, st-fiber, fc-fiber, mpo-fiber, mtrj-fiber, lc-apc, lc-upc, sc-apc, sc-upc, fiber-sdi, cwdm, dwdm, other-fiber
   - "control" kind: gpio, gpi, gpo, rs232, rs422, rs485, serial, usb-a, usb-b, usb-c, usb-mini, usb-micro, midi, dmx, ember-plus, nmos, other-control
   - "power" kind: iec-c13, iec-c14, iec-c19, iec-c20, powercon-20a, powercon-32a, powercon-true1, dc-barrel, dc-12v, dc-24v, dc-48v, poe, poe-plus, poe-plus-plus, v-mount, gold-mount, xlr-4-power, lemo-power, hirose-power, other-power

   Directions: input, output, bidirectional

9. "is_full_depth" — boolean
10. "description_enriched" — clean 1-line English description. Use web search data if available. If unknown, use the original description as-is.

Respond ONLY with a JSON array matching input order (0-indexed). No prose, no markdown fences."""

    # Try OpenAI first, fall back to Anthropic
    api_key = os.getenv("OPENAI_API_KEY", "")
    anthropic_key = os.getenv("ANTHROPIC_API_KEY", "")
    brave_key = os.getenv("BRAVE_SEARCH_API_KEY", "") or None

    if not (api_key and api_key.startswith("sk-")) and not anthropic_key:
        raise HTTPException(
            status_code=503,
            detail="No AI API key configured (set OPENAI_API_KEY or ANTHROPIC_API_KEY)",
        )

    total_batches = (len(products) + MAX_BATCH - 1) // MAX_BATCH

    async def _enrich_stream():
        """SSE generator: streams batch results as they complete."""
        # Send initial progress event
        yield f"data: {_json.dumps({'type': 'start', 'total_batches': total_batches, 'total_products': len(products)})}\n\n"

        # Phase 1: Web search for all products to gather real specifications
        logger.info("Starting web search for %d products", len(products))
        web_results: dict[str, str] = {}
        try:
            web_results = await _batch_web_search(products, brave_key)
            searched = sum(1 for v in web_results.values() if v)
            logger.info("Web search complete: %d/%d products had results", searched, len(web_results))
        except Exception as ws_exc:
            logger.warning("Web search phase failed (continuing without): %s", ws_exc)

        yield f"data: {_json.dumps({'type': 'search_done', 'searched': len(web_results), 'with_results': sum(1 for v in web_results.values() if v)})}\n\n"

        enriched = []
        batch_errors = []

        # Phase 2: AI enrichment with web search context
        async with httpx.AsyncClient(timeout=120.0) as client:
            for batch_idx, batch_start in enumerate(range(0, len(products), MAX_BATCH)):
                batch = products[batch_start : batch_start + MAX_BATCH]

                # Build the AI prompt for this batch, including web search results
                product_lines = []
                for i, p in enumerate(batch):
                    model_code = p.get("model_code", "?")
                    web_info = web_results.get(model_code.strip(), "")
                    line = (
                        f"{i+1}. Product Code: {model_code} | "
                        f"Model: {p.get('model') or p.get('model_code','?')} | "
                        f"Description: {p.get('description') or p.get('description_en') or '?'} | "
                        f"Qty: {p.get('quantity', 1)} | "
                        f"Supplier: {p.get('manufacturer') or p.get('supplier') or '?'}"
                    )
                    if web_info:
                        line += f" | Web Search Results: {web_info[:500]}"
                    else:
                        line += " | Web Search Results: NONE FOUND"
                    product_lines.append(line)
                user_prompt = "Equipment list:\n" + "\n".join(product_lines)

                batch_enriched = []
                try:
                    if api_key and api_key.startswith("sk-"):
                        resp = await client.post(
                            "https://api.openai.com/v1/chat/completions",
                            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                            json={
                                "model": "gpt-4o",
                                "temperature": 0.1,
                                "messages": [
                                    {"role": "system", "content": system_prompt},
                                    {"role": "user", "content": user_prompt},
                                ],
                            },
                        )
                        resp.raise_for_status()
                        content = resp.json()["choices"][0]["message"]["content"]
                    else:
                        resp = await client.post(
                            "https://api.anthropic.com/v1/messages",
                            headers={
                                "x-api-key": anthropic_key,
                                "anthropic-version": "2023-06-01",
                                "Content-Type": "application/json",
                            },
                            json={
                                "model": "claude-sonnet-4-20250514",
                                "max_tokens": 4096,
                                "temperature": 0.1,
                                "system": system_prompt,
                                "messages": [{"role": "user", "content": user_prompt}],
                            },
                        )
                        resp.raise_for_status()
                        content = resp.json()["content"][0]["text"]

                    # Parse AI response — strip markdown fences if present
                    content = content.strip()
                    if content.startswith("```"):
                        content = content.split("\n", 1)[1] if "\n" in content else content[3:]
                    if content.endswith("```"):
                        content = content[:-3]
                    content = content.strip()

                    ai_results = _json.loads(content)
                    if not isinstance(ai_results, list):
                        ai_results = [ai_results]

                    # Merge AI enrichment back into product data
                    for idx, product in enumerate(batch):
                        merged = {**product}
                        if idx < len(ai_results) and isinstance(ai_results[idx], dict):
                            ai = ai_results[idx]
                            confidence = ai.get("confidence", "low")

                            # Filter out low-confidence predictions — do NOT create devices
                            # when AI is just guessing
                            if confidence == "low" and ai.get("is_device", False):
                                logger.info(
                                    "Demoting low-confidence device %s to non-device",
                                    product.get("model_code", "?"),
                                )
                                ai["is_device"] = False
                                ai["skip_reason"] = ai.get("skip_reason") or "low_confidence"

                            merged["ai_confidence"] = confidence
                            merged["ai_role"] = ai.get("role", "other")
                            merged["ai_u_height"] = ai.get("u_height", 1)
                            merged["ai_ports"] = ai.get("ports", [])
                            merged["ai_manufacturer"] = ai.get(
                                "manufacturer", product.get("manufacturer", "Unknown")
                            )
                            merged["ai_name_prefix"] = ai.get("name_prefix", "DEV")
                            merged["ai_is_full_depth"] = ai.get("is_full_depth", False)
                            merged["ai_description"] = ai.get(
                                "description_enriched", product.get("description")
                            )
                            merged["is_device"] = ai.get("is_device", False)
                            merged["skip_reason"] = ai.get("skip_reason")
                        else:
                            merged["ai_confidence"] = "low"
                            merged["ai_role"] = "other"
                            merged["ai_u_height"] = 1
                            merged["ai_ports"] = []
                            merged["ai_manufacturer"] = product.get("manufacturer", "Unknown")
                            merged["ai_name_prefix"] = "DEV"
                            merged["ai_is_full_depth"] = False
                            merged["ai_description"] = product.get("description")
                            merged["is_device"] = False
                            merged["skip_reason"] = "ai_no_response"
                        batch_enriched.append(merged)

                except (httpx.HTTPStatusError, _json.JSONDecodeError) as exc:
                    logger.error("AI batch %d-%d error: %s", batch_start, batch_start + len(batch), exc)
                    batch_errors.append(f"Batch {batch_start+1}-{batch_start+len(batch)}: {exc}")
                    # Return products from this batch without enrichment rather than failing
                    # Default to is_device=False so we don't create unknown devices
                    for product in batch:
                        batch_enriched.append({
                            **product,
                            "ai_confidence": "low",
                            "ai_role": "other",
                            "ai_u_height": 1,
                            "ai_ports": [],
                            "ai_manufacturer": product.get("manufacturer", "Unknown"),
                            "ai_name_prefix": "DEV",
                            "ai_is_full_depth": False,
                            "ai_description": product.get("description"),
                            "is_device": False,
                            "skip_reason": "ai_error",
                        })

                enriched.extend(batch_enriched)

                # Stream this batch's results to the client
                yield f"data: {_json.dumps({'type': 'batch', 'batch': batch_idx + 1, 'total_batches': total_batches, 'products': batch_enriched})}\n\n"

        # Final summary event
        yield f"data: {_json.dumps({'type': 'done', 'total': len(enriched), 'batch_errors': batch_errors})}\n\n"

    return StreamingResponse(
        _enrich_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # Tell nginx to disable buffering
        },
    )


@router.post("/import/commit")
def commit_import(
    body: dict,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """
    Commit AI-enriched products into SoT-DB.

    For each product:
    1. Find-or-create Manufacturer
    2. Find-or-create DeviceRole
    3. Find-or-create DeviceType (with interface templates from AI ports)
    4. Optionally create Device instance if site_id is provided

    Expects: { "products": [...enriched products], "site_id": int | null, "create_devices": bool }
    Returns: { "created": { ... }, "errors": [...] }
    """
    import re as _re

    products = body.get("products", [])
    site_id = body.get("site_id")
    create_devices = body.get("create_devices", False)
    netbox_synced = body.get("netbox_synced", False)

    if not products:
        raise HTTPException(status_code=400, detail="No products to commit")

    stats = {"manufacturers": 0, "roles": 0, "device_types": 0, "devices": 0}
    errors: list[str] = []

    # Caches to avoid duplicate lookups within this batch
    mfr_cache: dict[str, int] = {}
    role_cache: dict[str, int] = {}
    dt_cache: dict[str, int] = {}

    # Build set of existing part_numbers for duplicate detection
    existing_part_numbers: set[str] = set()
    try:
        all_dts = repo.list_device_types(session)
        for dt in all_dts:
            pn = dt.get("part_number")
            if pn:
                existing_part_numbers.add(pn.strip().lower())
    except Exception:
        logger.warning("Could not pre-load existing device types for dedup check")

    skipped_existing: list[str] = []
    name_counters: dict[str, int] = {}

    # Pre-load existing device name counters to continue numbering
    if create_devices and site_id:
        try:
            existing_devices = repo.list_devices(session, site_id=site_id)
            for dev in existing_devices:
                dev_name = dev.get("name", "")
                match = _re.match(r'^([A-Z]+)\.(\d+)$', dev_name)
                if match:
                    prefix = match.group(1)
                    num = int(match.group(2))
                    name_counters[prefix] = max(name_counters.get(prefix, 0), num)
        except Exception:
            logger.warning("Could not pre-load device names for counter init")

    # Pre-load existing manufacturers and roles for matching
    all_manufacturers = repo.list_manufacturers(session)
    for m in all_manufacturers:
        mfr_cache[m["name"].lower().strip()] = m["id"]

    all_roles = repo.list_device_roles(session)
    for r in all_roles:
        role_cache[r["name"].lower().strip()] = r["id"]
        # Also cache by slug for default role matching
        role_cache[r["slug"]] = r["id"]

    for idx, product in enumerate(products):
        # Use a savepoint per product so that a single failure (e.g. duplicate
        # slug UniqueViolation) does not invalidate the entire transaction and
        # cascade errors to all subsequent products.
        sp = session.begin_nested()
        try:
            # Check model code uniqueness — skip if already in SoT-DB
            model_code = product.get("model_code", "").strip()
            if model_code and model_code.lower() in existing_part_numbers:
                skipped_existing.append(model_code)
                sp.commit()
                continue

            manufacturer_name = (
                product.get("ai_manufacturer")
                or product.get("ai_manufacturer_normalized")
                or product.get("manufacturer")
                or "Unknown"
            )
            role_name = product.get("ai_role") or "other"
            u_height = product.get("ai_u_height", 1) or 1
            ai_ports = product.get("ai_ports") or []
            is_full_depth = product.get("ai_is_full_depth", False)
            description = product.get("ai_description") or product.get("description") or ""
            quantity = product.get("quantity", 1) or 1

            # 1. Find-or-create Manufacturer
            mfr_key = manufacturer_name.lower().strip()
            if mfr_key not in mfr_cache:
                created_mfr = repo.create_manufacturer(session, name=manufacturer_name)
                mfr_cache[mfr_key] = created_mfr["id"]
                stats["manufacturers"] += 1
            mfr_id = mfr_cache[mfr_key]

            # 2. Find-or-create DeviceRole
            # First try to match a default role by mapping AI role names to
            # default role slugs.  Fall back to creating a custom role.
            role_key = role_name.lower().strip()
            if role_key not in role_cache:
                # Map common AI role names → default role slugs
                _AI_ROLE_TO_DEFAULT_SLUG: dict[str, str] = {
                    "camera": "camera",
                    "ccu": "camera-control-unit",
                    "switcher": "vision-mixer",
                    "router": "router",
                    "network_switch": "network-switch",
                    "patch_panel": "patch-panel",
                    "embedder": "embedder",
                    "deembedder": "de-embedder",
                    "converter": "converter",
                    "decoder": "decoder",
                    "monitor": "monitor",
                    "power_supply": "power-supply",
                    "server": "server",
                    "receiver": "receiver",
                    "transmitter": "transmitter",
                    "frame": "frame",
                    "antenna": "antenna",
                    "distribution_amp": "distribution-amplifier",
                    "sync": "synchro-generator",
                    "control_panel": "panel",
                }
                default_slug = _AI_ROLE_TO_DEFAULT_SLUG.get(role_key)
                if default_slug and default_slug in role_cache:
                    role_cache[role_key] = role_cache[default_slug]
                elif default_slug:
                    # Try DB lookup by slug
                    default_role = repo.get_device_role_by_slug(session, default_slug)
                    if default_role:
                        role_cache[role_key] = default_role["id"]
                        role_cache[default_slug] = default_role["id"]
                    else:
                        role_color = ROLE_COLOR_MAP.get(role_name, "9e9e9e")
                        created_role = repo.create_device_role(
                            session, name=role_name, color=role_color
                        )
                        role_cache[role_key] = created_role["id"]
                        stats["roles"] += 1
                else:
                    role_color = ROLE_COLOR_MAP.get(role_name, "9e9e9e")
                    created_role = repo.create_device_role(
                        session, name=role_name, color=role_color
                    )
                    role_cache[role_key] = created_role["id"]
                    stats["roles"] += 1
            role_id = role_cache[role_key]

            # 3. Find-or-create DeviceType
            model_name = product.get("model") or product.get("model_code") or "Unknown"
            dt_key = model_code.lower() if model_code else f"{mfr_id}:{model_name.lower().strip()}"
            if dt_key not in dt_cache:
                # Check existing device types for this manufacturer
                existing_dts = repo.list_device_types(session, manufacturer_id=mfr_id)
                found_dt = None
                for dt in existing_dts:
                    if dt.get("model", "").lower().strip() == model_name.lower().strip():
                        found_dt = dt
                        break

                if found_dt:
                    dt_cache[dt_key] = found_dt["id"]
                else:
                    created_dt = repo.create_device_type(
                        session,
                        manufacturer_id=mfr_id,
                        model=model_name,
                        u_height=u_height,
                        is_full_depth=is_full_depth,
                        part_number=model_code or product.get("part_number") or product.get("material_id"),
                        description=description,
                    )
                    dt_cache[dt_key] = created_dt["id"]
                    stats["device_types"] += 1

                    # Create port templates from AI ports using signal-kind classification.
                    # Always use the new signal-kind system (Video/Audio/Sync/Communications/
                    # IP/Fiber/Control/Power) — never fall back to old NetBox Interface/
                    # Rear/Front port categories for AI-imported devices.
                    for port in ai_ports:
                        port_name = port.get("name", "Port")
                        port_type = port.get("type", "other")
                        # Use AI-provided kind, or infer from port type
                        port_kind = port.get("kind") or infer_port_kind(port_type)

                        try:
                            repo.create_interface_template(
                                session,
                                device_type_id=created_dt["id"],
                                name=port_name,
                                type=port_type,
                                kind=port_kind,
                            )
                        except Exception as port_exc:
                            logger.warning(
                                "Failed to create port template %s: %s",
                                port_name,
                                port_exc,
                            )
            dt_id = dt_cache[dt_key]

            # 4. Optionally create Device instances
            if create_devices and site_id:
                ai_prefix = product.get("ai_name_prefix") or NAME_PREFIX_MAP.get(role_name, "DEV")
                name_prefix = ai_prefix.upper()
                for q in range(quantity):
                    device_number = name_counters.get(name_prefix, 0) + 1
                    name_counters[name_prefix] = device_number
                    device_name = f"{name_prefix}.{device_number:02d}"

                    try:
                        # Use a savepoint so that a single device failure
                        # does not invalidate the entire session/transaction
                        nested = session.begin_nested()
                        created_dev = repo.create_device(
                            session,
                            name=device_name,
                            device_type_id=dt_id,
                            role_id=role_id,
                            site_id=site_id,
                            description=description,
                        )
                        stats["devices"] += 1

                        # Instantiate interfaces from device-type interface templates (with signal kind)
                        dev_id = created_dev["id"]
                        iface_templates = repo.list_interface_templates(session, device_type_id=dt_id)
                        for it in iface_templates:
                            try:
                                repo.create_interface(
                                    session,
                                    device_id=dev_id,
                                    name=it["name"],
                                    type=it.get("type", "other"),
                                    kind=it.get("kind"),
                                    label=it.get("label") or "",
                                    description=it.get("description") or "",
                                )
                            except Exception as iface_exc:
                                logger.warning(
                                    "Failed to create interface %s on device %s: %s",
                                    it["name"], device_name, iface_exc,
                                )

                        # Instantiate rear ports from device-type rear port templates
                        rp_templates = repo.list_rear_port_templates(session, device_type_id=dt_id)
                        rp_map: dict[int, int] = {}  # template_id -> instance_id
                        for rpt in rp_templates:
                            try:
                                created_rp = repo.create_rear_port(
                                    session,
                                    device_id=dev_id,
                                    name=rpt["name"],
                                    type=rpt.get("type", "other"),
                                    positions=rpt.get("positions", 1),
                                    kind=rpt.get("kind"),
                                    label=rpt.get("label") or "",
                                    description=rpt.get("description") or "",
                                )
                                rp_map[rpt["id"]] = created_rp["id"]
                            except Exception as rp_exc:
                                logger.warning(
                                    "Failed to create rear port %s on device %s: %s",
                                    rpt["name"], device_name, rp_exc,
                                )

                        # Instantiate front ports from device-type front port templates
                        fp_templates = repo.list_front_port_templates(session, device_type_id=dt_id)
                        for fpt in fp_templates:
                            try:
                                rp_instance_id = rp_map.get(fpt.get("rear_port_template_id"))
                                repo.create_front_port(
                                    session,
                                    device_id=dev_id,
                                    name=fpt["name"],
                                    type=fpt.get("type", "other"),
                                    kind=fpt.get("kind"),
                                    rear_port_id=rp_instance_id,
                                    rear_port_position=fpt.get("rear_port_position", 1),
                                    label=fpt.get("label") or "",
                                    description=fpt.get("description") or "",
                                )
                            except Exception as fp_exc:
                                logger.warning(
                                    "Failed to create front port %s on device %s: %s",
                                    fpt["name"], device_name, fp_exc,
                                )
                    except Exception as dev_exc:
                        nested.rollback()
                        logger.warning("Failed to create device %s: %s", device_name, dev_exc)
                        errors.append(f"Device '{device_name}': {dev_exc}")

            sp.commit()
        except Exception as exc:
            sp.rollback()
            errors.append(f"Product #{idx+1} ({product.get('model_code', '?')}): {exc}")
            logger.warning("Import error for product %d: %s", idx, exc)

    return {
        "created": stats,
        "errors": errors,
        "skipped_existing": skipped_existing,
    }
