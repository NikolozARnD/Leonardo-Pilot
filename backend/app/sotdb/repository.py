# backend/app/sotdb/repository.py
"""
Repository pattern for SoT-DB CRUD operations.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import List, Optional

from sqlalchemy import delete, or_, and_, func, select
from sqlalchemy.orm import Session, joinedload

from .models import (
    SotCable,
    SotDevice,
    SotDeviceBayTemplate,
    SotDeviceLicense,
    SotDeviceRole,
    SotDeviceSnapshot,
    SotDeviceType,
    SotFrontPort,
    SotFrontPortTemplate,
    SotInterface,
    SotInterfaceTemplate,
    SotLicense,
    SotLocation,
    SotManufacturer,
    SotModuleBayTemplate,
    SotRack,
    SotRearPort,
    SotRearPortTemplate,
    SotSite,
    NetworkSwitch,
)

logger = logging.getLogger("leonardo.sotdb.repository")

_SLUG_PATTERN = re.compile(r"[^a-z0-9]+")


def _slugify(value: Optional[str]) -> str:
    if not value:
        return ""
    slug = _SLUG_PATTERN.sub("-", value.strip().lower()).strip("-")
    return slug or ""


class SotDbRepository:
    """Repository for all SoT-DB operations."""

    # =====================
    # Sites
    # =====================

    def list_sites(self, session: Session) -> List[dict]:
        stmt = select(SotSite).order_by(SotSite.name)
        rows = session.scalars(stmt).all()
        return [self._site_to_dict(r) for r in rows]

    def get_site(self, session: Session, site_id: int) -> Optional[dict]:
        row = session.get(SotSite, site_id)
        return self._site_to_dict(row) if row else None

    def get_site_by_slug(self, session: Session, slug: str) -> Optional[dict]:
        stmt = select(SotSite).where(SotSite.slug == slug)
        row = session.scalar(stmt)
        return self._site_to_dict(row) if row else None

    def create_site(self, session: Session, name: str, slug: Optional[str] = None, **kwargs) -> dict:
        slug = slug or _slugify(name)
        site = SotSite(name=name, slug=slug, **kwargs)
        session.add(site)
        session.flush()
        return self._site_to_dict(site)

    def update_site(self, session: Session, site_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotSite).where(SotSite.id == site_id)
        site = session.scalar(stmt)
        if not site:
            return None
        for key, value in kwargs.items():
            if hasattr(site, key) and value is not None:
                setattr(site, key, value)
        site.updated_at = datetime.utcnow()
        session.flush()
        return self._site_to_dict(site)

    def delete_site(self, session: Session, site_id: int) -> bool | str:
        site = session.scalar(select(SotSite).where(SotSite.id == site_id))
        if not site:
            return False
        device_count = session.scalar(
            select(func.count()).select_from(SotDevice).where(SotDevice.site_id == site_id)
        ) or 0
        if device_count > 0:
            return f"Cannot delete site '{site.name}': {device_count} device(s) still assigned to this site"
        session.delete(site)
        session.flush()
        return True

    def _site_to_dict(self, site: SotSite) -> dict:
        return {
            "id": site.id,
            "name": site.name,
            "slug": site.slug,
            "description": site.description,
            "physical_address": site.physical_address,
            "status": site.status,
        }

    # =====================
    # Locations
    # =====================

    def list_locations(self, session: Session, site_id: Optional[int] = None, site_slug: Optional[str] = None) -> List[dict]:
        stmt = select(SotLocation).options(joinedload(SotLocation.site))
        if site_id:
            stmt = stmt.where(SotLocation.site_id == site_id)
        elif site_slug:
            stmt = stmt.join(SotSite).where(SotSite.slug == site_slug)
        stmt = stmt.order_by(SotLocation.display_order, SotLocation.name)
        rows = session.scalars(stmt).unique().all()
        return [self._location_to_dict(r) for r in rows]

    def get_location(self, session: Session, location_id: int) -> Optional[dict]:
        stmt = select(SotLocation).options(joinedload(SotLocation.site)).where(SotLocation.id == location_id)
        row = session.scalar(stmt)
        return self._location_to_dict(row) if row else None

    def create_location(self, session: Session, name: str, site_id: int, slug: Optional[str] = None, **kwargs) -> dict:
        slug = slug or _slugify(name)
        location = SotLocation(name=name, site_id=site_id, slug=slug, **kwargs)
        session.add(location)
        session.flush()
        # Reload with relationships
        session.refresh(location)
        return self._location_to_dict(location)

    def update_location(self, session: Session, location_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotLocation).options(joinedload(SotLocation.site)).where(SotLocation.id == location_id)
        location = session.scalar(stmt)
        if not location:
            return None
        for key, value in kwargs.items():
            if hasattr(location, key) and value is not None:
                setattr(location, key, value)
        location.updated_at = datetime.utcnow()
        session.flush()
        return self._location_to_dict(location)

    def delete_location(self, session: Session, location_id: int) -> bool:
        location = session.scalar(select(SotLocation).where(SotLocation.id == location_id))
        if not location:
            return False
        session.delete(location)
        session.flush()
        return True

    def _location_to_dict(self, loc: SotLocation) -> dict:
        site_dict = None
        if loc.site:
            site_dict = {"id": loc.site.id, "name": loc.site.name, "slug": loc.site.slug}
        return {
            "id": loc.id,
            "name": loc.name,
            "slug": loc.slug,
            "site_id": loc.site_id,
            "site": site_dict,
            "parent_id": loc.parent_id,
            "description": loc.description,
            "status": loc.status,
            "display_order": loc.display_order,
        }

    # =====================
    # Racks
    # =====================

    def list_racks(self, session: Session, site_id: Optional[int] = None, site_slug: Optional[str] = None, location_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotRack).options(joinedload(SotRack.site), joinedload(SotRack.location))
        if site_id:
            stmt = stmt.where(SotRack.site_id == site_id)
        elif site_slug:
            stmt = stmt.join(SotSite).where(SotSite.slug == site_slug)
        if location_id is not None:
            stmt = stmt.where(SotRack.location_id == location_id)
        stmt = stmt.order_by(SotRack.display_order, SotRack.name)
        rows = session.scalars(stmt).unique().all()
        return [self._rack_to_dict(r) for r in rows]

    def get_rack(self, session: Session, rack_id: int) -> Optional[dict]:
        stmt = select(SotRack).options(joinedload(SotRack.site), joinedload(SotRack.location)).where(SotRack.id == rack_id)
        row = session.scalar(stmt)
        return self._rack_to_dict(row) if row else None

    def create_rack(self, session: Session, name: str, site_id: int, slug: Optional[str] = None, **kwargs) -> dict:
        slug = slug or _slugify(name)
        rack = SotRack(name=name, site_id=site_id, slug=slug, **kwargs)
        session.add(rack)
        session.flush()
        session.refresh(rack)
        return self._rack_to_dict(rack)

    def update_rack(self, session: Session, rack_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotRack).options(
            joinedload(SotRack.site), joinedload(SotRack.location)
        ).where(SotRack.id == rack_id)
        rack = session.scalar(stmt)
        if not rack:
            return None
        for key, value in kwargs.items():
            if hasattr(rack, key) and value is not None:
                setattr(rack, key, value)
        rack.updated_at = datetime.utcnow()
        session.flush()
        return self._rack_to_dict(rack)

    def delete_rack(self, session: Session, rack_id: int) -> bool:
        rack = session.scalar(select(SotRack).where(SotRack.id == rack_id))
        if not rack:
            return False
        session.delete(rack)
        session.flush()
        return True

    def _rack_to_dict(self, rack: SotRack) -> dict:
        site_dict = None
        if rack.site:
            site_dict = {"id": rack.site.id, "name": rack.site.name, "slug": rack.site.slug}
        location_dict = None
        if rack.location:
            location_dict = {"id": rack.location.id, "name": rack.location.name, "slug": rack.location.slug}
        return {
            "id": rack.id,
            "name": rack.name,
            "slug": rack.slug,
            "site_id": rack.site_id,
            "site": site_dict,
            "location_id": rack.location_id,
            "location": location_dict,
            "u_height": rack.u_height,
            "status": rack.status,
            "description": rack.description,
            "display_order": rack.display_order,
        }

    # =====================
    # Manufacturers
    # =====================

    def list_manufacturers(self, session: Session) -> List[dict]:
        stmt = select(SotManufacturer).order_by(SotManufacturer.name)
        rows = session.scalars(stmt).all()
        return [self._manufacturer_to_dict(r) for r in rows]

    def get_manufacturer(self, session: Session, manufacturer_id: int) -> Optional[dict]:
        row = session.get(SotManufacturer, manufacturer_id)
        return self._manufacturer_to_dict(row) if row else None

    def get_manufacturer_by_slug(self, session: Session, slug: str) -> Optional[dict]:
        stmt = select(SotManufacturer).where(SotManufacturer.slug == slug)
        row = session.scalar(stmt)
        return self._manufacturer_to_dict(row) if row else None

    def create_manufacturer(self, session: Session, name: str, slug: Optional[str] = None, **kwargs) -> dict:
        slug = slug or _slugify(name)
        mfr = SotManufacturer(name=name, slug=slug, **kwargs)
        session.add(mfr)
        session.flush()
        return self._manufacturer_to_dict(mfr)

    def update_manufacturer(self, session: Session, manufacturer_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotManufacturer).where(SotManufacturer.id == manufacturer_id)
        mfr = session.scalar(stmt)
        if not mfr:
            return None
        for key, value in kwargs.items():
            if hasattr(mfr, key) and value is not None:
                setattr(mfr, key, value)
        mfr.updated_at = datetime.utcnow()
        session.flush()
        return self._manufacturer_to_dict(mfr)

    def delete_manufacturer(self, session: Session, manufacturer_id: int) -> bool | str:
        mfr = session.scalar(select(SotManufacturer).where(SotManufacturer.id == manufacturer_id))
        if not mfr:
            return False
        dt_count = session.scalar(
            select(func.count()).select_from(SotDeviceType).where(SotDeviceType.manufacturer_id == manufacturer_id)
        ) or 0
        if dt_count > 0:
            return f"Cannot delete manufacturer '{mfr.name}': {dt_count} device type(s) still assigned to this manufacturer"
        session.delete(mfr)
        session.flush()
        return True

    def _manufacturer_to_dict(self, mfr: SotManufacturer) -> dict:
        return {
            "id": mfr.id,
            "name": mfr.name,
            "slug": mfr.slug,
            "description": mfr.description,
        }

    # =====================
    # Device Roles
    # =====================

    def list_device_roles(self, session: Session) -> List[dict]:
        stmt = select(SotDeviceRole).order_by(SotDeviceRole.name)
        rows = session.scalars(stmt).all()
        return [self._role_to_dict(r) for r in rows]

    def get_device_role(self, session: Session, role_id: int) -> Optional[dict]:
        row = session.get(SotDeviceRole, role_id)
        return self._role_to_dict(row) if row else None

    def get_device_role_by_slug(self, session: Session, slug: str) -> Optional[dict]:
        stmt = select(SotDeviceRole).where(SotDeviceRole.slug == slug)
        row = session.scalar(stmt)
        return self._role_to_dict(row) if row else None

    def create_device_role(self, session: Session, name: str, slug: Optional[str] = None, color: str = "9e9e9e", **kwargs) -> dict:
        slug = slug or _slugify(name)
        role = SotDeviceRole(name=name, slug=slug, color=color, **kwargs)
        session.add(role)
        session.flush()
        return self._role_to_dict(role)

    def update_device_role(self, session: Session, role_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotDeviceRole).where(SotDeviceRole.id == role_id)
        role = session.scalar(stmt)
        if not role:
            return None
        for key, value in kwargs.items():
            if hasattr(role, key) and value is not None:
                setattr(role, key, value)
        role.updated_at = datetime.utcnow()
        session.flush()
        return self._role_to_dict(role)

    def delete_device_role(self, session: Session, role_id: int) -> bool | str:
        role = session.scalar(select(SotDeviceRole).where(SotDeviceRole.id == role_id))
        if not role:
            return False
        device_count = session.scalar(
            select(func.count()).select_from(SotDevice).where(SotDevice.role_id == role_id)
        ) or 0
        if device_count > 0:
            return f"Cannot delete device role '{role.name}': {device_count} device(s) still assigned to this role"
        session.delete(role)
        session.flush()
        return True

    def _role_to_dict(self, role: SotDeviceRole) -> dict:
        return {
            "id": role.id,
            "name": role.name,
            "slug": role.slug,
            "color": role.color,
            "description": role.description,
            "is_default": role.is_default,
        }

    # =====================
    # Device Types
    # =====================

    def list_device_types(self, session: Session, manufacturer_id: Optional[int] = None, manufacturer_slug: Optional[str] = None) -> List[dict]:
        stmt = select(SotDeviceType).options(
            joinedload(SotDeviceType.manufacturer),
            joinedload(SotDeviceType.interface_templates),
            joinedload(SotDeviceType.rear_port_templates),
            joinedload(SotDeviceType.front_port_templates),
            joinedload(SotDeviceType.device_bay_templates),
            joinedload(SotDeviceType.module_bay_templates),
        )
        if manufacturer_id:
            stmt = stmt.where(SotDeviceType.manufacturer_id == manufacturer_id)
        elif manufacturer_slug:
            stmt = stmt.join(SotManufacturer).where(SotManufacturer.slug == manufacturer_slug)
        stmt = stmt.order_by(SotDeviceType.model)
        rows = session.scalars(stmt).unique().all()
        return [self._device_type_to_dict(r) for r in rows]

    def get_device_type(self, session: Session, device_type_id: int) -> Optional[dict]:
        stmt = select(SotDeviceType).options(
            joinedload(SotDeviceType.manufacturer),
            joinedload(SotDeviceType.interface_templates),
            joinedload(SotDeviceType.rear_port_templates),
            joinedload(SotDeviceType.front_port_templates),
            joinedload(SotDeviceType.device_bay_templates),
            joinedload(SotDeviceType.module_bay_templates),
        ).where(SotDeviceType.id == device_type_id)
        row = session.scalar(stmt)
        return self._device_type_to_dict(row) if row else None

    def create_device_type(self, session: Session, model: str, manufacturer_id: int, slug: Optional[str] = None, **kwargs) -> dict:
        slug = slug or _slugify(model)
        dt = SotDeviceType(model=model, manufacturer_id=manufacturer_id, slug=slug, **kwargs)
        session.add(dt)
        session.flush()
        session.refresh(dt)
        return self._device_type_to_dict(dt)

    def update_device_type(self, session: Session, device_type_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotDeviceType).options(
            joinedload(SotDeviceType.manufacturer),
            joinedload(SotDeviceType.interface_templates),
            joinedload(SotDeviceType.rear_port_templates),
            joinedload(SotDeviceType.front_port_templates),
            joinedload(SotDeviceType.device_bay_templates),
            joinedload(SotDeviceType.module_bay_templates),
        ).where(SotDeviceType.id == device_type_id)
        dt = session.scalar(stmt)
        if not dt:
            return None
        for key, value in kwargs.items():
            if hasattr(dt, key) and value is not None:
                setattr(dt, key, value)
        dt.updated_at = datetime.utcnow()
        session.flush()
        return self._device_type_to_dict(dt)

    def delete_device_type(self, session: Session, device_type_id: int) -> bool | str:
        dt = session.scalar(select(SotDeviceType).where(SotDeviceType.id == device_type_id))
        if not dt:
            return False
        device_count = session.scalar(
            select(func.count()).select_from(SotDevice).where(SotDevice.device_type_id == device_type_id)
        ) or 0
        if device_count > 0:
            names = [
                d.name for d in session.scalars(
                    select(SotDevice).where(SotDevice.device_type_id == device_type_id).limit(5)
                ).all()
            ]
            suffix = f" and {device_count - len(names)} more" if device_count > len(names) else ""
            return f"Cannot delete device type '{dt.model}': {device_count} device(s) still assigned ({', '.join(names)}{suffix})"
        session.delete(dt)
        session.flush()
        return True

    def _device_type_to_dict(self, dt: SotDeviceType) -> dict:
        mfr_dict = None
        if dt.manufacturer:
            mfr_dict = {"id": dt.manufacturer.id, "name": dt.manufacturer.name, "slug": dt.manufacturer.slug}

        interface_templates = []
        for it in (dt.interface_templates or []):
            interface_templates.append({
                "id": it.id, "name": it.name, "label": it.label, "type": it.type, "kind": it.kind
            })

        rear_port_templates = []
        for rpt in (dt.rear_port_templates or []):
            rear_port_templates.append({
                "id": rpt.id, "name": rpt.name, "label": rpt.label, "type": rpt.type, "kind": rpt.kind, "positions": rpt.positions
            })

        front_port_templates = []
        for fpt in (dt.front_port_templates or []):
            front_port_templates.append({
                "id": fpt.id, "name": fpt.name, "label": fpt.label, "type": fpt.type, "kind": fpt.kind,
                "rear_port_template_id": fpt.rear_port_template_id, "rear_port_position": fpt.rear_port_position
            })

        device_bays = []
        for db in (dt.device_bay_templates or []):
            device_bays.append({"id": db.id, "name": db.name, "position": db.position})

        module_bays = []
        for mb in (dt.module_bay_templates or []):
            module_bays.append({"id": mb.id, "name": mb.name, "position": mb.position})

        return {
            "id": dt.id,
            "model": dt.model,
            "slug": dt.slug,
            "manufacturer_id": dt.manufacturer_id,
            "manufacturer": mfr_dict,
            "part_number": dt.part_number,
            "u_height": dt.u_height,
            "is_full_depth": dt.is_full_depth,
            "subdevice_role": dt.subdevice_role,
            "description": dt.description,
            "physical_width": dt.physical_width,
            "physical_height": dt.physical_height,
            "canvas_width": dt.canvas_width,
            "canvas_height": dt.canvas_height,
            "weight": dt.weight,
            "front_image": dt.front_image,
            "rear_image": dt.rear_image,
            "device_count": len(dt.devices) if dt.devices is not None else 0,
            "interface_templates": interface_templates,
            "rear_port_templates": rear_port_templates,
            "front_port_templates": front_port_templates,
            "device_bays": device_bays,
            "module_bays": module_bays,
        }

    # =====================
    # Devices
    # =====================

    def list_devices(
        self,
        session: Session,
        site_id: Optional[int] = None,
        site_slug: Optional[str] = None,
        rack_id: Optional[int] = None,
        role_id: Optional[int] = None,
        location_id: Optional[int] = None,
    ) -> List[dict]:
        stmt = select(SotDevice).options(
            joinedload(SotDevice.device_type).joinedload(SotDeviceType.manufacturer),
            joinedload(SotDevice.role),
            joinedload(SotDevice.site),
            joinedload(SotDevice.rack),
            joinedload(SotDevice.location),
            joinedload(SotDevice.interfaces),
            joinedload(SotDevice.rear_ports),
            joinedload(SotDevice.front_ports),
            joinedload(SotDevice.licenses),
        )
        if site_id:
            stmt = stmt.where(SotDevice.site_id == site_id)
        elif site_slug:
            stmt = stmt.join(SotSite).where(SotSite.slug == site_slug)
        if rack_id:
            stmt = stmt.where(SotDevice.rack_id == rack_id)
        if role_id:
            stmt = stmt.where(SotDevice.role_id == role_id)
        if location_id:
            stmt = stmt.where(SotDevice.location_id == location_id)
        stmt = stmt.order_by(SotDevice.name)
        rows = session.scalars(stmt).unique().all()
        return [self._device_to_dict(r, include_ports=True) for r in rows]

    def get_device(self, session: Session, device_id: int) -> Optional[dict]:
        stmt = select(SotDevice).options(
            joinedload(SotDevice.device_type).joinedload(SotDeviceType.manufacturer),
            joinedload(SotDevice.role),
            joinedload(SotDevice.site),
            joinedload(SotDevice.rack),
            joinedload(SotDevice.location),
            joinedload(SotDevice.interfaces),
            joinedload(SotDevice.rear_ports),
            joinedload(SotDevice.front_ports),
            joinedload(SotDevice.licenses),
        ).where(SotDevice.id == device_id)
        row = session.scalar(stmt)
        return self._device_to_dict(row, include_ports=True) if row else None

    def create_device(
        self,
        session: Session,
        name: str,
        device_type_id: int,
        role_id: int,
        site_id: int,
        **kwargs
    ) -> dict | str:
        # Check for duplicate name within the same site
        existing = session.scalar(
            select(SotDevice).where(SotDevice.site_id == site_id, SotDevice.name == name)
        )
        if existing:
            return f"Cannot create device: a device named '{name}' already exists in this site"
        device = SotDevice(
            name=name,
            device_type_id=device_type_id,
            role_id=role_id,
            site_id=site_id,
            **kwargs
        )
        session.add(device)
        session.flush()
        session.refresh(device)
        return self._device_to_dict(device)

    def update_device(self, session: Session, device_id: int, **kwargs) -> Optional[dict] | str:
        stmt = select(SotDevice).where(SotDevice.id == device_id)
        device = session.scalar(stmt)
        if not device:
            return None
        # Check for duplicate name within the same site
        new_name = kwargs.get("name")
        new_site_id = kwargs.get("site_id", device.site_id)
        if new_name and (new_name != device.name or new_site_id != device.site_id):
            existing = session.scalar(
                select(SotDevice).where(
                    SotDevice.site_id == new_site_id,
                    SotDevice.name == new_name,
                    SotDevice.id != device_id,
                )
            )
            if existing:
                return f"Cannot rename device: a device named '{new_name}' already exists in this site"
        # Allow nullable FK fields to be cleared (set to None)
        _nullable_fk_fields = {"rack_id", "location_id", "parent_device_id", "position", "face", "bay_role", "bay_capacity", "slot_number", "config_file"}
        for key, value in kwargs.items():
            if hasattr(device, key):
                if value is not None or key in _nullable_fk_fields:
                    setattr(device, key, value)
        device.updated_at = datetime.utcnow()
        session.flush()
        # Expire and re-fetch with eager-loaded relationships so _device_to_dict
        # returns fresh data (e.g. rack name after rack_id was just changed).
        session.expire(device)
        fresh = session.scalar(
            select(SotDevice).options(
                joinedload(SotDevice.device_type).joinedload(SotDeviceType.manufacturer),
                joinedload(SotDevice.role),
                joinedload(SotDevice.site),
                joinedload(SotDevice.rack),
                joinedload(SotDevice.location),
            ).where(SotDevice.id == device_id)
        )
        return self._device_to_dict(fresh) if fresh else None

    def delete_device(self, session: Session, device_id: int) -> bool:
        device = session.scalar(select(SotDevice).where(SotDevice.id == device_id))
        if not device:
            return False
        session.delete(device)
        session.flush()
        return True

    def _device_to_dict(self, device: SotDevice, include_ports: bool = False) -> dict:
        dt_dict = None
        if device.device_type:
            mfr = device.device_type.manufacturer
            dt_dict = {
                "id": device.device_type.id,
                "model": device.device_type.model,
                "slug": device.device_type.slug,
                "u_height": device.device_type.u_height,
                "is_full_depth": device.device_type.is_full_depth,
                "manufacturer": {"id": mfr.id, "name": mfr.name, "slug": mfr.slug} if mfr else None,
            }

        role_dict = None
        if device.role:
            role_dict = {"id": device.role.id, "name": device.role.name, "slug": device.role.slug, "color": device.role.color, "is_default": device.role.is_default}

        site_dict = None
        if device.site:
            site_dict = {"id": device.site.id, "name": device.site.name, "slug": device.site.slug}

        rack_dict = None
        if device.rack:
            rack_dict = {"id": device.rack.id, "name": device.rack.name}

        location_dict = None
        if device.location:
            location_dict = {"id": device.location.id, "name": device.location.name, "slug": device.location.slug}

        result = {
            "id": device.id,
            "name": device.name,
            "device_type_id": device.device_type_id,
            "device_type": dt_dict,
            "role_id": device.role_id,
            "device_role": role_dict,
            "role": role_dict,  # alias for compatibility
            "site_id": device.site_id,
            "site": site_dict,
            "location_id": device.location_id,
            "location": location_dict,
            "rack_id": device.rack_id,
            "rack": rack_dict,
            "position": device.position,
            "face": device.face,
            "status": device.status,
            "serial": device.serial,
            "asset_tag": device.asset_tag,
            "description": device.description,
            "parent_device_id": device.parent_device_id,
            "bay_role": device.bay_role,
            "bay_capacity": device.bay_capacity,
            "slot_number": device.slot_number,
            "config_file": device.config_file,
            "leonardo_device_id": device.leonardo_device_id,
            "leonardo_project_id": str(device.leonardo_project_id) if device.leonardo_project_id else None,
        }

        if include_ports:
            result["interfaces"] = [
                {"id": i.id, "name": i.name, "label": i.label, "type": i.type, "kind": i.kind, "direction": getattr(i, "direction", None), "enabled": i.enabled, "description": i.description}
                for i in (device.interfaces or [])
            ]
            result["rear_ports"] = [
                {"id": rp.id, "name": rp.name, "label": rp.label, "type": rp.type, "kind": rp.kind, "direction": getattr(rp, "direction", None), "positions": rp.positions, "description": rp.description}
                for rp in (device.rear_ports or [])
            ]
            result["front_ports"] = [
                {"id": fp.id, "name": fp.name, "label": fp.label, "type": fp.type, "kind": fp.kind, "direction": getattr(fp, "direction", None), "rear_port_id": fp.rear_port_id, "description": fp.description}
                for fp in (device.front_ports or [])
            ]
            result["licenses"] = [
                {"id": lic.id, "product_code": lic.product_code, "model": lic.model, "license_name": lic.license_name, "description": lic.description}
                for lic in (device.licenses or [])
            ]

        return result

    # =====================
    # Interface Templates
    # =====================

    def create_interface_template(
        self, session: Session, device_type_id: int, name: str, type: str, **kwargs
    ) -> dict:
        it = SotInterfaceTemplate(device_type_id=device_type_id, name=name, type=type, **kwargs)
        session.add(it)
        session.flush()
        return {"id": it.id, "name": it.name, "label": it.label, "type": it.type, "kind": it.kind}

    def delete_interface_template(self, session: Session, template_id: int) -> bool:
        it = session.get(SotInterfaceTemplate, template_id)
        if not it:
            return False
        session.delete(it)
        return True

    # =====================
    # Rear Port Templates
    # =====================

    def create_rear_port_template(
        self, session: Session, device_type_id: int, name: str, type: str, positions: int = 1, **kwargs
    ) -> dict:
        rpt = SotRearPortTemplate(device_type_id=device_type_id, name=name, type=type, positions=positions, **kwargs)
        session.add(rpt)
        session.flush()
        return {"id": rpt.id, "name": rpt.name, "label": rpt.label, "type": rpt.type, "kind": rpt.kind, "positions": rpt.positions}

    def delete_rear_port_template(self, session: Session, template_id: int) -> bool:
        rpt = session.get(SotRearPortTemplate, template_id)
        if not rpt:
            return False
        session.delete(rpt)
        return True

    # =====================
    # Front Port Templates
    # =====================

    def create_front_port_template(
        self, session: Session, device_type_id: int, name: str, type: str, **kwargs
    ) -> dict:
        fpt = SotFrontPortTemplate(device_type_id=device_type_id, name=name, type=type, **kwargs)
        session.add(fpt)
        session.flush()
        return {
            "id": fpt.id, "name": fpt.name, "label": fpt.label, "type": fpt.type, "kind": fpt.kind,
            "rear_port_template_id": fpt.rear_port_template_id, "rear_port_position": fpt.rear_port_position
        }

    def delete_front_port_template(self, session: Session, template_id: int) -> bool:
        fpt = session.get(SotFrontPortTemplate, template_id)
        if not fpt:
            return False
        session.delete(fpt)
        return True

    def delete_all_templates_for_device_type(self, session: Session, device_type_id: int) -> dict:
        """Delete all interface, rear-port, and front-port templates for a device type."""
        dt = session.get(SotDeviceType, device_type_id)
        if not dt:
            return {"deleted": False}
        iface_count = session.execute(
            select(func.count()).select_from(SotInterfaceTemplate).where(SotInterfaceTemplate.device_type_id == device_type_id)
        ).scalar() or 0
        rp_count = session.execute(
            select(func.count()).select_from(SotRearPortTemplate).where(SotRearPortTemplate.device_type_id == device_type_id)
        ).scalar() or 0
        fp_count = session.execute(
            select(func.count()).select_from(SotFrontPortTemplate).where(SotFrontPortTemplate.device_type_id == device_type_id)
        ).scalar() or 0
        # Delete front port templates first (they may reference rear port templates)
        session.execute(
            delete(SotFrontPortTemplate).where(SotFrontPortTemplate.device_type_id == device_type_id)
        )
        session.execute(
            delete(SotRearPortTemplate).where(SotRearPortTemplate.device_type_id == device_type_id)
        )
        session.execute(
            delete(SotInterfaceTemplate).where(SotInterfaceTemplate.device_type_id == device_type_id)
        )
        session.flush()
        return {"deleted": True, "interface_templates": iface_count, "rear_port_templates": rp_count, "front_port_templates": fp_count}

    # =====================
    # Interface Templates
    # =====================

    def list_interface_templates(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotInterfaceTemplate)
        if device_type_id:
            stmt = stmt.where(SotInterfaceTemplate.device_type_id == device_type_id)
        stmt = stmt.order_by(SotInterfaceTemplate.name)
        rows = session.scalars(stmt).all()
        return [{"id": it.id, "device_type_id": it.device_type_id, "name": it.name, "label": it.label, "type": it.type, "kind": it.kind, "description": it.description} for it in rows]

    def get_interface_template(self, session: Session, template_id: int) -> Optional[dict]:
        it = session.get(SotInterfaceTemplate, template_id)
        if not it:
            return None
        return {"id": it.id, "device_type_id": it.device_type_id, "name": it.name, "label": it.label, "type": it.type, "kind": it.kind, "description": it.description}

    # =====================
    # Rear Port Templates
    # =====================

    def list_rear_port_templates(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotRearPortTemplate)
        if device_type_id:
            stmt = stmt.where(SotRearPortTemplate.device_type_id == device_type_id)
        stmt = stmt.order_by(SotRearPortTemplate.name)
        rows = session.scalars(stmt).all()
        return [{"id": rpt.id, "device_type_id": rpt.device_type_id, "name": rpt.name, "label": rpt.label, "type": rpt.type, "kind": rpt.kind, "positions": rpt.positions, "description": rpt.description} for rpt in rows]

    def get_rear_port_template(self, session: Session, template_id: int) -> Optional[dict]:
        rpt = session.get(SotRearPortTemplate, template_id)
        if not rpt:
            return None
        return {"id": rpt.id, "device_type_id": rpt.device_type_id, "name": rpt.name, "label": rpt.label, "type": rpt.type, "kind": rpt.kind, "positions": rpt.positions, "description": rpt.description}

    # =====================
    # Front Port Templates
    # =====================

    def list_front_port_templates(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotFrontPortTemplate)
        if device_type_id:
            stmt = stmt.where(SotFrontPortTemplate.device_type_id == device_type_id)
        stmt = stmt.order_by(SotFrontPortTemplate.name)
        rows = session.scalars(stmt).all()
        return [{"id": fpt.id, "device_type_id": fpt.device_type_id, "name": fpt.name, "label": fpt.label, "type": fpt.type, "kind": fpt.kind, "rear_port_template_id": fpt.rear_port_template_id, "rear_port_position": fpt.rear_port_position, "description": fpt.description} for fpt in rows]

    def get_front_port_template(self, session: Session, template_id: int) -> Optional[dict]:
        fpt = session.get(SotFrontPortTemplate, template_id)
        if not fpt:
            return None
        return {"id": fpt.id, "device_type_id": fpt.device_type_id, "name": fpt.name, "label": fpt.label, "type": fpt.type, "kind": fpt.kind, "rear_port_template_id": fpt.rear_port_template_id, "rear_port_position": fpt.rear_port_position, "description": fpt.description}

    # =====================
    # Device Bay Templates
    # =====================

    def list_device_bay_templates(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotDeviceBayTemplate)
        if device_type_id:
            stmt = stmt.where(SotDeviceBayTemplate.device_type_id == device_type_id)
        stmt = stmt.order_by(SotDeviceBayTemplate.name)
        rows = session.scalars(stmt).all()
        return [{"id": db.id, "device_type_id": db.device_type_id, "name": db.name, "label": db.label, "position": db.position, "description": db.description} for db in rows]

    def create_device_bay_template(self, session: Session, device_type_id: int, name: str, **kwargs) -> dict:
        dbt = SotDeviceBayTemplate(device_type_id=device_type_id, name=name, **kwargs)
        session.add(dbt)
        session.flush()
        return {"id": dbt.id, "device_type_id": dbt.device_type_id, "name": dbt.name, "label": dbt.label, "position": dbt.position, "description": dbt.description}

    def delete_device_bay_template(self, session: Session, template_id: int) -> bool:
        dbt = session.get(SotDeviceBayTemplate, template_id)
        if not dbt:
            return False
        session.delete(dbt)
        return True

    # =====================
    # Module Bay Templates
    # =====================

    def list_module_bay_templates(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotModuleBayTemplate)
        if device_type_id:
            stmt = stmt.where(SotModuleBayTemplate.device_type_id == device_type_id)
        stmt = stmt.order_by(SotModuleBayTemplate.name)
        rows = session.scalars(stmt).all()
        return [{"id": mb.id, "device_type_id": mb.device_type_id, "name": mb.name, "label": mb.label, "position": mb.position, "description": mb.description} for mb in rows]

    def create_module_bay_template(self, session: Session, device_type_id: int, name: str, **kwargs) -> dict:
        mbt = SotModuleBayTemplate(device_type_id=device_type_id, name=name, **kwargs)
        session.add(mbt)
        session.flush()
        return {"id": mbt.id, "device_type_id": mbt.device_type_id, "name": mbt.name, "label": mbt.label, "position": mbt.position, "description": mbt.description}

    def delete_module_bay_template(self, session: Session, template_id: int) -> bool:
        mbt = session.get(SotModuleBayTemplate, template_id)
        if not mbt:
            return False
        session.delete(mbt)
        return True

    # =====================
    # Device Interfaces (instances)
    # =====================

    def list_interfaces(self, session: Session, device_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotInterface).options(joinedload(SotInterface.device))
        if device_id:
            stmt = stmt.where(SotInterface.device_id == device_id)
        stmt = stmt.order_by(SotInterface.name)
        rows = session.scalars(stmt).unique().all()
        return [self._interface_to_dict(i) for i in rows]

    def get_interface(self, session: Session, interface_id: int) -> Optional[dict]:
        stmt = select(SotInterface).options(joinedload(SotInterface.device)).where(SotInterface.id == interface_id)
        row = session.scalar(stmt)
        return self._interface_to_dict(row) if row else None

    def create_interface(self, session: Session, device_id: int, name: str, type: str, **kwargs) -> dict:
        iface = SotInterface(device_id=device_id, name=name, type=type, **kwargs)
        session.add(iface)
        session.flush()
        return {"id": iface.id, "device_id": iface.device_id, "name": iface.name, "label": iface.label, "type": iface.type, "kind": iface.kind, "direction": getattr(iface, "direction", None), "enabled": iface.enabled, "description": iface.description}

    def update_interface(self, session: Session, interface_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotInterface).options(joinedload(SotInterface.device)).where(SotInterface.id == interface_id)
        iface = session.scalar(stmt)
        if not iface:
            return None
        for key, value in kwargs.items():
            if hasattr(iface, key) and value is not None:
                setattr(iface, key, value)
        session.flush()
        return self._interface_to_dict(iface)

    def _delete_cables_for_port(self, session: Session, port_type: str, port_id: int) -> int:
        """Delete all cables that reference a given port (by type and id) on either termination."""
        stmt = select(SotCable).where(
            or_(
                and_(SotCable.termination_a_type == port_type, SotCable.termination_a_id == port_id),
                and_(SotCable.termination_b_type == port_type, SotCable.termination_b_id == port_id),
            )
        )
        cables = session.scalars(stmt).all()
        for cable in cables:
            session.delete(cable)
        if cables:
            session.flush()
        return len(cables)

    def delete_interface(self, session: Session, interface_id: int) -> bool:
        iface = session.scalar(select(SotInterface).where(SotInterface.id == interface_id))
        if not iface:
            return False
        self._delete_cables_for_port(session, "interface", interface_id)
        session.delete(iface)
        session.flush()
        return True

    def _interface_to_dict(self, iface: SotInterface) -> dict:
        device_dict = None
        if iface.device:
            device_dict = {"id": iface.device.id, "name": iface.device.name}
        return {
            "id": iface.id,
            "device_id": iface.device_id,
            "device": device_dict,
            "name": iface.name,
            "label": iface.label,
            "type": iface.type,
            "kind": iface.kind,
            "direction": getattr(iface, "direction", None),
            "enabled": iface.enabled,
            "description": iface.description,
        }

    # =====================
    # Device Rear Ports (instances)
    # =====================

    def list_rear_ports(self, session: Session, device_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotRearPort).options(joinedload(SotRearPort.device))
        if device_id:
            stmt = stmt.where(SotRearPort.device_id == device_id)
        stmt = stmt.order_by(SotRearPort.name)
        rows = session.scalars(stmt).unique().all()
        return [self._rear_port_to_dict(rp) for rp in rows]

    def get_rear_port(self, session: Session, rear_port_id: int) -> Optional[dict]:
        stmt = select(SotRearPort).options(joinedload(SotRearPort.device)).where(SotRearPort.id == rear_port_id)
        row = session.scalar(stmt)
        return self._rear_port_to_dict(row) if row else None

    def create_rear_port(self, session: Session, device_id: int, name: str, type: str, positions: int = 1, **kwargs) -> dict:
        rp = SotRearPort(device_id=device_id, name=name, type=type, positions=positions, **kwargs)
        session.add(rp)
        session.flush()
        return {"id": rp.id, "device_id": rp.device_id, "name": rp.name, "label": rp.label, "type": rp.type, "kind": rp.kind, "positions": rp.positions, "description": rp.description}

    def update_rear_port(self, session: Session, rear_port_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotRearPort).options(joinedload(SotRearPort.device)).where(SotRearPort.id == rear_port_id)
        rp = session.scalar(stmt)
        if not rp:
            return None
        for key, value in kwargs.items():
            if hasattr(rp, key) and value is not None:
                setattr(rp, key, value)
        session.flush()
        return self._rear_port_to_dict(rp)

    def delete_rear_port(self, session: Session, rear_port_id: int) -> bool:
        rp = session.scalar(select(SotRearPort).where(SotRearPort.id == rear_port_id))
        if not rp:
            return False
        self._delete_cables_for_port(session, "rear_port", rear_port_id)
        session.delete(rp)
        session.flush()
        return True

    def _rear_port_to_dict(self, rp: SotRearPort) -> dict:
        device_dict = None
        if rp.device:
            device_dict = {"id": rp.device.id, "name": rp.device.name}
        return {
            "id": rp.id,
            "device_id": rp.device_id,
            "device": device_dict,
            "name": rp.name,
            "label": rp.label,
            "type": rp.type,
            "kind": rp.kind,
            "direction": getattr(rp, "direction", None),
            "positions": rp.positions,
            "description": rp.description,
        }

    # =====================
    # Device Front Ports (instances)
    # =====================

    def list_front_ports(self, session: Session, device_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotFrontPort).options(joinedload(SotFrontPort.device))
        if device_id:
            stmt = stmt.where(SotFrontPort.device_id == device_id)
        stmt = stmt.order_by(SotFrontPort.name)
        rows = session.scalars(stmt).unique().all()
        return [self._front_port_to_dict(fp) for fp in rows]

    def get_front_port(self, session: Session, front_port_id: int) -> Optional[dict]:
        stmt = select(SotFrontPort).options(joinedload(SotFrontPort.device)).where(SotFrontPort.id == front_port_id)
        row = session.scalar(stmt)
        return self._front_port_to_dict(row) if row else None

    def create_front_port(self, session: Session, device_id: int, name: str, type: str, **kwargs) -> dict:
        fp = SotFrontPort(device_id=device_id, name=name, type=type, **kwargs)
        session.add(fp)
        session.flush()
        return {"id": fp.id, "device_id": fp.device_id, "name": fp.name, "label": fp.label, "type": fp.type, "kind": fp.kind, "rear_port_id": fp.rear_port_id, "description": fp.description}

    def update_front_port(self, session: Session, front_port_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotFrontPort).options(joinedload(SotFrontPort.device)).where(SotFrontPort.id == front_port_id)
        fp = session.scalar(stmt)
        if not fp:
            return None
        for key, value in kwargs.items():
            if hasattr(fp, key) and value is not None:
                setattr(fp, key, value)
        session.flush()
        return self._front_port_to_dict(fp)

    def delete_front_port(self, session: Session, front_port_id: int) -> bool:
        fp = session.scalar(select(SotFrontPort).where(SotFrontPort.id == front_port_id))
        if not fp:
            return False
        self._delete_cables_for_port(session, "front_port", front_port_id)
        session.delete(fp)
        session.flush()
        return True

    def _front_port_to_dict(self, fp: SotFrontPort) -> dict:
        device_dict = None
        if fp.device:
            device_dict = {"id": fp.device.id, "name": fp.device.name}
        return {
            "id": fp.id,
            "device_id": fp.device_id,
            "device": device_dict,
            "name": fp.name,
            "label": fp.label,
            "type": fp.type,
            "kind": fp.kind,
            "direction": getattr(fp, "direction", None),
            "rear_port_id": fp.rear_port_id,
            "rear_port_position": fp.rear_port_position,
            "description": fp.description,
        }

    # =====================
    # Device Licenses
    # =====================

    def list_device_licenses(self, session: Session, device_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotDeviceLicense).options(joinedload(SotDeviceLicense.device))
        if device_id:
            stmt = stmt.where(SotDeviceLicense.device_id == device_id)
        stmt = stmt.order_by(SotDeviceLicense.id)
        rows = session.scalars(stmt).unique().all()
        return [self._device_license_to_dict(lic) for lic in rows]

    def get_device_license(self, session: Session, license_id: int) -> Optional[dict]:
        stmt = select(SotDeviceLicense).options(joinedload(SotDeviceLicense.device)).where(SotDeviceLicense.id == license_id)
        row = session.scalar(stmt)
        return self._device_license_to_dict(row) if row else None

    def create_device_license(self, session: Session, device_id: int, license_name: str, **kwargs) -> dict:
        lic = SotDeviceLicense(device_id=device_id, license_name=license_name, **kwargs)
        session.add(lic)
        session.flush()
        return {"id": lic.id, "device_id": lic.device_id, "product_code": lic.product_code, "model": lic.model, "license_name": lic.license_name, "description": lic.description}

    def update_device_license(self, session: Session, license_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotDeviceLicense).options(joinedload(SotDeviceLicense.device)).where(SotDeviceLicense.id == license_id)
        lic = session.scalar(stmt)
        if not lic:
            return None
        for key, value in kwargs.items():
            if hasattr(lic, key) and value is not None:
                setattr(lic, key, value)
        session.flush()
        return self._device_license_to_dict(lic)

    def delete_device_license(self, session: Session, license_id: int) -> bool:
        lic = session.scalar(select(SotDeviceLicense).where(SotDeviceLicense.id == license_id))
        if not lic:
            return False
        session.delete(lic)
        session.flush()
        return True

    def _device_license_to_dict(self, lic: SotDeviceLicense) -> dict:
        device_dict = None
        if lic.device:
            device_dict = {"id": lic.device.id, "name": lic.device.name}
        return {
            "id": lic.id,
            "device_id": lic.device_id,
            "device": device_dict,
            "product_code": lic.product_code,
            "model": lic.model,
            "license_name": lic.license_name,
            "description": lic.description,
        }

    # =====================
    # License Catalog
    # =====================

    def list_licenses(self, session: Session) -> List[dict]:
        stmt = select(SotLicense).order_by(SotLicense.id)
        rows = session.scalars(stmt).all()
        return [self._license_to_dict(lic) for lic in rows]

    def get_license(self, session: Session, license_id: int) -> Optional[dict]:
        row = session.scalar(select(SotLicense).where(SotLicense.id == license_id))
        return self._license_to_dict(row) if row else None

    def create_license(self, session: Session, license_name: str, **kwargs) -> dict:
        lic = SotLicense(license_name=license_name, **kwargs)
        session.add(lic)
        session.flush()
        return self._license_to_dict(lic)

    def update_license(self, session: Session, license_id: int, **kwargs) -> Optional[dict]:
        lic = session.scalar(select(SotLicense).where(SotLicense.id == license_id))
        if not lic:
            return None
        for key, value in kwargs.items():
            if hasattr(lic, key) and value is not None:
                setattr(lic, key, value)
        session.flush()
        return self._license_to_dict(lic)

    def delete_license(self, session: Session, license_id: int) -> bool:
        lic = session.scalar(select(SotLicense).where(SotLicense.id == license_id))
        if not lic:
            return False
        session.delete(lic)
        session.flush()
        return True

    def _license_to_dict(self, lic: SotLicense) -> dict:
        return {
            "id": lic.id,
            "product_code": lic.product_code,
            "model": lic.model,
            "license_name": lic.license_name,
            "description": lic.description,
        }

    # =====================
    # Cables
    # =====================

    def list_cables(self, session: Session, project_id: Optional[str] = None) -> List[dict]:
        stmt = select(SotCable)
        if project_id:
            stmt = stmt.where(SotCable.project_id == project_id)
        stmt = stmt.order_by(SotCable.id)
        rows = session.scalars(stmt).all()
        return [self._cable_to_dict(r) for r in rows]

    def get_cable(self, session: Session, cable_id: int) -> Optional[dict]:
        row = session.get(SotCable, cable_id)
        return self._cable_to_dict(row) if row else None

    def get_cable_by_label(self, session: Session, label: str, project_id: Optional[str] = None) -> Optional[dict]:
        stmt = select(SotCable).where(SotCable.label == label)
        if project_id:
            stmt = stmt.where(SotCable.project_id == project_id)
        row = session.scalar(stmt)
        return self._cable_to_dict(row) if row else None

    def create_cable(
        self,
        session: Session,
        termination_a_type: str,
        termination_a_id: int,
        termination_b_type: str,
        termination_b_id: int,
        **kwargs
    ) -> dict:
        cable = SotCable(
            termination_a_type=termination_a_type,
            termination_a_id=termination_a_id,
            termination_b_type=termination_b_type,
            termination_b_id=termination_b_id,
            **kwargs
        )
        session.add(cable)
        session.flush()
        return self._cable_to_dict(cable)

    def update_cable(self, session: Session, cable_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotCable).where(SotCable.id == cable_id)
        cable = session.scalar(stmt)
        if not cable:
            return None
        for key, value in kwargs.items():
            if hasattr(cable, key) and value is not None:
                setattr(cable, key, value)
        cable.updated_at = datetime.utcnow()
        session.flush()
        return self._cable_to_dict(cable)

    def delete_cable(self, session: Session, cable_id: int) -> bool:
        cable = session.scalar(select(SotCable).where(SotCable.id == cable_id))
        if not cable:
            return False
        session.delete(cable)
        session.flush()
        return True

    def delete_cables_by_project(self, session: Session, project_id: str) -> int:
        """Delete all cables for a given project. Returns count deleted."""
        stmt = select(SotCable).where(SotCable.project_id == project_id)
        cables = session.scalars(stmt).all()
        count = len(cables)
        for cable in cables:
            session.delete(cable)
        if count:
            session.flush()
        return count

    def _cable_to_dict(self, cable: SotCable) -> dict:
        return {
            "id": cable.id,
            "project_id": cable.project_id,
            "label": cable.label,
            "type": cable.type,
            "status": cable.status,
            "color": cable.color,
            "length": cable.length,
            "length_unit": cable.length_unit,
            "termination_a_type": cable.termination_a_type,
            "termination_a_id": cable.termination_a_id,
            "termination_b_type": cable.termination_b_type,
            "termination_b_id": cable.termination_b_id,
            "description": cable.description,
        }

    # =====================
    # Ghost Port Cleanup
    # =====================

    def cleanup_ghost_ports(self, session: Session) -> dict:
        """Remove orphaned interfaces, rear ports, and front ports whose device no longer exists."""
        device_ids_subq = select(SotDevice.id)

        # Orphaned interfaces
        orphan_ifaces = session.scalars(
            select(SotInterface).where(~SotInterface.device_id.in_(device_ids_subq))
        ).all()
        iface_count = len(orphan_ifaces)
        for row in orphan_ifaces:
            self._delete_cables_for_port(session, "interface", row.id)
            session.delete(row)

        # Orphaned rear ports
        orphan_rps = session.scalars(
            select(SotRearPort).where(~SotRearPort.device_id.in_(device_ids_subq))
        ).all()
        rp_count = len(orphan_rps)
        for row in orphan_rps:
            self._delete_cables_for_port(session, "rear_port", row.id)
            session.delete(row)

        # Orphaned front ports
        orphan_fps = session.scalars(
            select(SotFrontPort).where(~SotFrontPort.device_id.in_(device_ids_subq))
        ).all()
        fp_count = len(orphan_fps)
        for row in orphan_fps:
            self._delete_cables_for_port(session, "front_port", row.id)
            session.delete(row)

        if iface_count or rp_count or fp_count:
            session.flush()
            logger.info(
                "Cleaned up ghost ports: %d interfaces, %d rear ports, %d front ports",
                iface_count, rp_count, fp_count,
            )

        return {
            "deleted_interfaces": iface_count,
            "deleted_rear_ports": rp_count,
            "deleted_front_ports": fp_count,
            "total_deleted": iface_count + rp_count + fp_count,
        }

    # =====================
    # Device Snapshots
    # =====================

    def list_snapshots(self, session: Session, device_type_id: Optional[int] = None) -> List[dict]:
        stmt = select(SotDeviceSnapshot).options(joinedload(SotDeviceSnapshot.device_type))
        if device_type_id:
            stmt = stmt.where(SotDeviceSnapshot.device_type_id == device_type_id)
        stmt = stmt.order_by(SotDeviceSnapshot.updated_at.desc())
        rows = session.scalars(stmt).unique().all()
        return [self._snapshot_to_dict(r) for r in rows]

    def get_snapshot(self, session: Session, snapshot_id: int) -> Optional[dict]:
        stmt = select(SotDeviceSnapshot).options(joinedload(SotDeviceSnapshot.device_type)).where(SotDeviceSnapshot.id == snapshot_id)
        row = session.scalar(stmt)
        return self._snapshot_to_dict(row) if row else None

    def create_snapshot(self, session: Session, name: str, device_type_id: int, data: dict, **kwargs) -> dict:
        snapshot = SotDeviceSnapshot(name=name, device_type_id=device_type_id, data=data, **kwargs)
        session.add(snapshot)
        session.flush()
        session.refresh(snapshot)
        return self._snapshot_to_dict(snapshot)

    def update_snapshot(self, session: Session, snapshot_id: int, **kwargs) -> Optional[dict]:
        stmt = select(SotDeviceSnapshot).options(joinedload(SotDeviceSnapshot.device_type)).where(SotDeviceSnapshot.id == snapshot_id)
        snapshot = session.scalar(stmt)
        if not snapshot:
            return None
        for key, value in kwargs.items():
            if hasattr(snapshot, key) and value is not None:
                setattr(snapshot, key, value)
        snapshot.updated_at = datetime.utcnow()
        session.flush()
        return self._snapshot_to_dict(snapshot)

    def delete_snapshot(self, session: Session, snapshot_id: int) -> bool:
        snapshot = session.scalar(select(SotDeviceSnapshot).where(SotDeviceSnapshot.id == snapshot_id))
        if not snapshot:
            return False
        session.delete(snapshot)
        session.flush()
        return True

    def _snapshot_to_dict(self, snap: SotDeviceSnapshot) -> dict:
        dt_dict = None
        if snap.device_type:
            mfr = snap.device_type.manufacturer
            dt_dict = {
                "id": snap.device_type.id,
                "model": snap.device_type.model,
                "slug": snap.device_type.slug,
                "manufacturer": {"id": mfr.id, "name": mfr.name, "slug": mfr.slug} if mfr else None,
            }
        return {
            "id": snap.id,
            "name": snap.name,
            "device_type_id": snap.device_type_id,
            "device_type": dt_dict,
            "data": snap.data,
            "description": snap.description,
            "created_at": snap.created_at.isoformat() if snap.created_at else None,
            "updated_at": snap.updated_at.isoformat() if snap.updated_at else None,
        }

    # =====================
    # Statistics
    # =====================

    def get_stats(self, session: Session) -> dict:
        return {
            "sites": session.scalar(select(func.count()).select_from(SotSite)) or 0,
            "locations": session.scalar(select(func.count()).select_from(SotLocation)) or 0,
            "racks": session.scalar(select(func.count()).select_from(SotRack)) or 0,
            "manufacturers": session.scalar(select(func.count()).select_from(SotManufacturer)) or 0,
            "device_roles": session.scalar(select(func.count()).select_from(SotDeviceRole)) or 0,
            "device_types": session.scalar(select(func.count()).select_from(SotDeviceType)) or 0,
            "devices": session.scalar(select(func.count()).select_from(SotDevice)) or 0,
            "interfaces": session.scalar(select(func.count()).select_from(SotInterface)) or 0,
            "rear_ports": session.scalar(select(func.count()).select_from(SotRearPort)) or 0,
            "front_ports": session.scalar(select(func.count()).select_from(SotFrontPort)) or 0,
            "cables": session.scalar(select(func.count()).select_from(SotCable)) or 0,
        }
