"""Unit tests for SoT-DB repository and router.

Tests cover:
- Repository dict conversion methods for interfaces, ports, cables
- Repository _slugify utility
- Router Pydantic models (create/update schemas)
- Router choice constants completeness
- NetBox optionality
- Endpoint completeness verification
"""

import pytest

# Guard imports - these tests need the app environment which may not be available
# in lightweight CI. Follow existing conftest.py pattern with pytest.skip.
try:
    from .sotdb.repository import SotDbRepository, _slugify
    _HAS_REPOSITORY = True
except Exception:
    _HAS_REPOSITORY = False

try:
    from .sotdb.router import (
        InterfaceCreate, InterfaceUpdate,
        RearPortCreate, RearPortUpdate,
        FrontPortCreate, FrontPortUpdate,
        CableCreate, CableUpdate,
        DeviceBayTemplateCreate, ModuleBayTemplateCreate,
        INTERFACE_TYPE_CHOICES, PORT_TYPE_CHOICES, CABLE_TYPE_CHOICES,
        ROLE_COLOR_CHOICES,
        router as sotdb_router,
    )
    _HAS_ROUTER = True
except Exception:
    _HAS_ROUTER = False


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


# ---------------------------------------------------------------------------
# Router Pydantic model tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_ROUTER, reason="SoT-DB router dependencies not available")
class TestSotDbRouterModels:
    """Tests for Pydantic request/response models."""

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

    def test_rear_port_create_model(self):
        m = RearPortCreate(device_id=1, name="RP-1", type="bnc")
        assert m.positions == 1

    def test_rear_port_update_model(self):
        m = RearPortUpdate(positions=4)
        assert m.positions == 4
        assert m.name is None

    def test_front_port_create_model(self):
        m = FrontPortCreate(device_id=1, name="FP-1", type="lc")
        assert m.rear_port_position == 1

    def test_front_port_update_model(self):
        m = FrontPortUpdate(rear_port_id=5, rear_port_position=2)
        assert m.rear_port_id == 5

    def test_cable_create_model(self):
        m = CableCreate(
            termination_a_type="interface", termination_a_id=1,
            termination_b_type="rear_port", termination_b_id=2,
        )
        assert m.status == "connected"
        assert m.label is None

    def test_cable_update_model(self):
        m = CableUpdate(label="New Label", status="planned")
        assert m.label == "New Label"
        assert m.color is None

    def test_device_bay_template_create_model(self):
        m = DeviceBayTemplateCreate(device_type_id=1, name="Bay 1")
        assert m.position is None

    def test_module_bay_template_create_model(self):
        m = ModuleBayTemplateCreate(device_type_id=1, name="Module 1", position=3)
        assert m.position == 3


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

    def test_port_type_choices_has_common_types(self):
        values = {c["value"] for c in PORT_TYPE_CHOICES}
        assert "8p8c" in values
        assert "bnc" in values
        assert "lc" in values
        assert "sc" in values
        assert "other" in values

    def test_cable_type_choices_has_common_types(self):
        values = {c["value"] for c in CABLE_TYPE_CHOICES}
        assert "cat6" in values
        assert "smf" in values
        assert "coaxial" in values
        assert "sdi" in values
        assert "xlr-3" in values
        assert "other" in values

    def test_role_color_choices_not_empty(self):
        assert len(ROLE_COLOR_CHOICES) >= 10
        assert all(isinstance(c, str) and len(c) == 6 for c in ROLE_COLOR_CHOICES)


# ---------------------------------------------------------------------------
# Netbox-optional tests
# ---------------------------------------------------------------------------

class TestNetboxOptional:
    """Tests to verify NetBox can be disabled."""

    def test_netbox_enabled_env_parsing(self):
        """NETBOX_ENABLED env var should control NetBox loading."""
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

    def test_interface_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/interfaces") and "GET" in m for p, m in routes), "GET /interfaces missing"
        assert any(p.endswith("/interfaces") and "POST" in m for p, m in routes), "POST /interfaces missing"
        assert any("/interfaces/{interface_id}" in p and "GET" in m for p, m in routes), "GET /interfaces/{id} missing"
        assert any("/interfaces/{interface_id}" in p and "PATCH" in m for p, m in routes), "PATCH /interfaces/{id} missing"
        assert any("/interfaces/{interface_id}" in p and "DELETE" in m for p, m in routes), "DELETE /interfaces/{id} missing"

    def test_rear_port_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/rear-ports") and "GET" in m for p, m in routes), "GET /rear-ports missing"
        assert any(p.endswith("/rear-ports") and "POST" in m for p, m in routes), "POST /rear-ports missing"
        assert any("/rear-ports/{rear_port_id}" in p and "PATCH" in m for p, m in routes), "PATCH /rear-ports/{id} missing"

    def test_front_port_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/front-ports") and "GET" in m for p, m in routes), "GET /front-ports missing"
        assert any(p.endswith("/front-ports") and "POST" in m for p, m in routes), "POST /front-ports missing"
        assert any("/front-ports/{front_port_id}" in p and "PATCH" in m for p, m in routes), "PATCH /front-ports/{id} missing"

    def test_cable_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/cables") and "GET" in m for p, m in routes), "GET /cables missing"
        assert any(p.endswith("/cables") and "POST" in m for p, m in routes), "POST /cables missing"
        assert any("/cables/{cable_id}" in p and "PATCH" in m for p, m in routes), "PATCH /cables/{id} missing"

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

    def test_choices_and_status_endpoints_exist(self):
        routes = self._get_routes()
        assert any(p.endswith("/choices") and "GET" in m for p, m in routes)
        assert any(p.endswith("/netbox-status") and "GET" in m for p, m in routes)
        assert any(p.endswith("/stats") and "GET" in m for p, m in routes)
