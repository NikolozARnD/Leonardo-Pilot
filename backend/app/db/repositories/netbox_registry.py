from __future__ import annotations

import logging
from datetime import datetime
import uuid
from typing import Iterable, List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    NetboxDeviceRole,
    NetboxDeviceType,
    NetboxLocation,
    NetboxManufacturer,
    NetboxRack,
    NetboxSite,
)

logger = logging.getLogger("leonardo.db.netbox_registry")


def _coerce_int(value: object) -> Optional[int]:
    try:
        return int(value)
    except Exception:
        return None


class NetboxRegistryRepository:
    def _project(self, project_id: Optional[object]) -> Optional[uuid.UUID]:
        if not project_id:
            return None
        try:
            return uuid.UUID(str(project_id))
        except Exception:
            return None

    def upsert_sites(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            slug = (row.get("slug") or row.get("name") or "").strip() or None
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            stmt = select(NetboxSite).where(NetboxSite.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxSite.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxSite.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.name = name
                existing.slug = slug
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(NetboxSite(netbox_id=nb_id, name=name, slug=slug, project_id=project))
            count += 1
        session.commit()
        return count

    def upsert_locations(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            slug = (row.get("slug") or row.get("name") or "").strip() or None
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
            site_id = _coerce_int(row.get("site_id") or (site_obj or {}).get("id"))
            site_slug = (row.get("site_slug") or (site_obj or {}).get("slug") or None)
            site_name = (row.get("site_name") or (site_obj or {}).get("name") or None)
            parent_id = _coerce_int(row.get("parent_id") or row.get("parent"))

            stmt = select(NetboxLocation).where(NetboxLocation.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxLocation.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxLocation.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.name = name
                existing.slug = slug
                existing.site_netbox_id = site_id
                existing.site_slug = site_slug
                existing.site_name = site_name
                existing.parent_netbox_id = parent_id
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(
                    NetboxLocation(
                        netbox_id=nb_id,
                        name=name,
                        slug=slug,
                        site_netbox_id=site_id,
                        site_slug=site_slug,
                        site_name=site_name,
                        parent_netbox_id=parent_id,
                        project_id=project,
                    )
                )
            count += 1
        session.commit()
        return count

    def upsert_racks(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = (row.get("slug") or name or "").strip() or None
            site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
            site_id = _coerce_int(row.get("site_id") or (site_obj or {}).get("id"))
            location_obj = row.get("location") if isinstance(row.get("location"), dict) else None
            location_id = _coerce_int(row.get("location_id") or (location_obj or {}).get("id"))
            u_height = _coerce_int(row.get("u_height"))

            stmt = select(NetboxRack).where(NetboxRack.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxRack.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxRack.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.name = name
                existing.slug = slug
                existing.site_netbox_id = site_id
                existing.location_netbox_id = location_id
                existing.u_height = u_height
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(
                    NetboxRack(
                        netbox_id=nb_id,
                        name=name,
                        slug=slug,
                        site_netbox_id=site_id,
                        location_netbox_id=location_id,
                        u_height=u_height,
                        project_id=project,
                    )
                )
            count += 1
        session.commit()
        return count

    def upsert_manufacturers(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = (row.get("slug") or name or "").strip() or None

            stmt = select(NetboxManufacturer).where(NetboxManufacturer.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxManufacturer.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxManufacturer.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.name = name
                existing.slug = slug
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(NetboxManufacturer(netbox_id=nb_id, name=name, slug=slug, project_id=project))
            count += 1
        session.commit()
        return count

    def upsert_device_roles(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = (row.get("slug") or name or "").strip() or None
            color = (row.get("color") or row.get("colour") or None)

            stmt = select(NetboxDeviceRole).where(NetboxDeviceRole.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxDeviceRole.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxDeviceRole.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.name = name
                existing.slug = slug
                existing.color = color
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(NetboxDeviceRole(netbox_id=nb_id, name=name, slug=slug, color=color, project_id=project))
            count += 1
        session.commit()
        return count

    def upsert_device_types(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            model = (row.get("model") or row.get("slug") or str(nb_id)).strip()
            slug = (row.get("slug") or model or "").strip() or None
            manufacturer_obj = row.get("manufacturer") if isinstance(row.get("manufacturer"), dict) else None
            manufacturer_id = _coerce_int(row.get("manufacturer_id") or (manufacturer_obj or {}).get("id"))
            manufacturer_name = (row.get("manufacturer_name") or (manufacturer_obj or {}).get("name") or None)
            manufacturer_slug = (row.get("manufacturer_slug") or (manufacturer_obj or {}).get("slug") or None)
            u_height = _coerce_int(row.get("u_height"))
            subdevice_role = row.get("subdevice_role")

            stmt = select(NetboxDeviceType).where(NetboxDeviceType.netbox_id == nb_id)
            if project is None:
                stmt = stmt.where(NetboxDeviceType.project_id.is_(None))
            else:
                stmt = stmt.where(NetboxDeviceType.project_id == project)
            existing = session.scalar(stmt)
            if existing:
                existing.model = model
                existing.slug = slug
                existing.manufacturer_netbox_id = manufacturer_id
                existing.manufacturer_name = manufacturer_name
                existing.manufacturer_slug = manufacturer_slug
                existing.u_height = u_height
                existing.subdevice_role = subdevice_role
                existing.project_id = project
                existing.updated_at = datetime.utcnow()
                session.add(existing)
            else:
                session.add(
                    NetboxDeviceType(
                        netbox_id=nb_id,
                        model=model,
                        slug=slug,
                        manufacturer_netbox_id=manufacturer_id,
                        manufacturer_name=manufacturer_name,
                        manufacturer_slug=manufacturer_slug,
                        u_height=u_height,
                        subdevice_role=subdevice_role,
                        project_id=project,
                    )
                )
            count += 1
        session.commit()
        return count

    def clear_project(self, session: Session, project_id: Optional[object]) -> None:
        project = self._project(project_id)
        if project is None:
            return
        session.query(NetboxDeviceType).filter(NetboxDeviceType.project_id == project).delete()
        session.query(NetboxDeviceRole).filter(NetboxDeviceRole.project_id == project).delete()
        session.query(NetboxManufacturer).filter(NetboxManufacturer.project_id == project).delete()
        session.query(NetboxRack).filter(NetboxRack.project_id == project).delete()
        session.query(NetboxLocation).filter(NetboxLocation.project_id == project).delete()
        session.query(NetboxSite).filter(NetboxSite.project_id == project).delete()
        session.commit()

    def list_sites(self, session: Session, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxSite)
        if project is not None:
            stmt = stmt.where((NetboxSite.project_id == project) | (NetboxSite.project_id.is_(None)))
        rows = session.scalars(stmt).all()
        return [self._site_payload(r) for r in rows]

    def list_locations(self, session: Session, site_key: str | None = None, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxLocation)
        if project is not None:
            stmt = stmt.where((NetboxLocation.project_id == project) | (NetboxLocation.project_id.is_(None)))
        normalized_site = (site_key or "").strip().lower()
        if normalized_site:
            stmt = stmt.where(
                (
                    (NetboxLocation.site_slug != None) &  # noqa: E711
                    (NetboxLocation.site_slug.ilike(normalized_site))
                ) | (NetboxLocation.site_name.ilike(normalized_site))
                | (NetboxLocation.site_netbox_id == _coerce_int(normalized_site))
            )
        rows = session.scalars(stmt).all()
        return [self._location_payload(r) for r in rows]

    def list_racks(self, session: Session, site_key: str | None = None, location_id: int | None = None, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxRack)
        if project is not None:
            stmt = stmt.where((NetboxRack.project_id == project) | (NetboxRack.project_id.is_(None)))
        normalized_site = (site_key or "").strip().lower()
        if normalized_site:
            join_on = NetboxRack.site_netbox_id == NetboxSite.netbox_id
            if project is not None:
                join_on = join_on & ((NetboxSite.project_id == project) | (NetboxSite.project_id.is_(None)))
            stmt = stmt.join(NetboxSite, join_on).where(
                ((NetboxSite.slug != None) & NetboxSite.slug.ilike(normalized_site))  # noqa: E711
                | NetboxSite.name.ilike(normalized_site)
                | (NetboxRack.site_netbox_id == _coerce_int(normalized_site))
            )
        if location_id is not None:
            stmt = stmt.where(NetboxRack.location_netbox_id == location_id)
        rows = session.scalars(stmt).all()
        return [self._rack_payload(r) for r in rows]

    def list_manufacturers(self, session: Session, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxManufacturer)
        if project is not None:
            stmt = stmt.where((NetboxManufacturer.project_id == project) | (NetboxManufacturer.project_id.is_(None)))
        rows = session.scalars(stmt).all()
        return [self._manufacturer_payload(r) for r in rows]

    def list_device_roles(self, session: Session, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxDeviceRole)
        if project is not None:
            stmt = stmt.where((NetboxDeviceRole.project_id == project) | (NetboxDeviceRole.project_id.is_(None)))
        rows = session.scalars(stmt).all()
        return [self._role_payload(r) for r in rows]

    def list_device_types(self, session: Session, manufacturer: str | None = None, project_id: Optional[object] = None) -> List[dict]:
        project = self._project(project_id)
        stmt = select(NetboxDeviceType)
        if project is not None:
            stmt = stmt.where((NetboxDeviceType.project_id == project) | (NetboxDeviceType.project_id.is_(None)))
        if manufacturer:
            normalized = manufacturer.strip().lower()
            stmt = stmt.where(
                (NetboxDeviceType.manufacturer_slug.ilike(normalized))
                | (NetboxDeviceType.manufacturer_name.ilike(normalized))
                | (NetboxDeviceType.manufacturer_netbox_id == _coerce_int(normalized))
            )
        rows = session.scalars(stmt).all()
        return [self._device_type_payload(r) for r in rows]

    def _site_payload(self, row: NetboxSite) -> dict:
        return {"id": row.netbox_id, "name": row.name, "slug": row.slug}

    def _location_payload(self, row: NetboxLocation) -> dict:
        site_payload = None
        if row.site_netbox_id or row.site_slug or row.site_name:
            site_payload = {
                "id": row.site_netbox_id,
                "slug": row.site_slug,
                "name": row.site_name,
            }
        return {
            "id": row.netbox_id,
            "name": row.name,
            "slug": row.slug,
            "site_id": row.site_netbox_id,
            "site": site_payload,
            "parent_id": row.parent_netbox_id,
        }

    def _rack_payload(self, row: NetboxRack) -> dict:
        return {
            "id": row.netbox_id,
            "name": row.name,
            "slug": row.slug,
            "site_id": row.site_netbox_id,
            "location_id": row.location_netbox_id,
            "u_height": row.u_height,
        }

    def _manufacturer_payload(self, row: NetboxManufacturer) -> dict:
        return {"id": row.netbox_id, "name": row.name, "slug": row.slug}

    def _role_payload(self, row: NetboxDeviceRole) -> dict:
        return {
            "id": row.netbox_id,
            "name": row.name,
            "slug": row.slug,
            "color": row.color,
        }

    def _device_type_payload(self, row: NetboxDeviceType) -> dict:
        manufacturer = None
        if row.manufacturer_netbox_id or row.manufacturer_name or row.manufacturer_slug:
            manufacturer = {
                "id": row.manufacturer_netbox_id,
                "name": row.manufacturer_name,
                "slug": row.manufacturer_slug,
            }
        return {
            "id": row.netbox_id,
            "model": row.model,
            "slug": row.slug,
            "manufacturer": manufacturer,
            "u_height": row.u_height,
            "subdevice_role": row.subdevice_role,
        }
