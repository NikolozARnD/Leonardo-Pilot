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


class InterfaceCreate(BaseModel):
    device_id: int
    name: str
    type: str
    label: Optional[str] = None
    enabled: bool = True
    description: Optional[str] = None


class RearPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    positions: int = 1
    label: Optional[str] = None
    description: Optional[str] = None


class FrontPortCreate(BaseModel):
    device_id: int
    name: str
    type: str
    rear_port_id: Optional[int] = None
    rear_port_position: int = 1
    label: Optional[str] = None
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
# Device Interfaces
# ==================

@router.post("/interfaces")
def create_interface(
    body: InterfaceCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create an interface on a device."""
    return repo.create_interface(session, **body.model_dump())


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

@router.post("/rear-ports")
def create_rear_port(
    body: RearPortCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a rear port on a device."""
    return repo.create_rear_port(session, **body.model_dump())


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

@router.post("/front-ports")
def create_front_port(
    body: FrontPortCreate,
    session: Session = Depends(get_session),
    repo: SotDbRepository = Depends(get_repo),
    user: User = Depends(get_current_user),
):
    """Create a front port on a device."""
    return repo.create_front_port(session, **body.model_dump())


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
