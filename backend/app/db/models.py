from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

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


# We normalize devices and ports into their own tables so they can be queried
# independently of the heavy canvas state JSON. Project revisions are incremented on
# each save so API consumers cannot unknowingly overwrite a newer change set.
