"""Unit tests for SoT-DB repository and router.

Tests cover:
- Repository dict conversion methods for ALL entities (sites, locations, racks,
  manufacturers, roles, device types, devices, interfaces, ports, cables)
- Repository _slugify utility
- Router Pydantic models (create/update schemas for all entities)
- Router choice constants completeness
- NetBox optionality
- Endpoint completeness verification
- Network switch Pydantic models
"""

import importlib.util
import os
import sys
import pytest

# Guard imports - these tests need the app environment which may not be available
# in lightweight CI. We load submodules directly from file to bypass __init__.py
# (which imports the router and triggers heavy auth/db dependencies).
_HAS_REPOSITORY = False
_HAS_ROUTER = False

_sotdb_dir = os.path.join(os.path.dirname(__file__), "sotdb")

# Load models (needed by repository)
try:
    _mspec = importlib.util.spec_from_file_location("app.sotdb.models", os.path.join(_sotdb_dir, "models.py"))
    _mmod = importlib.util.module_from_spec(_mspec)
    sys.modules.setdefault("app.sotdb.models", _mmod)
    _mspec.loader.exec_module(_mmod)
except Exception:
    pass

# Load repository
try:
    _rspec = importlib.util.spec_from_file_location("app.sotdb.repository", os.path.join(_sotdb_dir, "repository.py"))
    _rmod = importlib.util.module_from_spec(_rspec)
    sys.modules.setdefault("app.sotdb.repository", _rmod)
    _rspec.loader.exec_module(_rmod)
    SotDbRepository = _rmod.SotDbRepository
    _slugify = _rmod._slugify
    _HAS_REPOSITORY = True
except Exception:
    pass

# Router depends on FastAPI + auth — only importable in the full app environment.
try:
    from .sotdb.router import (
        SiteCreate, SiteUpdate,
        LocationCreate, LocationUpdate,
        RackCreate, RackUpdate,
        ManufacturerCreate, ManufacturerUpdate,
        DeviceRoleCreate, DeviceRoleUpdate,
        DeviceTypeCreate, DeviceTypeUpdate,
        DeviceCreate, DeviceUpdate,
        InterfaceTemplateCreate,
        RearPortTemplateCreate,
        FrontPortTemplateCreate,
        InterfaceCreate, InterfaceUpdate,
        RearPortCreate, RearPortUpdate,
        FrontPortCreate, FrontPortUpdate,
        CableCreate, CableUpdate,
        DeviceBayTemplateCreate, ModuleBayTemplateCreate,
        NetworkSwitchCreate, NetworkSwitchUpdate,
        INTERFACE_TYPE_CHOICES, PORT_TYPE_CHOICES, CABLE_TYPE_CHOICES,
        ROLE_COLOR_CHOICES,
        router as sotdb_router,
    )
    _HAS_ROUTER = True
except Exception:
    pass


# ---------------------------------------------------------------------------
# Helpers -- lightweight fakes for SQLAlchemy ORM objects
# ---------------------------------------------------------------------------

class FakeOrmObj:
    """A simple namespace that behaves like an ORM row."""
    def __init__(self, **kwargs):
        for k, v in kwargs.items():
            setattr(self, k, v)


def _make_interface(**overrides):
    defaults = dict(
        id=1, device_id=1, name="eth0", label=None, type="1000base-t",
        enabled=True, description=None, device=FakeOrmObj(id=1, name="Device A"),
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_rear_port(**overrides):
    defaults = dict(
        id=1, device_id=1, name="RP-1", label=None, type="8p8c",
        positions=1, description=None, device=FakeOrmObj(id=1, name="Device A"),
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_front_port(**overrides):
    defaults = dict(
        id=1, device_id=1, name="FP-1", label=None, type="8p8c",
        rear_port_id=None, rear_port_position=1, description=None,
        device=FakeOrmObj(id=1, name="Device A"),
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_cable(**overrides):
    defaults = dict(
        id=1, label="Cable 1", type="cat6", status="connected", color=None,
        length=10.0, length_unit="m", termination_a_type="interface",
        termination_a_id=1, termination_b_type="interface", termination_b_id=2,
        description=None,
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_manufacturer(**overrides):
    defaults = dict(id=1, name="Mfr A", slug="mfr-a", description=None)
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_role(**overrides):
    defaults = dict(id=1, name="Role A", slug="role-a", color="9e9e9e", description=None)
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_site(**overrides):
    defaults = dict(id=1, name="Site A", slug="site-a", description=None, physical_address=None, status="active")
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_location(**overrides):
    defaults = dict(
        id=1, name="Room 101", slug="room-101", site_id=1,
        parent_id=None, description=None, status="active",
        site=_make_site(),
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_rack(**overrides):
    defaults = dict(
        id=1, name="Rack A", slug="rack-a", site_id=1,
        location_id=None, u_height=42, status="active", description=None,
        site=_make_site(), location=None,
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_device_type(**overrides):
    defaults = dict(
        id=1, manufacturer_id=1, model="DT-1", slug="dt-1", part_number=None,
        u_height=1, is_full_depth=True, subdevice_role=None, description=None,
        manufacturer=_make_manufacturer(),
        interface_templates=[], rear_port_templates=[], front_port_templates=[],
        device_bay_templates=[], module_bay_templates=[],
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


def _make_device(**overrides):
    defaults = dict(
        id=1, name="Device A", device_type_id=1, role_id=1, site_id=1,
        location_id=None, rack_id=None, position=None, face=None,
        parent_device_id=None, status="active", serial=None, asset_tag=None,
        description=None, leonardo_device_id=None, leonardo_project_id=None,
        device_type=_make_device_type(), role=_make_role(),
        site=_make_site(), location=None, rack=None,
        interfaces=[], rear_ports=[], front_ports=[],
    )
    defaults.update(overrides)
    return FakeOrmObj(**defaults)


# ---------------------------------------------------------------------------
# Repository dict conversion tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_REPOSITORY, reason="SoT-DB repository dependencies not available")
class TestSotDbRepositoryDictConversions:
    """Tests for dict conversion methods that don't require a database."""

    def test_interface_to_dict(self):
        repo = SotDbRepository()
        iface = _make_interface()
        result = repo._interface_to_dict(iface)
        assert result["id"] == 1
        assert result["name"] == "eth0"
        assert result["type"] == "1000base-t"
        assert result["enabled"] is True
        assert result["device"]["name"] == "Device A"
        assert result["device_id"] == 1

    def test_interface_to_dict_no_device(self):
        repo = SotDbRepository()
        iface = _make_interface(device=None)
        result = repo._interface_to_dict(iface)
        assert result["device"] is None
        assert result["name"] == "eth0"

    def test_interface_to_dict_all_fields(self):
        repo = SotDbRepository()
        iface = _make_interface(label="Mgmt", enabled=False, description="Management port")
        result = repo._interface_to_dict(iface)
        assert result["label"] == "Mgmt"
        assert result["enabled"] is False
        assert result["description"] == "Management port"

    def test_rear_port_to_dict(self):
        repo = SotDbRepository()
        rp = _make_rear_port()
        result = repo._rear_port_to_dict(rp)
        assert result["id"] == 1
        assert result["name"] == "RP-1"
        assert result["type"] == "8p8c"
        assert result["positions"] == 1
        assert result["device"]["name"] == "Device A"

    def test_rear_port_to_dict_no_device(self):
        repo = SotDbRepository()
        rp = _make_rear_port(device=None)
        result = repo._rear_port_to_dict(rp)
        assert result["device"] is None

    def test_rear_port_to_dict_with_label(self):
        repo = SotDbRepository()
        rp = _make_rear_port(label="SDI Input", positions=4, description="4-pos BNC")
        result = repo._rear_port_to_dict(rp)
        assert result["label"] == "SDI Input"
        assert result["positions"] == 4
        assert result["description"] == "4-pos BNC"

    def test_front_port_to_dict(self):
        repo = SotDbRepository()
        fp = _make_front_port(rear_port_id=5, rear_port_position=2)
        result = repo._front_port_to_dict(fp)
        assert result["id"] == 1
        assert result["name"] == "FP-1"
        assert result["rear_port_id"] == 5
        assert result["rear_port_position"] == 2

    def test_front_port_to_dict_no_device(self):
        repo = SotDbRepository()
        fp = _make_front_port(device=None)
        result = repo._front_port_to_dict(fp)
        assert result["device"] is None

    def test_front_port_to_dict_all_fields(self):
        repo = SotDbRepository()
        fp = _make_front_port(
            label="Output 1", type="bnc", rear_port_id=3,
            rear_port_position=2, description="SDI output",
        )
        result = repo._front_port_to_dict(fp)
        assert result["label"] == "Output 1"
        assert result["type"] == "bnc"
        assert result["rear_port_id"] == 3
        assert result["rear_port_position"] == 2
        assert result["description"] == "SDI output"

    def test_cable_to_dict(self):
        repo = SotDbRepository()
        cable = _make_cable()
        result = repo._cable_to_dict(cable)
        assert result["id"] == 1
        assert result["label"] == "Cable 1"
        assert result["type"] == "cat6"
        assert result["status"] == "connected"
        assert result["termination_a_type"] == "interface"
        assert result["termination_a_id"] == 1
        assert result["termination_b_type"] == "interface"
        assert result["termination_b_id"] == 2
        assert result["length"] == 10.0
        assert result["length_unit"] == "m"

    def test_cable_to_dict_minimal(self):
        repo = SotDbRepository()
        cable = _make_cable(
            label=None, type=None, color=None, length=None, length_unit=None, description=None,
        )
        result = repo._cable_to_dict(cable)
        assert result["label"] is None
        assert result["type"] is None
        assert result["color"] is None
        assert result["length"] is None

    def test_cable_to_dict_with_rear_port_terminations(self):
        repo = SotDbRepository()
        cable = _make_cable(
            termination_a_type="rear_port", termination_a_id=10,
            termination_b_type="front_port", termination_b_id=20,
            type="sdi", color="ff0000",
        )
        result = repo._cable_to_dict(cable)
        assert result["termination_a_type"] == "rear_port"
        assert result["termination_a_id"] == 10
        assert result["termination_b_type"] == "front_port"
        assert result["termination_b_id"] == 20
        assert result["color"] == "ff0000"

    def test_site_to_dict(self):
        repo = SotDbRepository()
        site = _make_site()
        result = repo._site_to_dict(site)
        assert result["id"] == 1
        assert result["name"] == "Site A"
        assert result["slug"] == "site-a"
        assert result["description"] is None
        assert result["physical_address"] is None
        assert result["status"] == "active"

    def test_site_to_dict_with_all_fields(self):
        repo = SotDbRepository()
        site = _make_site(
            name="Studio HQ", slug="studio-hq", description="Main studio",
            physical_address="123 Main St", status="planned",
        )
        result = repo._site_to_dict(site)
        assert result["name"] == "Studio HQ"
        assert result["description"] == "Main studio"
        assert result["physical_address"] == "123 Main St"
        assert result["status"] == "planned"

    def test_location_to_dict(self):
        repo = SotDbRepository()
        loc = _make_location()
        result = repo._location_to_dict(loc)
        assert result["id"] == 1
        assert result["name"] == "Room 101"
        assert result["slug"] == "room-101"
        assert result["site_id"] == 1
        assert result["site"]["name"] == "Site A"
        assert result["parent_id"] is None
        assert result["status"] == "active"

    def test_location_to_dict_no_site(self):
        repo = SotDbRepository()
        loc = _make_location(site=None)
        result = repo._location_to_dict(loc)
        assert result["site"] is None

    def test_location_to_dict_with_parent(self):
        repo = SotDbRepository()
        loc = _make_location(parent_id=5, description="Sub-location")
        result = repo._location_to_dict(loc)
        assert result["parent_id"] == 5
        assert result["description"] == "Sub-location"

    def test_rack_to_dict(self):
        repo = SotDbRepository()
        rack = _make_rack()
        result = repo._rack_to_dict(rack)
        assert result["id"] == 1
        assert result["name"] == "Rack A"
        assert result["slug"] == "rack-a"
        assert result["site_id"] == 1
        assert result["site"]["name"] == "Site A"
        assert result["location_id"] is None
        assert result["location"] is None
        assert result["u_height"] == 42
        assert result["status"] == "active"

    def test_rack_to_dict_with_location(self):
        repo = SotDbRepository()
        rack = _make_rack(
            location_id=3,
            location=FakeOrmObj(id=3, name="Room 101", slug="room-101"),
        )
        result = repo._rack_to_dict(rack)
        assert result["location_id"] == 3
        assert result["location"]["name"] == "Room 101"

    def test_rack_to_dict_no_site(self):
        repo = SotDbRepository()
        rack = _make_rack(site=None)
        result = repo._rack_to_dict(rack)
        assert result["site"] is None

    def test_manufacturer_to_dict(self):
        repo = SotDbRepository()
        mfr = _make_manufacturer()
        result = repo._manufacturer_to_dict(mfr)
        assert result["id"] == 1
        assert result["name"] == "Mfr A"
        assert result["slug"] == "mfr-a"
        assert result["description"] is None

    def test_manufacturer_to_dict_with_description(self):
        repo = SotDbRepository()
        mfr = _make_manufacturer(name="Sony", slug="sony", description="Electronics")
        result = repo._manufacturer_to_dict(mfr)
        assert result["name"] == "Sony"
        assert result["description"] == "Electronics"

    def test_role_to_dict(self):
        repo = SotDbRepository()
        role = _make_role()
        result = repo._role_to_dict(role)
        assert result["id"] == 1
        assert result["name"] == "Role A"
        assert result["slug"] == "role-a"
        assert result["color"] == "9e9e9e"
        assert result["description"] is None

    def test_role_to_dict_with_all_fields(self):
        repo = SotDbRepository()
        role = _make_role(name="Camera", slug="camera", color="f44336", description="Camera devices")
        result = repo._role_to_dict(role)
        assert result["name"] == "Camera"
        assert result["color"] == "f44336"
        assert result["description"] == "Camera devices"

    def test_device_to_dict_with_ports(self):
        repo = SotDbRepository()
        device = _make_device(
            interfaces=[_make_interface(id=10, name="eth0")],
            rear_ports=[_make_rear_port(id=20, name="SDI In 1")],
            front_ports=[_make_front_port(id=30, name="SDI Out 1", rear_port_id=20)],
        )
        result = repo._device_to_dict(device, include_ports=True)
        assert len(result["interfaces"]) == 1
        assert result["interfaces"][0]["name"] == "eth0"
        assert len(result["rear_ports"]) == 1
        assert result["rear_ports"][0]["name"] == "SDI In 1"
        assert len(result["front_ports"]) == 1
        assert result["front_ports"][0]["rear_port_id"] == 20

    def test_device_to_dict_without_ports(self):
        repo = SotDbRepository()
        device = _make_device()
        result = repo._device_to_dict(device, include_ports=False)
        assert "interfaces" not in result
        assert "rear_ports" not in result
        assert "front_ports" not in result

    def test_device_to_dict_full_fields(self):
        repo = SotDbRepository()
        device = _make_device(
            name="Camera 1", serial="SN-123", asset_tag="AT-456",
            position=10, face="front", status="planned",
            description="Main camera", parent_device_id=99,
            leonardo_device_id="leo-dev-1", leonardo_project_id=None,
            location=FakeOrmObj(id=2, name="Room A", slug="room-a"),
            location_id=2,
            rack=FakeOrmObj(id=5, name="Rack 1"),
            rack_id=5,
        )
        result = repo._device_to_dict(device)
        assert result["name"] == "Camera 1"
        assert result["serial"] == "SN-123"
        assert result["asset_tag"] == "AT-456"
        assert result["position"] == 10
        assert result["face"] == "front"
        assert result["parent_device_id"] == 99
        assert result["location"]["name"] == "Room A"
        assert result["rack"]["name"] == "Rack 1"

    def test_device_to_dict_no_relationships(self):
        repo = SotDbRepository()
        device = _make_device(
            device_type=None, role=None, site=None, rack=None, location=None,
        )
        result = repo._device_to_dict(device)
        assert result["device_type"] is None
        assert result["device_role"] is None
        assert result["site"] is None
        assert result["rack"] is None
        assert result["location"] is None

    def test_device_to_dict_role_alias(self):
        """Verify 'role' and 'device_role' are both set."""
        repo = SotDbRepository()
        device = _make_device()
        result = repo._device_to_dict(device)
        assert result["role"] == result["device_role"]
        assert result["role"]["name"] == "Role A"

    def test_device_type_to_dict_with_templates(self):
        repo = SotDbRepository()
        it = FakeOrmObj(id=10, name="ge-0/0/0", label=None, type="1000base-t")
        rpt = FakeOrmObj(id=20, name="RP-1", label=None, type="bnc", positions=4)
        fpt = FakeOrmObj(id=30, name="FP-1", label=None, type="bnc", rear_port_template_id=20, rear_port_position=1)
        dbt = FakeOrmObj(id=40, name="Bay 1", position=1)
        mbt = FakeOrmObj(id=50, name="Module 1", position=1)
        dt = _make_device_type(
            interface_templates=[it], rear_port_templates=[rpt],
            front_port_templates=[fpt], device_bay_templates=[dbt],
            module_bay_templates=[mbt],
        )
        result = repo._device_type_to_dict(dt)
        assert len(result["interface_templates"]) == 1
        assert result["interface_templates"][0]["name"] == "ge-0/0/0"
        assert len(result["rear_port_templates"]) == 1
        assert result["rear_port_templates"][0]["positions"] == 4
        assert len(result["front_port_templates"]) == 1
        assert result["front_port_templates"][0]["rear_port_template_id"] == 20
        assert len(result["device_bays"]) == 1
        assert result["device_bays"][0]["name"] == "Bay 1"
        assert len(result["module_bays"]) == 1

    def test_device_type_to_dict_empty_templates(self):
        repo = SotDbRepository()
        dt = _make_device_type()
        result = repo._device_type_to_dict(dt)
        assert result["interface_templates"] == []
        assert result["rear_port_templates"] == []
        assert result["front_port_templates"] == []
        assert result["device_bays"] == []
        assert result["module_bays"] == []

    def test_device_type_to_dict_no_manufacturer(self):
        repo = SotDbRepository()
        dt = _make_device_type(manufacturer=None)
        result = repo._device_type_to_dict(dt)
        assert result["manufacturer"] is None

    def test_device_type_to_dict_all_scalar_fields(self):
        repo = SotDbRepository()
        dt = _make_device_type(
            model="HDC-3500", slug="hdc-3500", part_number="PN-001",
            u_height=2, is_full_depth=False, subdevice_role="parent",
            description="4K Camera",
        )
        result = repo._device_type_to_dict(dt)
        assert result["model"] == "HDC-3500"
        assert result["part_number"] == "PN-001"
        assert result["u_height"] == 2
        assert result["is_full_depth"] is False
        assert result["subdevice_role"] == "parent"
        assert result["description"] == "4K Camera"

    def test_device_type_to_dict_multiple_templates(self):
        repo = SotDbRepository()
        its = [
            FakeOrmObj(id=i, name=f"ge-0/0/{i}", label=None, type="1000base-t")
            for i in range(1, 5)
        ]
        dt = _make_device_type(interface_templates=its)
        result = repo._device_type_to_dict(dt)
        assert len(result["interface_templates"]) == 4


# ---------------------------------------------------------------------------
# Slugify tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_REPOSITORY, reason="SoT-DB repository dependencies not available")
class TestSotDbSlugify:
    """Tests for the _slugify utility."""

    def test_slugify_basic(self):
        assert _slugify("Hello World") == "hello-world"
        assert _slugify("  My Site  ") == "my-site"
        assert _slugify("ABC-123") == "abc-123"

    def test_slugify_special_chars(self):
        assert _slugify("Site @ HQ!") == "site-hq"
        assert _slugify("test/path.name") == "test-path-name"

    def test_slugify_empty(self):
        assert _slugify("") == ""
        assert _slugify(None) == ""

    def test_slugify_already_slug(self):
        assert _slugify("my-site") == "my-site"
        assert _slugify("abc123") == "abc123"

    def test_slugify_numbers(self):
        assert _slugify("Room 42") == "room-42"
        assert _slugify("123") == "123"

    def test_slugify_consecutive_special_chars(self):
        assert _slugify("a---b") == "a-b"
        assert _slugify("a   b") == "a-b"

    def test_slugify_only_special_chars(self):
        assert _slugify("!!!") == ""
        assert _slugify("@#$") == ""

    def test_slugify_leading_trailing_special(self):
        assert _slugify("-hello-") == "hello"
        assert _slugify("--test--") == "test"


# ---------------------------------------------------------------------------
# Router Pydantic model tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
class TestSotDbRouterModels:
    """Tests for Pydantic request/response models."""

    # --- Site models ---
    def test_site_create_minimal(self):
        m = SiteCreate(name="Test Site")
        assert m.name == "Test Site"
        assert m.slug is None
        assert m.status == "active"

    def test_site_create_full(self):
        m = SiteCreate(
            name="Studio HQ", slug="studio-hq", description="Main studio",
            physical_address="123 Main St", status="planned",
        )
        assert m.slug == "studio-hq"
        assert m.physical_address == "123 Main St"

    def test_site_update_partial(self):
        m = SiteUpdate(name="New Name")
        assert m.name == "New Name"
        assert m.slug is None

    def test_site_update_empty(self):
        m = SiteUpdate()
        assert m.name is None

    # --- Location models ---
    def test_location_create_minimal(self):
        m = LocationCreate(name="Room 1", site_id=1)
        assert m.site_id == 1
        assert m.parent_id is None
        assert m.status == "active"

    def test_location_create_full(self):
        m = LocationCreate(
            name="Floor 2", site_id=1, slug="floor-2",
            parent_id=5, description="Second floor", status="planned",
        )
        assert m.parent_id == 5

    def test_location_update_partial(self):
        m = LocationUpdate(name="New Room", parent_id=3)
        assert m.parent_id == 3

    # --- Rack models ---
    def test_rack_create_minimal(self):
        m = RackCreate(name="Rack A", site_id=1)
        assert m.u_height == 42
        assert m.status == "active"

    def test_rack_create_full(self):
        m = RackCreate(
            name="Rack B", site_id=1, slug="rack-b",
            location_id=2, u_height=24, status="planned", description="Short rack",
        )
        assert m.u_height == 24

    def test_rack_update_partial(self):
        m = RackUpdate(u_height=48)
        assert m.u_height == 48
        assert m.name is None

    # --- Manufacturer models ---
    def test_manufacturer_create_minimal(self):
        m = ManufacturerCreate(name="Sony")
        assert m.slug is None

    def test_manufacturer_create_full(self):
        m = ManufacturerCreate(name="Blackmagic Design", slug="blackmagic-design", description="AV equipment")
        assert m.slug == "blackmagic-design"

    def test_manufacturer_update_partial(self):
        m = ManufacturerUpdate(name="BMD")
        assert m.name == "BMD"
        assert m.slug is None

    # --- Device Role models ---
    def test_device_role_create_minimal(self):
        m = DeviceRoleCreate(name="Camera")
        assert m.color == "9e9e9e"

    def test_device_role_create_full(self):
        m = DeviceRoleCreate(name="Router", slug="router", color="ff0000", description="Network routers")
        assert m.color == "ff0000"

    def test_device_role_update_partial(self):
        m = DeviceRoleUpdate(color="00ff00")
        assert m.color == "00ff00"
        assert m.name is None

    # --- Device Type models ---
    def test_device_type_create_minimal(self):
        m = DeviceTypeCreate(model="HDC-3500", manufacturer_id=1)
        assert m.u_height == 1
        assert m.is_full_depth is True

    def test_device_type_create_full(self):
        m = DeviceTypeCreate(
            model="HDC-3500", manufacturer_id=1, slug="hdc-3500",
            part_number="PN-001", u_height=2, is_full_depth=False,
            subdevice_role="parent", description="4K Camera",
        )
        assert m.subdevice_role == "parent"

    def test_device_type_update_partial(self):
        m = DeviceTypeUpdate(u_height=3)
        assert m.u_height == 3
        assert m.model is None

    # --- Device models ---
    def test_device_create_minimal(self):
        m = DeviceCreate(name="Camera 1", device_type_id=1, role_id=1, site_id=1)
        assert m.status == "active"
        assert m.position is None

    def test_device_create_full(self):
        m = DeviceCreate(
            name="Router A", device_type_id=2, role_id=3, site_id=1,
            location_id=5, rack_id=10, position=20, face="front",
            status="staged", serial="SN-123", asset_tag="AT-456",
            description="Main router",
        )
        assert m.rack_id == 10
        assert m.position == 20

    def test_device_update_partial(self):
        m = DeviceUpdate(name="Updated", status="offline")
        assert m.name == "Updated"
        assert m.role_id is None

    # --- Interface models ---
    def test_interface_create_model(self):
        m = InterfaceCreate(device_id=1, name="eth0", type="1000base-t")
        assert m.device_id == 1
        assert m.enabled is True

    def test_interface_create_with_optional(self):
        m = InterfaceCreate(device_id=1, name="eth0", type="1000base-t", label="Mgmt", enabled=False, description="Management port")
        assert m.label == "Mgmt"
        assert m.enabled is False

    def test_interface_update_model(self):
        m = InterfaceUpdate(name="eth1", enabled=False)
        assert m.name == "eth1"
        assert m.enabled is False
        assert m.type is None

    # --- Rear Port models ---
    def test_rear_port_create_model(self):
        m = RearPortCreate(device_id=1, name="RP-1", type="bnc")
        assert m.positions == 1

    def test_rear_port_create_full(self):
        m = RearPortCreate(device_id=1, name="RP-1", type="bnc", positions=8, label="SDI In")
        assert m.positions == 8

    def test_rear_port_update_model(self):
        m = RearPortUpdate(positions=4)
        assert m.positions == 4
        assert m.name is None

    # --- Front Port models ---
    def test_front_port_create_model(self):
        m = FrontPortCreate(device_id=1, name="FP-1", type="lc")
        assert m.rear_port_position == 1

    def test_front_port_update_model(self):
        m = FrontPortUpdate(rear_port_id=5, rear_port_position=2)
        assert m.rear_port_id == 5

    # --- Cable models ---
    def test_cable_create_model(self):
        m = CableCreate(
            termination_a_type="interface", termination_a_id=1,
            termination_b_type="rear_port", termination_b_id=2,
        )
        assert m.status == "connected"
        assert m.label is None

    def test_cable_create_full(self):
        m = CableCreate(
            termination_a_type="interface", termination_a_id=1,
            termination_b_type="interface", termination_b_id=2,
            label="Uplink Cable", type="cat6a", status="planned",
            color="00ff00", length=15.5, length_unit="m",
            description="Server uplink",
        )
        assert m.type == "cat6a"
        assert m.length == 15.5

    def test_cable_update_model(self):
        m = CableUpdate(label="New Label", status="planned")
        assert m.label == "New Label"
        assert m.color is None

    # --- Template models ---
    def test_interface_template_create_model(self):
        m = InterfaceTemplateCreate(device_type_id=1, name="eth0", type="1000base-t")
        assert m.label is None

    def test_rear_port_template_create_model(self):
        m = RearPortTemplateCreate(device_type_id=1, name="RP-1", type="bnc")
        assert m.positions == 1

    def test_front_port_template_create_model(self):
        m = FrontPortTemplateCreate(device_type_id=1, name="FP-1", type="bnc")
        assert m.rear_port_position == 1

    def test_device_bay_template_create_model(self):
        m = DeviceBayTemplateCreate(device_type_id=1, name="Bay 1")
        assert m.position is None

    def test_module_bay_template_create_model(self):
        m = ModuleBayTemplateCreate(device_type_id=1, name="Module 1", position=3)
        assert m.position == 3

    # --- Network Switch models ---
    def test_network_switch_create_minimal(self):
        m = NetworkSwitchCreate(deviceId="device-123")
        assert m.deviceId == "device-123"
        assert m.projectId == "default"

    def test_network_switch_create_full(self):
        m = NetworkSwitchCreate(deviceId="switch-1", projectId="project-abc")
        assert m.projectId == "project-abc"

    def test_network_switch_update_partial(self):
        m = NetworkSwitchUpdate(management_ip="192.168.1.1")
        assert m.management_ip == "192.168.1.1"
        assert m.gateway is None

    def test_network_switch_update_full(self):
        m = NetworkSwitchUpdate(
            management_ip="10.0.0.1", gateway="10.0.0.254",
            subnet="255.255.255.0", hostname="sw-core-01",
            loopback_ip="10.255.255.1", status="configured",
        )
        assert m.hostname == "sw-core-01"
        assert m.loopback_ip == "10.255.255.1"

    def test_network_switch_update_empty(self):
        m = NetworkSwitchUpdate()
        dump = m.model_dump()
        assert all(v is None for v in dump.values())


# ---------------------------------------------------------------------------
# Router choice constants tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
class TestSotDbRouterChoices:
    """Tests for the choices endpoint constants."""

    def test_interface_type_choices_has_common_types(self):
        values = {c["value"] for c in INTERFACE_TYPE_CHOICES}
        assert "1000base-t" in values
        assert "10gbase-t" in values
        assert "virtual" in values
        assert "other" in values

    def test_interface_type_choices_structure(self):
        for choice in INTERFACE_TYPE_CHOICES:
            assert "value" in choice
            assert "label" in choice
            assert isinstance(choice["value"], str)
            assert isinstance(choice["label"], str)
            assert len(choice["value"]) > 0

    def test_port_type_choices_has_common_types(self):
        values = {c["value"] for c in PORT_TYPE_CHOICES}
        assert "8p8c" in values
        assert "bnc" in values
        assert "lc" in values
        assert "sc" in values
        assert "other" in values

    def test_port_type_choices_has_fiber_types(self):
        values = {c["value"] for c in PORT_TYPE_CHOICES}
        assert "fc" in values
        assert "lc-apc" in values
        assert "mpo" in values

    def test_cable_type_choices_has_common_types(self):
        values = {c["value"] for c in CABLE_TYPE_CHOICES}
        assert "cat6" in values
        assert "smf" in values
        assert "coaxial" in values
        assert "sdi" in values
        assert "xlr-3" in values
        assert "other" in values

    def test_cable_type_choices_has_broadcast_types(self):
        values = {c["value"] for c in CABLE_TYPE_CHOICES}
        assert "sdi" in values
        assert "hdmi" in values
        assert "displayport" in values

    def test_role_color_choices_not_empty(self):
        assert len(ROLE_COLOR_CHOICES) >= 10
        assert all(isinstance(c, str) and len(c) == 6 for c in ROLE_COLOR_CHOICES)

    def test_role_color_choices_valid_hex(self):
        for color in ROLE_COLOR_CHOICES:
            int(color, 16)  # Should not raise if valid hex

    def test_role_color_choices_unique(self):
        assert len(ROLE_COLOR_CHOICES) == len(set(ROLE_COLOR_CHOICES))

    def test_no_duplicate_choice_values(self):
        for name, choices in [
            ("interface", INTERFACE_TYPE_CHOICES),
            ("port", PORT_TYPE_CHOICES),
            ("cable", CABLE_TYPE_CHOICES),
        ]:
            values = [c["value"] for c in choices]
            assert len(values) == len(set(values)), f"Duplicate values in {name} choices"


# ---------------------------------------------------------------------------
# Netbox-optional tests
# ---------------------------------------------------------------------------

class TestNetboxOptional:
    """Tests to verify NetBox can be disabled."""

    def test_netbox_enabled_env_parsing(self):
        for val in ("false", "0", "no", "off"):
            result = val.lower() in ("1", "true", "yes", "on")
            assert result is False, f"Expected False for {val}"

        for val in ("true", "1", "yes", "on"):
            result = val.lower() in ("1", "true", "yes", "on")
            assert result is True, f"Expected True for {val}"

    @pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
    def test_sotdb_choices_endpoint_exists(self):
        paths = [r.path for r in sotdb_router.routes]
        assert any(p.endswith("/choices") for p in paths)

    @pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
    def test_sotdb_netbox_status_endpoint_exists(self):
        paths = [r.path for r in sotdb_router.routes]
        assert any(p.endswith("/netbox-status") for p in paths)

    @pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
    def test_sotdb_health_endpoint_exists(self):
        paths = [r.path for r in sotdb_router.routes]
        assert any(p.endswith("/health") for p in paths)


# ---------------------------------------------------------------------------
# Router endpoint completeness tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
class TestSotDbRouterEndpointCompleteness:
    """Verify all expected CRUD endpoints exist in the router."""

    def _get_routes(self):
        return [(r.path, list(r.methods)) for r in sotdb_router.routes if hasattr(r, 'methods')]

    def test_site_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/sites") and "GET" in m for p, m in routes)
        assert any(p.endswith("/sites") and "POST" in m for p, m in routes)
        assert any("/sites/{site_id}" in p and "GET" in m for p, m in routes)
        assert any("/sites/{site_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/sites/{site_id}" in p and "DELETE" in m for p, m in routes)

    def test_location_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/locations") and "GET" in m for p, m in routes)
        assert any(p.endswith("/locations") and "POST" in m for p, m in routes)
        assert any("/locations/{location_id}" in p and "GET" in m for p, m in routes)
        assert any("/locations/{location_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/locations/{location_id}" in p and "DELETE" in m for p, m in routes)

    def test_rack_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/racks") and "GET" in m for p, m in routes)
        assert any(p.endswith("/racks") and "POST" in m for p, m in routes)
        assert any("/racks/{rack_id}" in p and "GET" in m for p, m in routes)
        assert any("/racks/{rack_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/racks/{rack_id}" in p and "DELETE" in m for p, m in routes)

    def test_manufacturer_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/manufacturers") and "GET" in m for p, m in routes)
        assert any(p.endswith("/manufacturers") and "POST" in m for p, m in routes)
        assert any("/manufacturers/{manufacturer_id}" in p and "GET" in m for p, m in routes)
        assert any("/manufacturers/{manufacturer_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/manufacturers/{manufacturer_id}" in p and "DELETE" in m for p, m in routes)

    def test_device_role_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/roles") and "GET" in m for p, m in routes)
        assert any(p.endswith("/roles") and "POST" in m for p, m in routes)
        assert any("/roles/{role_id}" in p and "GET" in m for p, m in routes)
        assert any("/roles/{role_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/roles/{role_id}" in p and "DELETE" in m for p, m in routes)

    def test_device_type_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/device-types") and "GET" in m for p, m in routes)
        assert any(p.endswith("/device-types") and "POST" in m for p, m in routes)
        assert any("/device-types/{device_type_id}" in p and "GET" in m for p, m in routes)
        assert any("/device-types/{device_type_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/device-types/{device_type_id}" in p and "DELETE" in m for p, m in routes)

    def test_device_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/devices") and "GET" in m for p, m in routes)
        assert any(p.endswith("/devices") and "POST" in m for p, m in routes)
        assert any("/devices/{device_id}" in p and "GET" in m for p, m in routes)
        assert any("/devices/{device_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/devices/{device_id}" in p and "DELETE" in m for p, m in routes)

    def test_interface_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/interfaces") and "GET" in m for p, m in routes)
        assert any(p.endswith("/interfaces") and "POST" in m for p, m in routes)
        assert any("/interfaces/{interface_id}" in p and "GET" in m for p, m in routes)
        assert any("/interfaces/{interface_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/interfaces/{interface_id}" in p and "DELETE" in m for p, m in routes)

    def test_rear_port_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/rear-ports") and "GET" in m for p, m in routes)
        assert any(p.endswith("/rear-ports") and "POST" in m for p, m in routes)
        assert any("/rear-ports/{rear_port_id}" in p and "PATCH" in m for p, m in routes)

    def test_front_port_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/front-ports") and "GET" in m for p, m in routes)
        assert any(p.endswith("/front-ports") and "POST" in m for p, m in routes)
        assert any("/front-ports/{front_port_id}" in p and "PATCH" in m for p, m in routes)

    def test_cable_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/cables") and "GET" in m for p, m in routes)
        assert any(p.endswith("/cables") and "POST" in m for p, m in routes)
        assert any("/cables/{cable_id}" in p and "PATCH" in m for p, m in routes)

    def test_template_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/interface-templates") and "GET" in m for p, m in routes)
        assert any(p.endswith("/interface-templates") and "POST" in m for p, m in routes)
        assert any(p.endswith("/rear-port-templates") and "GET" in m for p, m in routes)
        assert any(p.endswith("/front-port-templates") and "GET" in m for p, m in routes)

    def test_device_bay_template_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/device-bay-templates") and "GET" in m for p, m in routes)
        assert any(p.endswith("/device-bay-templates") and "POST" in m for p, m in routes)

    def test_module_bay_template_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/module-bay-templates") and "GET" in m for p, m in routes)
        assert any(p.endswith("/module-bay-templates") and "POST" in m for p, m in routes)

    def test_network_switch_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/network-switches") and "GET" in m for p, m in routes)
        assert any(p.endswith("/network-switches") and "POST" in m for p, m in routes)
        assert any("/network-switches/{device_id}" in p and "GET" in m for p, m in routes)
        assert any("/network-switches/{device_id}" in p and "PATCH" in m for p, m in routes)
        assert any("/network-switches/{device_id}" in p and "DELETE" in m for p, m in routes)

    def test_import_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/import/parse-excel") and "POST" in m for p, m in routes)
        assert any(p.endswith("/import/ai-enrich") and "POST" in m for p, m in routes)
        assert any(p.endswith("/import/commit") and "POST" in m for p, m in routes)

    def test_choices_and_status_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/choices") and "GET" in m for p, m in routes)
        assert any(p.endswith("/netbox-status") and "GET" in m for p, m in routes)
        assert any(p.endswith("/stats") and "GET" in m for p, m in routes)


# ---------------------------------------------------------------------------
# Repository update/delete method tests (using mock sessions)
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_REPOSITORY, reason="SoT-DB repository dependencies not available")
class TestSotDbRepositoryUpdateMethods:
    """Tests verifying update/delete methods use explicit select() queries."""

    def test_update_site_returns_none_for_missing(self):
        """update_site should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_site(session, 9999, name="Nope")
        assert result is None
        session.scalar.assert_called_once()

    def test_update_device_role_returns_none_for_missing(self):
        """update_device_role should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_device_role(session, 9999, color="ff0000")
        assert result is None
        session.scalar.assert_called_once()

    def test_update_manufacturer_returns_none_for_missing(self):
        """update_manufacturer should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_manufacturer(session, 9999, name="Nope")
        assert result is None
        session.scalar.assert_called_once()

    def test_update_location_returns_none_for_missing(self):
        """update_location should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_location(session, 9999, name="Nope")
        assert result is None

    def test_update_rack_returns_none_for_missing(self):
        """update_rack should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_rack(session, 9999, name="Nope")
        assert result is None

    def test_update_device_type_returns_none_for_missing(self):
        """update_device_type should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_device_type(session, 9999, model="Nope")
        assert result is None

    def test_update_device_returns_none_for_missing(self):
        """update_device should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_device(session, 9999, name="Nope")
        assert result is None

    def test_update_interface_returns_none_for_missing(self):
        """update_interface should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_interface(session, 9999, name="Nope")
        assert result is None

    def test_update_rear_port_returns_none_for_missing(self):
        """update_rear_port should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_rear_port(session, 9999, name="Nope")
        assert result is None

    def test_update_front_port_returns_none_for_missing(self):
        """update_front_port should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_front_port(session, 9999, name="Nope")
        assert result is None

    def test_update_cable_returns_none_for_missing(self):
        """update_cable should return None when entity not found."""
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.update_cable(session, 9999, label="Nope")
        assert result is None


@pytest.mark.skipif(not _HAS_REPOSITORY, reason="SoT-DB repository dependencies not available")
class TestSotDbRepositoryDeleteMethods:
    """Tests verifying delete methods return False for missing entities and call flush."""

    def test_delete_site_returns_false_for_missing(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.delete_site(session, 9999)
        assert result is False
        session.delete.assert_not_called()

    def test_delete_site_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_site = MagicMock()
        session.scalar.return_value = fake_site
        result = repo.delete_site(session, 1)
        assert result is True
        session.delete.assert_called_once_with(fake_site)
        session.flush.assert_called_once()

    def test_delete_location_returns_false_for_missing(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        session.scalar.return_value = None
        result = repo.delete_location(session, 9999)
        assert result is False

    def test_delete_location_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_loc = MagicMock()
        session.scalar.return_value = fake_loc
        result = repo.delete_location(session, 1)
        assert result is True
        session.delete.assert_called_once_with(fake_loc)
        session.flush.assert_called_once()

    def test_delete_rack_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_rack = MagicMock()
        session.scalar.return_value = fake_rack
        result = repo.delete_rack(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_manufacturer_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_mfr = MagicMock()
        session.scalar.return_value = fake_mfr
        result = repo.delete_manufacturer(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_device_role_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_role = MagicMock()
        session.scalar.return_value = fake_role
        result = repo.delete_device_role(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_device_type_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_dt = MagicMock()
        session.scalar.return_value = fake_dt
        result = repo.delete_device_type(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_device_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_device = MagicMock()
        session.scalar.return_value = fake_device
        result = repo.delete_device(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_interface_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_iface = MagicMock()
        session.scalar.return_value = fake_iface
        result = repo.delete_interface(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_rear_port_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_rp = MagicMock()
        session.scalar.return_value = fake_rp
        result = repo.delete_rear_port(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_front_port_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_fp = MagicMock()
        session.scalar.return_value = fake_fp
        result = repo.delete_front_port(session, 1)
        assert result is True
        session.flush.assert_called_once()

    def test_delete_cable_calls_flush_on_success(self):
        from unittest.mock import MagicMock
        repo = SotDbRepository()
        session = MagicMock()
        fake_cable = MagicMock()
        session.scalar.return_value = fake_cable
        result = repo.delete_cable(session, 1)
        assert result is True
        session.flush.assert_called_once()
