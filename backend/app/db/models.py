from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy import (
    TIMESTAMP,
    Boolean,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_id: Mapped[str | None] = mapped_column(String, nullable=True)
    shared_with: Mapped[Any] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    revision: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    state: Mapped["ProjectState"] = relationship(
        back_populates="project", cascade="all, delete-orphan", uselist=False
    )
    devices: Mapped[list["Device"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class ProjectState(Base):
    __tablename__ = "project_state"

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    # The full canvas state can be large and nested; JSONB keeps it queryable while
    # allowing us to preserve the existing flexible shape that the frontend expects.
    state_json: Mapped[Any] = mapped_column(JSONB, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="state")


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    type: Mapped[str | None] = mapped_column(String, nullable=True)
    role: Mapped[str | None] = mapped_column(String, nullable=True)
    manufacturer: Mapped[str | None] = mapped_column(String, nullable=True)
    model: Mapped[str | None] = mapped_column(String, nullable=True)
    device_type_slug: Mapped[str | None] = mapped_column(String, nullable=True)
    color: Mapped[str | None] = mapped_column(String, nullable=True)
    x: Mapped[int | None] = mapped_column(Integer, nullable=True)
    y: Mapped[int | None] = mapped_column(Integer, nullable=True)
    w: Mapped[int | None] = mapped_column(Integer, nullable=True)
    h: Mapped[int | None] = mapped_column(Integer, nullable=True)
    netbox_device_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_netbox_sync_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))

    project: Mapped[Project] = relationship(back_populates="devices")
    ports: Mapped[list["Port"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )

    __table_args__ = (Index("idx_devices_project", "project_id"),)


class Port(Base):
    __tablename__ = "ports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    device_id: Mapped[str] = mapped_column(String, ForeignKey("devices.id", ondelete="CASCADE"), index=True)
    name: Mapped[str | None] = mapped_column(String, nullable=True)
    type: Mapped[str | None] = mapped_column(String, nullable=True)
    direction: Mapped[str | None] = mapped_column(String, nullable=True)
    comment_in: Mapped[str | None] = mapped_column(Text, nullable=True)
    comment_out: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(
        Enum("leonardo", "netbox", name="port_source"), nullable=False, default="leonardo"
    )
    netbox_object_type: Mapped[str | None] = mapped_column(String, nullable=True)
    netbox_object_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    device: Mapped[Device] = relationship(back_populates="ports")

    __table_args__ = (Index("idx_ports_device", "device_id"),)


class Presence(Base):
    __tablename__ = "presence"

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(String, primary_key=True)
    last_seen: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False, index=True
    )
    cursor: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    __table_args__ = (
        UniqueConstraint("project_id", "user_id", name="uq_presence_project_user"),
        Index("idx_presence_project", "project_id"),
    )


class NetboxSite(Base):
    __tablename__ = "netbox_sites"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("project_id", "netbox_id", name="uq_netbox_sites_project_netbox"),
        UniqueConstraint("project_id", "slug", name="uq_netbox_sites_project_slug"),
    )


class NetboxLocation(Base):
    __tablename__ = "netbox_locations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    site_netbox_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    site_slug: Mapped[str | None] = mapped_column(String, nullable=True)
    site_name: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_netbox_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("project_id", "netbox_id", name="uq_netbox_locations_project_netbox"),
        UniqueConstraint("project_id", "slug", "site_netbox_id", name="uq_netbox_locations_slug_site"),
    )


class NetboxRack(Base):
    __tablename__ = "netbox_racks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    site_netbox_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    location_netbox_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    u_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        sa.UniqueConstraint(
            "project_id",
            "netbox_id",
            name="uq_netbox_racks_project_netbox_id",
        ),
    )


class NetboxManufacturer(Base):
    __tablename__ = "netbox_manufacturers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("project_id", "netbox_id", name="uq_netbox_manufacturers_project_netbox"),
        UniqueConstraint("project_id", "slug", name="uq_netbox_manufacturers_slug"),
    )


class NetboxDeviceRole(Base):
    __tablename__ = "netbox_device_roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    color: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("project_id", "netbox_id", name="uq_netbox_device_roles_project_netbox"),
        UniqueConstraint("project_id", "slug", name="uq_netbox_device_roles_slug"),
    )


class NetboxDeviceType(Base):
    __tablename__ = "netbox_device_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    netbox_id: Mapped[int] = mapped_column(Integer, nullable=False)
    model: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str | None] = mapped_column(String, nullable=True)
    manufacturer_netbox_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    manufacturer_name: Mapped[str | None] = mapped_column(String, nullable=True)
    manufacturer_slug: Mapped[str | None] = mapped_column(String, nullable=True)
    u_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    subdevice_role: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("project_id", "netbox_id", name="uq_netbox_device_types_project_netbox"),
        UniqueConstraint("project_id", "slug", name="uq_netbox_device_types_slug"),
    )


# ---------------------------------------------------------------------------
# Phase 2 Collaboration: Operation Log for Operational Transform (OT)
# ---------------------------------------------------------------------------


class Operation(Base):
    """
    Operation log for Operational Transform (OT) collaboration.

    Instead of full-state replacement, clients send discrete operations
    that can be transformed and merged for conflict-free multi-user editing.
    """

    __tablename__ = "operations"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[str] = mapped_column(String, nullable=False)

    # Operation metadata
    op_type: Mapped[str] = mapped_column(String(50), nullable=False)  # e.g., "device.move"
    target_id: Mapped[str] = mapped_column(String, nullable=False)  # deviceId, connectionId, etc.
    canvas: Mapped[str | None] = mapped_column(String(50), nullable=True)  # "master", "video", etc.

    # Operation payload (flexible JSON)
    payload: Mapped[Any] = mapped_column(JSONB, nullable=False)

    # Ordering and deduplication
    client_seq: Mapped[int] = mapped_column(Integer, nullable=False)  # Client-side sequence number
    server_seq: Mapped[int] = mapped_column(
        Integer, sa.Identity(always=False), nullable=False
    )  # Global ordering via auto-increment
    base_version: Mapped[int] = mapped_column(Integer, nullable=False)  # Project version when op was created
    timestamp: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index("idx_operations_project_seq", "project_id", "server_seq"),
        Index("idx_operations_project_time", "project_id", "timestamp"),
        UniqueConstraint("project_id", "user_id", "client_seq", name="uq_operations_client_seq"),
    )


# We normalize devices and ports into their own tables so they can be queried
# independently of the heavy canvas state JSON. Project revisions are incremented on
# each save so API consumers cannot unknowingly overwrite a newer change set.
