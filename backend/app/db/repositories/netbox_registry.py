from __future__ import annotations

import logging
import re
from datetime import datetime
import uuid
from typing import Iterable, List, Optional

from sqlalchemy import func, insert as sa_insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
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

_SLUG_PATTERN = re.compile(r"[^a-z0-9]+")


def _coerce_int(value: object) -> Optional[int]:
    try:
        return int(value)
    except Exception:
        return None


def _slugify(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    slug = _SLUG_PATTERN.sub("-", value.strip().lower()).strip("-")
    return slug or None


def _unique_slug(raw_slug: Optional[str], name_or_model: str, nb_id: int) -> str:
    base = _slugify(raw_slug or name_or_model) or str(nb_id)
    if not base.endswith(f"-{nb_id}"):
        base = f"{base}-{nb_id}"
    return base


def _constraint_name(exc: IntegrityError) -> Optional[str]:
    orig = getattr(exc, "orig", None)
    diag = getattr(orig, "diag", None) if orig is not None else None
    return getattr(diag, "constraint_name", None)


class NetboxRegistryIntegrityError(RuntimeError):
    def __init__(
        self,
        kind: str,
        netbox_id: Optional[int] = None,
        slug: Optional[str] = None,
        name: Optional[str] = None,
        detail: Optional[str] = None,
        constraint: Optional[str] = None,
    ) -> None:
        message = detail or "Integrity error while updating NetBox registry cache"
        super().__init__(message)
        self.kind = kind
        self.netbox_id = netbox_id
        self.slug = slug
        self.name = name
        self.detail = detail
        self.constraint = constraint


class NetboxRegistryRepository:
    def _project(self, project_id: Optional[object]) -> Optional[uuid.UUID]:
        if not project_id:
            return None
        try:
            return uuid.UUID(str(project_id))
        except Exception:
            return None

    def _insert_stmt(self, session: Session, model):
        dialect = session.get_bind().dialect.name
        if dialect == "postgresql":
            return pg_insert(model)
        if dialect == "sqlite":
            return sqlite_insert(model)
        return sa_insert(model)

    def _supports_on_conflict(self, session: Session) -> bool:
        return session.get_bind().dialect.name in ("postgresql", "sqlite")

    def _apply_slug_fallback(
        self,
        session: Session,
        model,
        project: Optional[uuid.UUID],
        slug: Optional[str],
        update_values: dict,
        extra_filters: Optional[list] = None,
    ) -> bool:
        if not slug:
            return False
        stmt = select(model).where(model.project_id == project, model.slug == slug)
        for filter_clause in extra_filters or []:
            stmt = stmt.where(filter_clause)
        existing = session.scalar(stmt)
        if not existing:
            return False
        for key, value in update_values.items():
            if key in {"project_id", "netbox_id"}:
                continue
            setattr(existing, key, value)
        existing.updated_at = datetime.utcnow()
        session.add(existing)
        return True

    def _raise_integrity(
        self,
        kind: str,
        netbox_id: Optional[int],
        slug: Optional[str],
        name: Optional[str],
        exc: IntegrityError,
    ) -> None:
        constraint = _constraint_name(exc)
        logger.error(
            "Integrity error upserting NetBox registry cache",
            exc_info=exc,
            extra={
                "event": "netbox.registry.integrity_error",
                "kind": kind,
                "netbox_id": netbox_id,
                "slug": slug,
                "name": name,
                "constraint": constraint,
                "error": str(exc),
            },
        )
        raise NetboxRegistryIntegrityError(
            kind=kind,
            netbox_id=netbox_id,
            slug=slug,
            name=name,
            detail=str(exc),
            constraint=constraint,
        ) from exc

    def upsert_sites(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = _slugify(row.get("slug") or name)
            values = {"project_id": project, "netbox_id": nb_id, "name": name, "slug": slug}
            update_set = {"name", "slug"}
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxSite).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxSite.project_id, NetboxSite.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxSite).where(
                        NetboxSite.netbox_id == nb_id,
                        NetboxSite.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.name = name
                        existing.slug = slug
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxSite(**values))
                count += 1
            except IntegrityError as exc:
                session.rollback()
                if self._apply_slug_fallback(session, NetboxSite, project, slug, values):
                    count += 1
                    continue
                self._raise_integrity("netbox_sites", nb_id, slug, name, exc)
        return count

    def upsert_locations(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = _slugify(row.get("slug") or name)
            site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
            site_id = _coerce_int(row.get("site_id") or (site_obj or {}).get("id"))
            site_slug = _slugify(row.get("site_slug") or (site_obj or {}).get("slug"))
            site_name = (row.get("site_name") or (site_obj or {}).get("name") or None)
            parent_id = _coerce_int(row.get("parent_id") or row.get("parent"))

            values = {
                "project_id": project,
                "netbox_id": nb_id,
                "name": name,
                "slug": slug,
                "site_netbox_id": site_id,
                "site_slug": site_slug,
                "site_name": site_name,
                "parent_netbox_id": parent_id,
            }
            update_set = {"name", "slug", "site_netbox_id", "site_slug", "site_name", "parent_netbox_id"}
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxLocation).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxLocation.project_id, NetboxLocation.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxLocation).where(
                        NetboxLocation.netbox_id == nb_id,
                        NetboxLocation.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.name = name
                        existing.slug = slug
                        existing.site_netbox_id = site_id
                        existing.site_slug = site_slug
                        existing.site_name = site_name
                        existing.parent_netbox_id = parent_id
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxLocation(**values))
                count += 1
            except IntegrityError as exc:
                session.rollback()
                if self._apply_slug_fallback(
                    session,
                    NetboxLocation,
                    project,
                    slug,
                    values,
                    extra_filters=[NetboxLocation.site_netbox_id == site_id],
                ):
                    count += 1
                    continue
                self._raise_integrity("netbox_locations", nb_id, slug, name, exc)
        return count

    def upsert_racks(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        """
        Idempotently upsert NetBox racks for a project keyed by (project_id, netbox_id).
        """
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = _slugify(row.get("slug") or name)
            site_obj = row.get("site") if isinstance(row.get("site"), dict) else None
            site_id = _coerce_int(row.get("site_id") or (site_obj or {}).get("id"))
            location_obj = row.get("location") if isinstance(row.get("location"), dict) else None
            location_id = _coerce_int(row.get("location_id") or (location_obj or {}).get("id"))
            u_height = _coerce_int(row.get("u_height"))
            values = {
                "project_id": project,
                "netbox_id": nb_id,
                "name": name,
                "slug": slug,
                "site_netbox_id": site_id,
                "location_netbox_id": location_id,
                "u_height": u_height,
            }
            update_set = {"name", "slug", "site_netbox_id", "location_netbox_id", "u_height"}
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxRack).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxRack.project_id, NetboxRack.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxRack).where(
                        NetboxRack.netbox_id == nb_id,
                        NetboxRack.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.name = name
                        existing.slug = slug
                        existing.site_netbox_id = site_id
                        existing.location_netbox_id = location_id
                        existing.u_height = u_height
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxRack(**values))
                count += 1
            except IntegrityError as exc:
                self._raise_integrity("netbox_racks", nb_id, slug, name, exc)
        return count

    def upsert_manufacturers(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = _slugify(row.get("slug") or name)
            values = {"project_id": project, "netbox_id": nb_id, "name": name, "slug": slug}
            update_set = {"name", "slug"}
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxManufacturer).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxManufacturer.project_id, NetboxManufacturer.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxManufacturer).where(
                        NetboxManufacturer.netbox_id == nb_id,
                        NetboxManufacturer.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.name = name
                        existing.slug = slug
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxManufacturer(**values))
                count += 1
            except IntegrityError as exc:
                session.rollback()
                if self._apply_slug_fallback(session, NetboxManufacturer, project, slug, values):
                    count += 1
                    continue
                self._raise_integrity("netbox_manufacturers", nb_id, slug, name, exc)
        return count

    def upsert_device_roles(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            name = (row.get("name") or row.get("slug") or str(nb_id)).strip()
            slug = _slugify(row.get("slug") or name)
            color = (row.get("color") or row.get("colour") or None)
            values = {"project_id": project, "netbox_id": nb_id, "name": name, "slug": slug, "color": color}
            update_set = {"name", "slug", "color"}
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxDeviceRole).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxDeviceRole.project_id, NetboxDeviceRole.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxDeviceRole).where(
                        NetboxDeviceRole.netbox_id == nb_id,
                        NetboxDeviceRole.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.name = name
                        existing.slug = slug
                        existing.color = color
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxDeviceRole(**values))
                count += 1
            except IntegrityError as exc:
                session.rollback()
                if self._apply_slug_fallback(session, NetboxDeviceRole, project, slug, values):
                    count += 1
                    continue
                self._raise_integrity("netbox_device_roles", nb_id, slug, name, exc)
        return count

    def upsert_device_types(self, session: Session, rows: Iterable[dict], project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        count = 0
        for row in rows or []:
            nb_id = _coerce_int(row.get("id") or row.get("netbox_id"))
            if nb_id is None:
                continue
            model = (row.get("model") or row.get("slug") or str(nb_id)).strip()
            raw_slug = row.get("slug")
            slug = _unique_slug(raw_slug, model, nb_id)
            if raw_slug != slug:
                logger.info(
                    "NetBox registry slug collision fixed",
                    extra={
                        "event": "netbox.registry.slug_collision",
                        "netbox_id": nb_id,
                        "raw_slug": raw_slug,
                        "unique_slug": slug,
                        "project_id": project,
                    },
                )
            manufacturer_obj = row.get("manufacturer") if isinstance(row.get("manufacturer"), dict) else None
            manufacturer_id = _coerce_int(row.get("manufacturer_id") or (manufacturer_obj or {}).get("id"))
            manufacturer_name = (row.get("manufacturer_name") or (manufacturer_obj or {}).get("name") or None)
            manufacturer_slug = _slugify(
                row.get("manufacturer_slug") or (manufacturer_obj or {}).get("slug")
            )
            u_height = _coerce_int(row.get("u_height"))
            subdevice_role = row.get("subdevice_role")
            values = {
                "project_id": project,
                "netbox_id": nb_id,
                "model": model,
                "slug": slug,
                "manufacturer_netbox_id": manufacturer_id,
                "manufacturer_name": manufacturer_name,
                "manufacturer_slug": manufacturer_slug,
                "u_height": u_height,
                "subdevice_role": subdevice_role,
            }
            update_set = {
                "model",
                "slug",
                "manufacturer_netbox_id",
                "manufacturer_name",
                "manufacturer_slug",
                "u_height",
                "subdevice_role",
            }
            try:
                if self._supports_on_conflict(session):
                    stmt = self._insert_stmt(session, NetboxDeviceType).values(**values)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[NetboxDeviceType.project_id, NetboxDeviceType.netbox_id],
                        set_={key: getattr(stmt.excluded, key) for key in update_set} | {"updated_at": func.now()},
                    )
                    session.execute(stmt)
                else:
                    stmt = select(NetboxDeviceType).where(
                        NetboxDeviceType.netbox_id == nb_id,
                        NetboxDeviceType.project_id == project,
                    )
                    existing = session.scalar(stmt)
                    if existing:
                        existing.model = model
                        existing.slug = slug
                        existing.manufacturer_netbox_id = manufacturer_id
                        existing.manufacturer_name = manufacturer_name
                        existing.manufacturer_slug = manufacturer_slug
                        existing.u_height = u_height
                        existing.subdevice_role = subdevice_role
                        existing.updated_at = datetime.utcnow()
                        session.add(existing)
                    else:
                        session.add(NetboxDeviceType(**values))
                count += 1
            except IntegrityError as exc:
                session.rollback()
                if self._apply_slug_fallback(session, NetboxDeviceType, project, slug, values):
                    count += 1
                    continue
                self._raise_integrity("netbox_device_types", nb_id, slug, model, exc)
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

    def count_sites(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxSite)
        if project is not None:
            stmt = stmt.where((NetboxSite.project_id == project) | (NetboxSite.project_id.is_(None)))
        return session.scalar(stmt) or 0

    def count_locations(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxLocation)
        if project is not None:
            stmt = stmt.where((NetboxLocation.project_id == project) | (NetboxLocation.project_id.is_(None)))
        return session.scalar(stmt) or 0

    def count_racks(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxRack)
        if project is not None:
            stmt = stmt.where((NetboxRack.project_id == project) | (NetboxRack.project_id.is_(None)))
        return session.scalar(stmt) or 0

    def count_manufacturers(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxManufacturer)
        if project is not None:
            stmt = stmt.where((NetboxManufacturer.project_id == project) | (NetboxManufacturer.project_id.is_(None)))
        return session.scalar(stmt) or 0

    def count_device_roles(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxDeviceRole)
        if project is not None:
            stmt = stmt.where((NetboxDeviceRole.project_id == project) | (NetboxDeviceRole.project_id.is_(None)))
        return session.scalar(stmt) or 0

    def count_device_types(self, session: Session, project_id: Optional[object] = None) -> int:
        project = self._project(project_id)
        stmt = select(func.count()).select_from(NetboxDeviceType)
        if project is not None:
            stmt = stmt.where((NetboxDeviceType.project_id == project) | (NetboxDeviceType.project_id.is_(None)))
        return session.scalar(stmt) or 0
