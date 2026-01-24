# backend/app/sotdb/__init__.py
"""
SoT-DB (Source of Truth Database) - Leonardo's internal NetBox-like registry.

This module provides a self-contained infrastructure management database
that replicates NetBox functionality, allowing Leonardo to operate independently
of external NetBox instances.
"""

from .router import router
from .models import (
    SotSite,
    SotLocation,
    SotRack,
    SotManufacturer,
    SotDeviceRole,
    SotDeviceType,
    SotDevice,
    SotInterfaceTemplate,
    SotRearPortTemplate,
    SotFrontPortTemplate,
)

__all__ = [
    "router",
    "SotSite",
    "SotLocation",
    "SotRack",
    "SotManufacturer",
    "SotDeviceRole",
    "SotDeviceType",
    "SotDevice",
    "SotInterfaceTemplate",
    "SotRearPortTemplate",
    "SotFrontPortTemplate",
]
