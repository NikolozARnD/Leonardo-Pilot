# backend/app/sotdb/models.py
"""
SQLAlchemy models for Leonardo's internal SoT-DB (Source of Truth Database).

These models replicate NetBox's core entity structure:
- Sites, Locations, Racks
- Manufacturers, Device Roles, Device Types
- Devices with interfaces and ports
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Any, Optional

from sqlalchemy import (
    TIMESTAMP,
    Boolean,
    Float,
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


class SotBase(DeclarativeBase):
    """Base class for all SoT-DB models."""
    pass


def _slugify(value: Optional[str]) -> Optional[str]:
    """Convert a string to a URL-friendly slug."""
    if not value:
        return None
    slug = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return slug or None


class SotSite(SotBase):
    """
    A Site represents a physical location (building, campus, data center).
    Equivalent to NetBox's Site model.
    """
    __tablename__ = "sot_sites"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    physical_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float | None] = mapped_column(nullable=True)
    longitude: Mapped[float | None] = mapped_column(nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    locations: Mapped[list["SotLocation"]] = relationship(
        back_populates="site", cascade="all, delete-orphan"
    )
    racks: Mapped[list["SotRack"]] = relationship(
        back_populates="site", cascade="all, delete-orphan"
    )
    devices: Mapped[list["SotDevice"]] = relationship(
        back_populates="site", cascade="save-update, merge"
    )

    __table_args__ = (
        Index("idx_sot_sites_slug", "slug"),
        Index("idx_sot_sites_name", "name"),
    )


class SotLocation(SotBase):
    """
    A Location represents a specific area within a Site (room, floor, cage).
    Equivalent to NetBox's Location model.
    """
    __tablename__ = "sot_locations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), nullable=False)
    site_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_sites.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_locations.id", ondelete="SET NULL"), nullable=True
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    site: Mapped["SotSite"] = relationship(back_populates="locations")
    parent: Mapped["SotLocation | None"] = relationship(
        "SotLocation", remote_side="SotLocation.id", back_populates="children"
    )
    children: Mapped[list["SotLocation"]] = relationship(
        "SotLocation", back_populates="parent"
    )
    racks: Mapped[list["SotRack"]] = relationship(
        back_populates="location", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("site_id", "slug", name="uq_sot_locations_site_slug"),
        Index("idx_sot_locations_site", "site_id"),
    )


class SotRack(SotBase):
    """
    A Rack represents a physical equipment rack.
    Equivalent to NetBox's Rack model.
    """
    __tablename__ = "sot_racks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), nullable=False)
    site_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_sites.id", ondelete="CASCADE"), nullable=False, index=True
    )
    location_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_locations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    u_height: Mapped[int] = mapped_column(Integer, default=42, nullable=False)
    width: Mapped[int] = mapped_column(Integer, default=19, nullable=False)  # inches
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    serial: Mapped[str | None] = mapped_column(String(255), nullable=True)
    asset_tag: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    site: Mapped["SotSite"] = relationship(back_populates="racks")
    location: Mapped["SotLocation | None"] = relationship(back_populates="racks")
    devices: Mapped[list["SotDevice"]] = relationship(
        back_populates="rack",  # No cascade delete — FK ondelete="SET NULL" handles it
    )

    __table_args__ = (
        UniqueConstraint("site_id", "name", name="uq_sot_racks_site_name"),
        Index("idx_sot_racks_site", "site_id"),
        Index("idx_sot_racks_location", "location_id"),
    )


class SotManufacturer(SotBase):
    """
    A Manufacturer represents an equipment manufacturer/vendor.
    Equivalent to NetBox's Manufacturer model.
    """
    __tablename__ = "sot_manufacturers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    slug: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    device_types: Mapped[list["SotDeviceType"]] = relationship(
        back_populates="manufacturer", cascade="all, delete-orphan"
    )

    __table_args__ = (
        Index("idx_sot_manufacturers_slug", "slug"),
    )


class SotDeviceRole(SotBase):
    """
    A Device Role categorizes devices by function (e.g., router, switch, camera).
    Equivalent to NetBox's DeviceRole model.
    """
    __tablename__ = "sot_device_roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    slug: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    color: Mapped[str] = mapped_column(String(6), default="9e9e9e", nullable=False)  # hex color
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    vm_role: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    devices: Mapped[list["SotDevice"]] = relationship(
        back_populates="role", cascade="save-update, merge"
    )

    __table_args__ = (
        Index("idx_sot_device_roles_slug", "slug"),
    )


class SotDeviceType(SotBase):
    """
    A Device Type represents a model of equipment from a manufacturer.
    Equivalent to NetBox's DeviceType model.
    """
    __tablename__ = "sot_device_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    manufacturer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_manufacturers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    model: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), nullable=False)
    part_number: Mapped[str | None] = mapped_column(String(255), nullable=True)
    u_height: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    is_full_depth: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    subdevice_role: Mapped[str | None] = mapped_column(String(50), nullable=True)  # "parent", "child", or null
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    physical_width: Mapped[float | None] = mapped_column(Float, nullable=True)
    physical_height: Mapped[float | None] = mapped_column(Float, nullable=True)
    canvas_width: Mapped[float | None] = mapped_column(Float, nullable=True)
    canvas_height: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight: Mapped[float | None] = mapped_column(Float, nullable=True)
    front_image: Mapped[str | None] = mapped_column(String(512), nullable=True)  # relative path in config dir
    rear_image: Mapped[str | None] = mapped_column(String(512), nullable=True)   # relative path in config dir
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    manufacturer: Mapped["SotManufacturer"] = relationship(back_populates="device_types")
    devices: Mapped[list["SotDevice"]] = relationship(
        back_populates="device_type", cascade="save-update, merge"
    )
    interface_templates: Mapped[list["SotInterfaceTemplate"]] = relationship(
        back_populates="device_type", cascade="all, delete-orphan"
    )
    rear_port_templates: Mapped[list["SotRearPortTemplate"]] = relationship(
        back_populates="device_type", cascade="all, delete-orphan"
    )
    front_port_templates: Mapped[list["SotFrontPortTemplate"]] = relationship(
        back_populates="device_type", cascade="all, delete-orphan"
    )
    device_bay_templates: Mapped[list["SotDeviceBayTemplate"]] = relationship(
        back_populates="device_type", cascade="all, delete-orphan"
    )
    module_bay_templates: Mapped[list["SotModuleBayTemplate"]] = relationship(
        back_populates="device_type", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("manufacturer_id", "slug", name="uq_sot_device_types_mfr_slug"),
        Index("idx_sot_device_types_manufacturer", "manufacturer_id"),
    )


class SotDevice(SotBase):
    """
    A Device represents a physical piece of equipment.
    Equivalent to NetBox's Device model.
    """
    __tablename__ = "sot_devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    role_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_roles.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    site_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_sites.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    location_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_locations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    rack_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_racks.id", ondelete="SET NULL"), nullable=True, index=True
    )
    position: Mapped[int | None] = mapped_column(Integer, nullable=True)  # rack unit position
    face: Mapped[str | None] = mapped_column(String(10), nullable=True)  # "front" or "rear"
    parent_device_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_devices.id", ondelete="SET NULL"), nullable=True
    )
    bay_role: Mapped[str | None] = mapped_column(String(50), nullable=True)  # "frame", "holder", "bay", "card", "module", or null
    bay_capacity: Mapped[int | None] = mapped_column(Integer, nullable=True)  # number of slots for frame/holder (1-20)
    slot_number: Mapped[int | None] = mapped_column(Integer, nullable=True)  # slot position when installed in a frame/holder (1-based)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    serial: Mapped[str | None] = mapped_column(String(255), nullable=True)
    asset_tag: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    config_file: Mapped[str | None] = mapped_column(String(512), nullable=True)
    # Link to Leonardo project device if exported
    leonardo_device_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    leonardo_project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    device_type: Mapped["SotDeviceType"] = relationship(back_populates="devices")
    role: Mapped["SotDeviceRole"] = relationship(back_populates="devices")
    site: Mapped["SotSite"] = relationship(back_populates="devices")
    location: Mapped["SotLocation | None"] = relationship()
    rack: Mapped["SotRack | None"] = relationship(back_populates="devices")
    parent_device: Mapped["SotDevice | None"] = relationship(
        "SotDevice", remote_side="SotDevice.id", back_populates="child_devices"
    )
    child_devices: Mapped[list["SotDevice"]] = relationship(
        "SotDevice", back_populates="parent_device"
    )
    interfaces: Mapped[list["SotInterface"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )
    rear_ports: Mapped[list["SotRearPort"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )
    front_ports: Mapped[list["SotFrontPort"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )
    licenses: Mapped[list["SotDeviceLicense"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("site_id", "name", name="uq_sot_devices_site_name"),
        Index("idx_sot_devices_device_type", "device_type_id"),
        Index("idx_sot_devices_role", "role_id"),
        Index("idx_sot_devices_site", "site_id"),
        Index("idx_sot_devices_rack", "rack_id"),
    )


class SotInterfaceTemplate(SotBase):
    """
    Interface template for a device type.
    Equivalent to NetBox's InterfaceTemplate model.
    """
    __tablename__ = "sot_interface_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)  # e.g., "1000base-t", "sdi"
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device_type: Mapped["SotDeviceType"] = relationship(back_populates="interface_templates")

    __table_args__ = (
        UniqueConstraint("device_type_id", "name", name="uq_sot_interface_templates_dt_name"),
    )


class SotRearPortTemplate(SotBase):
    """
    Rear port template for a device type.
    Equivalent to NetBox's RearPortTemplate model.
    """
    __tablename__ = "sot_rear_port_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    positions: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device_type: Mapped["SotDeviceType"] = relationship(back_populates="rear_port_templates")

    __table_args__ = (
        UniqueConstraint("device_type_id", "name", name="uq_sot_rear_port_templates_dt_name"),
    )


class SotFrontPortTemplate(SotBase):
    """
    Front port template for a device type.
    Equivalent to NetBox's FrontPortTemplate model.
    """
    __tablename__ = "sot_front_port_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    rear_port_template_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_rear_port_templates.id", ondelete="SET NULL"), nullable=True
    )
    rear_port_position: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device_type: Mapped["SotDeviceType"] = relationship(back_populates="front_port_templates")

    __table_args__ = (
        UniqueConstraint("device_type_id", "name", name="uq_sot_front_port_templates_dt_name"),
    )


class SotDeviceBayTemplate(SotBase):
    """
    Device bay template for parent device types.
    Equivalent to NetBox's DeviceBayTemplate model.
    """
    __tablename__ = "sot_device_bay_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device_type: Mapped["SotDeviceType"] = relationship(back_populates="device_bay_templates")

    __table_args__ = (
        UniqueConstraint("device_type_id", "name", name="uq_sot_device_bay_templates_dt_name"),
    )


class SotModuleBayTemplate(SotBase):
    """
    Module bay template for device types that accept modules.
    Equivalent to NetBox's ModuleBayTemplate model.
    """
    __tablename__ = "sot_module_bay_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device_type: Mapped["SotDeviceType"] = relationship(back_populates="module_bay_templates")

    __table_args__ = (
        UniqueConstraint("device_type_id", "name", name="uq_sot_module_bay_templates_dt_name"),
    )


class SotInterface(SotBase):
    """
    An interface on a device (network port, SDI port, etc.).
    Equivalent to NetBox's Interface model.
    """
    __tablename__ = "sot_interfaces"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_devices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    direction: Mapped[str | None] = mapped_column(String(10), nullable=True)  # IN, OUT, BIDI
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device: Mapped["SotDevice"] = relationship(back_populates="interfaces")


class SotRearPort(SotBase):
    """
    A rear port on a device (typically patch panels).
    Equivalent to NetBox's RearPort model.
    """
    __tablename__ = "sot_rear_ports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_devices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    direction: Mapped[str | None] = mapped_column(String(10), nullable=True)  # IN, OUT, BIDI
    positions: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device: Mapped["SotDevice"] = relationship(back_populates="rear_ports")


class SotFrontPort(SotBase):
    """
    A front port on a device (typically patch panels).
    Equivalent to NetBox's FrontPort model.
    """
    __tablename__ = "sot_front_ports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_devices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str | None] = mapped_column(String(50), nullable=True)  # signal kind: video, audio, sync, communication, ip, fiber, control, power
    direction: Mapped[str | None] = mapped_column(String(10), nullable=True)  # IN, OUT, BIDI
    rear_port_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("sot_rear_ports.id", ondelete="SET NULL"), nullable=True
    )
    rear_port_position: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device: Mapped["SotDevice"] = relationship(back_populates="front_ports")


class SotDeviceLicense(SotBase):
    """
    A software/hardware license installed on a device.
    Tracks product codes, model identifiers, and license descriptions
    so operators know which licenses are currently active on each device.
    """
    __tablename__ = "sot_device_licenses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_devices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    product_code: Mapped[str | None] = mapped_column(String(255), nullable=True)  # Model/Product code
    model: Mapped[str | None] = mapped_column(String(255), nullable=True)  # Model identifier
    license_name: Mapped[str] = mapped_column(String(255), nullable=False)  # License name / description
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )

    device: Mapped["SotDevice"] = relationship(back_populates="licenses")

    __table_args__ = (
        Index("idx_sot_device_licenses_device", "device_id"),
    )


class SotLicense(SotBase):
    """
    A license catalog entry (product code, model, license name).
    Equivalent to SotDeviceType but for licenses.
    Users can assign catalog licenses to devices.
    """
    __tablename__ = "sot_licenses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    product_code: Mapped[str | None] = mapped_column(String(255), nullable=True)
    model: Mapped[str | None] = mapped_column(String(255), nullable=True)
    license_name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )


class SotCable(SotBase):
    """
    A cable connection between two endpoints.
    Equivalent to NetBox's Cable model.
    Scoped per project so each Leonardo project maintains its own cable registry.
    """
    __tablename__ = "sot_cables"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str | None] = mapped_column(String(50), nullable=True)  # e.g., "sdi", "fiber-sm"
    status: Mapped[str] = mapped_column(String(50), default="connected", nullable=False)
    color: Mapped[str | None] = mapped_column(String(6), nullable=True)  # hex color
    length: Mapped[float | None] = mapped_column(nullable=True)
    length_unit: Mapped[str | None] = mapped_column(String(10), nullable=True)  # "m", "ft"
    # Termination A
    termination_a_type: Mapped[str] = mapped_column(String(50), nullable=False)  # "interface", "front_port", "rear_port"
    termination_a_id: Mapped[int] = mapped_column(Integer, nullable=False)
    # Termination B
    termination_b_type: Mapped[str] = mapped_column(String(50), nullable=False)
    termination_b_id: Mapped[int] = mapped_column(Integer, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        Index("idx_sot_cables_project_id", "project_id"),
        Index("idx_sot_cables_term_a", "termination_a_type", "termination_a_id"),
        Index("idx_sot_cables_term_b", "termination_b_type", "termination_b_id"),
        UniqueConstraint("project_id", "label", name="uq_sot_cables_project_label"),
    )


class SotDeviceSnapshot(SotBase):
    """
    A snapshot of a device's visual layout on canvas, tied to a device type.
    Stores size, ports, port separators, and comments so that this visual
    configuration can be loaded onto any device of the same type.
    """
    __tablename__ = "sot_device_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    device_type_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("sot_device_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    data: Mapped[dict] = mapped_column(JSONB, nullable=False)  # { w, h, ports, portSeparators, comments }
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    device_type: Mapped["SotDeviceType"] = relationship()

    __table_args__ = (
        Index("idx_sot_device_snapshots_device_type", "device_type_id"),
    )


class NetworkSwitch(SotBase):
    """
    Tracks devices designated as network switches for the Network Configurator Tool.
    Stores network configuration and status for switch management.
    """
    __tablename__ = "network_switches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    project_id: Mapped[str] = mapped_column(String(255), nullable=False, default="default", index=True)

    # Network configuration
    management_ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    gateway: Mapped[str | None] = mapped_column(String(45), nullable=True)
    subnet: Mapped[str | None] = mapped_column(String(45), nullable=True)
    hostname: Mapped[str | None] = mapped_column(String(255), nullable=True)
    loopback_ip: Mapped[str | None] = mapped_column(String(45), nullable=True)

    # Status tracking
    status: Mapped[str] = mapped_column(String(50), default="pending", nullable=False)
    vlan_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ports_configured: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_ports: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("device_id", "project_id", name="uq_network_switches_device_project"),
        Index("idx_network_switches_status", "status"),
    )
