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
import os
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..users import User

logger = logging.getLogger("leonardo.sotdb.router")

router = APIRouter(prefix="/api/sotdb", tags=["sotdb"])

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


class LocationUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    parent_id: Optional[int] = None
    description: Optional[str] = None
    status: Optional[str] = None


class RackCreate(BaseModel):
    name: str
    site_id: int
    slug: Optional[str] = None
    location_id: Optional[int] = None
    u_height: int = 42
    status: str = "active"
    description: Optional[str] = None


class RackUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    location_id: Optional[int] = None
    u_height: Optional[int] = None
    status: Optional[str] = None
    description: Optional[str] = None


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


class DeviceTypeUpdate(BaseModel):
    model: Optional[str] = None
    slug: Optional[str] = None
    part_number: Optional[str] = None
    u_height: Optional[int] = None
    is_full_depth: Optional[bool] = None
    subdevice_role: Optional[str] = None
    description: Optional[str] = None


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


class InterfaceTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
    label: Optional[str] = None
    description: Optional[str] = None


class RearPortTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
    positions: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class FrontPortTemplateCreate(BaseModel):
    device_type_id: int
    name: str
    type: str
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
    label: Optional[str] = None
    enabled: bool = True
    description: Optional[str] = None


class InterfaceUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    enabled: Optional[bool] = None
    description: Optional[str] = None


class RearPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    positions: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class RearPortUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    positions: Optional[int] = None
    description: Optional[str] = None


class FrontPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    rear_port_id: Optional[int] = None
    rear_port_position: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class FrontPortUpdate(BaseModel):
    name: Optional[str] = None
    label: Optional[str] = None
    type: Optional[str] = None
    rear_port_id: Optional[int] = None
    rear_port_position: Optional[int] = None
    description: Optional[str] = None


class CableCreate(BaseModel):
    termination_a_type: str
    termination_a_id: int
    termination_b_type: str
    termination_b_id: int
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
    if not repo.delete_site(session, site_id):
        raise HTTPException(status_code=404, detail="Site not found")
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
    if not repo.delete_manufacturer(session, manufacturer_id):
        raise HTTPException(status_code=404, detail="Manufacturer not found")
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
    if not repo.delete_device_role(session, role_id):
        raise HTTPException(status_code=404, detail="Device role not found")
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
    if not repo.delete_device_type(session, device_type_id):
        raise HTTPException(status_code=404, detail="Device type not found")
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
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List devices, optionally filtered by site, rack, or role."""
    return repo.list_devices(session, site_id=site_id, site_slug=site_slug, rack_id=rack_id, role_id=role_id)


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
    """Create a new device."""
    return repo.create_device(session, **body.model_dump())


@router.patch("/devices/{device_id}")
def update_device(
    device_id: int,
    body: DeviceUpdate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Update an existing device."""
    update_data = {k: v for k, v in body.model_dump().items() if v is not None}
    device = repo.update_device(session, device_id, **update_data)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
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
    return repo.create_interface(session, **body.model_dump())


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
    return repo.create_rear_port(session, **body.model_dump())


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
    return repo.create_front_port(session, **body.model_dump())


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
    }


# ==================
# Cables
# ==================

@router.get("/cables")
def list_cables(
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """List all cables."""
    return repo.list_cables(session)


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
