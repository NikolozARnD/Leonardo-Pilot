from __future__ import annotations

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..models import Device, Port, Presence, Project, ProjectState

logger = logging.getLogger("leonardo.db.projects")


class RevisionConflict(Exception):
    pass


class ProjectsRepository:
    def _parse_ts(self, value: Any) -> datetime:
        if isinstance(value, datetime):
            return value
        if isinstance(value, str):
            try:
                return datetime.fromisoformat(value)
            except ValueError:
                pass
        return datetime.now(timezone.utc)

    def to_dict(self, project: Project) -> Dict[str, Any]:
        state_json = project.state.state_json if project.state else {}
        return {
            "id": str(project.id),
            "name": project.name,
            "ownerId": project.owner_id,
            "sharedWith": project.shared_with or [],
            "createdAt": project.created_at.isoformat(),
            "updatedAt": project.updated_at.isoformat() if project.updated_at else None,
            "revision": project.revision,
            "state": state_json or {},
            # Use revision as the version - it's incremented on each save
            "version": project.revision,
        }

    def list_projects(self, session: Session) -> List[Dict[str, Any]]:
        stmt = select(Project).options(selectinload(Project.state))
        rows = session.execute(stmt).scalars().all()
        return [self.to_dict(p) for p in rows]

    def get_project(self, session: Session, project_id: str) -> Dict[str, Any] | None:
        try:
            pid = uuid.UUID(project_id)
        except ValueError:
            return None
        project = session.get(Project, pid, options=[selectinload(Project.state)])
        if not project:
            return None
        return self.to_dict(project)

    def upsert_project(
        self, session: Session, project: Dict[str, Any], *, sync_devices: bool = True
    ) -> Dict[str, Any]:
        project_id = uuid.UUID(str(project["id"]))
        existing = session.get(Project, project_id)
        incoming_revision = int(project.get("revision") or (existing.revision if existing else 0) or 0)

        if existing and incoming_revision != existing.revision:
            raise RevisionConflict("Project revision mismatch")

        revision = (existing.revision if existing else 0) + 1
        now = datetime.now(timezone.utc)
        created_at = self._parse_ts(project.get("createdAt") or now)
        updated_at = self._parse_ts(project.get("updatedAt") or now)

        if existing:
            existing.name = project.get("name")
            existing.owner_id = project.get("ownerId")
            existing.shared_with = project.get("sharedWith") or []
            existing.updated_at = updated_at or now
            existing.revision = revision
        else:
            existing = Project(
                id=project_id,
                name=project.get("name"),
                owner_id=project.get("ownerId"),
                shared_with=project.get("sharedWith") or [],
                created_at=created_at,
                updated_at=updated_at,
                revision=revision,
            )
            session.add(existing)

        state_payload = project.get("state") or {}
        state_row = existing.state or ProjectState(project_id=project_id)
        state_row.state_json = state_payload
        state_row.updated_at = now
        existing.state = state_row
        session.add(state_row)

        if sync_devices:
            self._sync_devices(session, project_id, state_payload)
        session.commit()
        session.refresh(existing)
        return self.to_dict(existing)

    def sync_devices_for_project(self, session: Session, project_id: str, state: Dict[str, Any]) -> None:
        """Sync device/port rows from state JSON. Can be called separately from upsert."""
        try:
            pid = uuid.UUID(str(project_id))
        except ValueError:
            return
        self._sync_devices(session, pid, state)
        session.commit()

    def delete_project(self, session: Session, project_id: str) -> None:
        try:
            pid = uuid.UUID(project_id)
        except ValueError:
            return
        project = session.get(Project, pid)
        if not project:
            return
        session.delete(project)
        session.commit()

    def _sync_devices(self, session: Session, project_id: uuid.UUID, state: Dict[str, Any]) -> None:
        devices = state.get("devices") or []
        seen_devices: set[str] = set()
        for device in devices:
            device_id = str(device.get("id"))
            if not device_id:
                continue
            seen_devices.add(device_id)
            row = session.get(Device, device_id)
            if not row:
                row = Device(id=device_id, project_id=project_id)
            row.type = device.get("type")
            row.role = device.get("role")
            row.manufacturer = device.get("manufacturer")
            row.model = device.get("model")
            row.device_type_slug = device.get("deviceTypeSlug")
            row.color = device.get("color")
            row.x = device.get("x")
            row.y = device.get("y")
            row.w = device.get("w")
            row.h = device.get("h")
            row.netbox_device_id = device.get("netboxDeviceId")
            row.last_netbox_sync_at = device.get("lastNetboxSyncAt")
            row.project_id = project_id
            session.add(row)

            self._sync_ports(session, row, device)

        # Remove devices no longer present
        stale_query = session.query(Device).filter(Device.project_id == project_id)
        if seen_devices:
            stale_query = stale_query.filter(Device.id.notin_(seen_devices))
        stale_devices = stale_query.all()
        for stale in stale_devices:
            session.delete(stale)

    def _sync_ports(self, session: Session, device: Device, device_payload: Dict[str, Any]) -> None:
        ports = device_payload.get("ports") or []
        seen_ports: set[uuid.UUID] = set()
        for port in ports:
            port_id = port.get("id") or uuid.uuid4()
            try:
                parsed_port_id = uuid.UUID(str(port_id))
            except ValueError:
                parsed_port_id = uuid.uuid4()
            seen_ports.add(parsed_port_id)
            row = session.get(Port, parsed_port_id)
            if not row:
                row = Port(id=parsed_port_id, device_id=device.id)
            row.device_id = device.id
            row.name = port.get("name")
            row.type = port.get("type")
            row.direction = port.get("direction")
            row.comment_in = port.get("commentIn")
            row.comment_out = port.get("commentOut")
            row.source = (port.get("source") or "leonardo").lower()

            kind = port.get("kind") or port.get("netboxObjectType") or port.get("netbox_object_type")
            if isinstance(kind, str):
                kind = kind.lower()
            row.netbox_object_type = kind
            row.netbox_object_id = (
                port.get("netboxTemplateId")
                or port.get("netbox_object_id")
                or port.get("netboxObjectId")
            )
            session.add(row)

        stale_query = session.query(Port).filter(Port.device_id == device.id)
        if seen_ports:
            stale_query = stale_query.filter(Port.id.notin_(seen_ports))
        stale_ports = stale_query.all()
        for stale in stale_ports:
            session.delete(stale)


class PresenceRepository:
    def heartbeat(self, session: Session, project_id: str, user_id: str, cursor: Any | None = None) -> None:
        try:
            pid = uuid.UUID(project_id)
        except ValueError:
            return
        now = datetime.now(timezone.utc)
        existing = session.get(Presence, (pid, user_id))
        if existing:
            existing.last_seen = now
            if cursor is not None:
                existing.cursor = cursor
            existing.active = True
            session.add(existing)
        else:
            session.add(
                Presence(project_id=pid, user_id=user_id, last_seen=now, cursor=cursor, active=True)
            )
        session.commit()

    def list_recent(self, session: Session, project_id: str, cutoff: datetime) -> List[Dict[str, Any]]:
        try:
            pid = uuid.UUID(project_id)
        except ValueError:
            return []
        stmt = (
            select(Presence)
            .where(Presence.project_id == pid)
            .where(Presence.last_seen >= cutoff)
            .order_by(Presence.last_seen.desc())
        )
        rows = session.execute(stmt).scalars().all()
        return [
            {
                "userId": row.user_id,
                "lastSeen": row.last_seen.isoformat(),
                "cursor": row.cursor,
            }
            for row in rows
        ]

    def prune(self, session: Session, project_id: str, cutoff: datetime) -> None:
        try:
            pid = uuid.UUID(project_id)
        except ValueError:
            return
        session.query(Presence).filter(Presence.project_id == pid, Presence.last_seen < cutoff).delete()
        session.commit()
