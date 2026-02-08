"""Unit tests for SoT-DB SQLAlchemy model structure.

Tests cover:
- Table names are correct for all models
- Required columns exist on each model
- Unique constraints are defined
- Relationship definitions exist
- Model _slugify function (models.py version)
- SotBase is a proper DeclarativeBase
- Foreign key definitions
- Index definitions
"""

import importlib.util
import os
import sys
import pytest

# Load models directly from file, bypassing the package __init__.py
# (which imports the router and triggers heavy auth/db dependencies).
_HAS_MODELS = False
try:
    _models_path = os.path.join(os.path.dirname(__file__), "sotdb", "models.py")
    _spec = importlib.util.spec_from_file_location("app.sotdb.models", _models_path)
    _models = importlib.util.module_from_spec(_spec)
    sys.modules["app.sotdb.models"] = _models
    _spec.loader.exec_module(_models)
    SotBase = _models.SotBase
    SotSite = _models.SotSite
    SotLocation = _models.SotLocation
    SotRack = _models.SotRack
    SotManufacturer = _models.SotManufacturer
    SotDeviceRole = _models.SotDeviceRole
    SotDeviceType = _models.SotDeviceType
    SotDevice = _models.SotDevice
    SotInterfaceTemplate = _models.SotInterfaceTemplate
    SotRearPortTemplate = _models.SotRearPortTemplate
    SotFrontPortTemplate = _models.SotFrontPortTemplate
    SotDeviceBayTemplate = _models.SotDeviceBayTemplate
    SotModuleBayTemplate = _models.SotModuleBayTemplate
    SotInterface = _models.SotInterface
    SotRearPort = _models.SotRearPort
    SotFrontPort = _models.SotFrontPort
    SotCable = _models.SotCable
    NetworkSwitch = _models.NetworkSwitch
    model_slugify = _models._slugify
    _HAS_MODELS = True
except Exception:
    pass


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotBase:
    """Tests for the SoT-DB base class."""

    def test_sot_base_is_declarative(self):
        from sqlalchemy.orm import DeclarativeBase
        assert issubclass(SotBase, DeclarativeBase)

    def test_sot_base_has_metadata(self):
        assert hasattr(SotBase, "metadata")
        assert SotBase.metadata is not None


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestModelSlugify:
    """Tests for models._slugify (different from repository._slugify)."""

    def test_basic(self):
        assert model_slugify("Hello World") == "hello-world"

    def test_empty(self):
        assert model_slugify("") is None
        assert model_slugify(None) is None

    def test_special_chars(self):
        assert model_slugify("Site @ HQ!") == "site-hq"

    def test_strips_leading_trailing(self):
        assert model_slugify("--test--") == "test"

    def test_only_special_returns_none(self):
        assert model_slugify("!!!") is None

    def test_preserves_numbers(self):
        assert model_slugify("Room 42") == "room-42"


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotSiteModel:
    """Tests for SotSite model structure."""

    def test_table_name(self):
        assert SotSite.__tablename__ == "sot_sites"

    def test_has_required_columns(self):
        cols = {c.name for c in SotSite.__table__.columns}
        expected = {"id", "name", "slug", "description", "physical_address",
                    "latitude", "longitude", "status", "created_at", "updated_at"}
        assert expected.issubset(cols)

    def test_id_is_primary_key(self):
        pk_cols = [c.name for c in SotSite.__table__.primary_key.columns]
        assert "id" in pk_cols

    def test_slug_is_unique(self):
        slug_col = SotSite.__table__.c.slug
        assert slug_col.unique is True

    def test_has_relationships(self):
        mapper = SotSite.__mapper__
        rel_names = {r.key for r in mapper.relationships}
        assert "locations" in rel_names
        assert "racks" in rel_names
        assert "devices" in rel_names

    def test_has_indexes(self):
        idx_names = {idx.name for idx in SotSite.__table__.indexes}
        assert "idx_sot_sites_slug" in idx_names
        assert "idx_sot_sites_name" in idx_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotLocationModel:
    """Tests for SotLocation model structure."""

    def test_table_name(self):
        assert SotLocation.__tablename__ == "sot_locations"

    def test_has_required_columns(self):
        cols = {c.name for c in SotLocation.__table__.columns}
        expected = {"id", "name", "slug", "site_id", "parent_id", "description", "status"}
        assert expected.issubset(cols)

    def test_site_id_foreign_key(self):
        fk_cols = {fk.parent.name for fk in SotLocation.__table__.foreign_keys}
        assert "site_id" in fk_cols

    def test_parent_id_foreign_key(self):
        fk_cols = {fk.parent.name for fk in SotLocation.__table__.foreign_keys}
        assert "parent_id" in fk_cols

    def test_unique_constraint_site_slug(self):
        constraints = [c for c in SotLocation.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_locations_site_slug"]
        assert len(constraints) == 1

    def test_has_relationships(self):
        rel_names = {r.key for r in SotLocation.__mapper__.relationships}
        assert "site" in rel_names
        assert "parent" in rel_names
        assert "children" in rel_names
        assert "racks" in rel_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotRackModel:
    """Tests for SotRack model structure."""

    def test_table_name(self):
        assert SotRack.__tablename__ == "sot_racks"

    def test_has_required_columns(self):
        cols = {c.name for c in SotRack.__table__.columns}
        expected = {"id", "name", "slug", "site_id", "location_id", "u_height",
                    "width", "status", "description"}
        assert expected.issubset(cols)

    def test_unique_constraint_site_name(self):
        constraints = [c for c in SotRack.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_racks_site_name"]
        assert len(constraints) == 1

    def test_has_relationships(self):
        rel_names = {r.key for r in SotRack.__mapper__.relationships}
        assert "site" in rel_names
        assert "location" in rel_names
        assert "devices" in rel_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotManufacturerModel:
    """Tests for SotManufacturer model structure."""

    def test_table_name(self):
        assert SotManufacturer.__tablename__ == "sot_manufacturers"

    def test_has_required_columns(self):
        cols = {c.name for c in SotManufacturer.__table__.columns}
        expected = {"id", "name", "slug", "description"}
        assert expected.issubset(cols)

    def test_name_is_unique(self):
        assert SotManufacturer.__table__.c.name.unique is True

    def test_slug_is_unique(self):
        assert SotManufacturer.__table__.c.slug.unique is True

    def test_has_device_types_relationship(self):
        rel_names = {r.key for r in SotManufacturer.__mapper__.relationships}
        assert "device_types" in rel_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotDeviceRoleModel:
    """Tests for SotDeviceRole model structure."""

    def test_table_name(self):
        assert SotDeviceRole.__tablename__ == "sot_device_roles"

    def test_has_required_columns(self):
        cols = {c.name for c in SotDeviceRole.__table__.columns}
        expected = {"id", "name", "slug", "color", "description", "vm_role"}
        assert expected.issubset(cols)

    def test_name_is_unique(self):
        assert SotDeviceRole.__table__.c.name.unique is True

    def test_color_default(self):
        col = SotDeviceRole.__table__.c.color
        assert col.default is not None
        assert col.default.arg == "9e9e9e"


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotDeviceTypeModel:
    """Tests for SotDeviceType model structure."""

    def test_table_name(self):
        assert SotDeviceType.__tablename__ == "sot_device_types"

    def test_has_required_columns(self):
        cols = {c.name for c in SotDeviceType.__table__.columns}
        expected = {"id", "manufacturer_id", "model", "slug", "part_number",
                    "u_height", "is_full_depth", "subdevice_role", "description"}
        assert expected.issubset(cols)

    def test_manufacturer_id_foreign_key(self):
        fk_cols = {fk.parent.name for fk in SotDeviceType.__table__.foreign_keys}
        assert "manufacturer_id" in fk_cols

    def test_unique_constraint_mfr_slug(self):
        constraints = [c for c in SotDeviceType.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_device_types_mfr_slug"]
        assert len(constraints) == 1

    def test_has_template_relationships(self):
        rel_names = {r.key for r in SotDeviceType.__mapper__.relationships}
        assert "manufacturer" in rel_names
        assert "devices" in rel_names
        assert "interface_templates" in rel_names
        assert "rear_port_templates" in rel_names
        assert "front_port_templates" in rel_names
        assert "device_bay_templates" in rel_names
        assert "module_bay_templates" in rel_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotDeviceModel:
    """Tests for SotDevice model structure."""

    def test_table_name(self):
        assert SotDevice.__tablename__ == "sot_devices"

    def test_has_required_columns(self):
        cols = {c.name for c in SotDevice.__table__.columns}
        expected = {"id", "name", "device_type_id", "role_id", "site_id",
                    "location_id", "rack_id", "position", "face", "parent_device_id",
                    "status", "serial", "asset_tag", "description",
                    "leonardo_device_id", "leonardo_project_id"}
        assert expected.issubset(cols)

    def test_foreign_keys(self):
        fk_cols = {fk.parent.name for fk in SotDevice.__table__.foreign_keys}
        assert "device_type_id" in fk_cols
        assert "role_id" in fk_cols
        assert "site_id" in fk_cols
        assert "rack_id" in fk_cols
        assert "location_id" in fk_cols
        assert "parent_device_id" in fk_cols

    def test_unique_constraint_site_name(self):
        constraints = [c for c in SotDevice.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_devices_site_name"]
        assert len(constraints) == 1

    def test_has_relationships(self):
        rel_names = {r.key for r in SotDevice.__mapper__.relationships}
        assert "device_type" in rel_names
        assert "role" in rel_names
        assert "site" in rel_names
        assert "rack" in rel_names
        assert "interfaces" in rel_names
        assert "rear_ports" in rel_names
        assert "front_ports" in rel_names
        assert "parent_device" in rel_names
        assert "child_devices" in rel_names

    def test_has_indexes(self):
        idx_names = {idx.name for idx in SotDevice.__table__.indexes}
        assert "idx_sot_devices_device_type" in idx_names
        assert "idx_sot_devices_role" in idx_names
        assert "idx_sot_devices_site" in idx_names
        assert "idx_sot_devices_rack" in idx_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestTemplateModels:
    """Tests for template model structures."""

    def test_interface_template_table(self):
        assert SotInterfaceTemplate.__tablename__ == "sot_interface_templates"

    def test_interface_template_columns(self):
        cols = {c.name for c in SotInterfaceTemplate.__table__.columns}
        assert {"id", "device_type_id", "name", "label", "type", "description"}.issubset(cols)

    def test_interface_template_unique_constraint(self):
        constraints = [c for c in SotInterfaceTemplate.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_interface_templates_dt_name"]
        assert len(constraints) == 1

    def test_rear_port_template_table(self):
        assert SotRearPortTemplate.__tablename__ == "sot_rear_port_templates"

    def test_rear_port_template_columns(self):
        cols = {c.name for c in SotRearPortTemplate.__table__.columns}
        assert {"id", "device_type_id", "name", "label", "type", "positions"}.issubset(cols)

    def test_front_port_template_table(self):
        assert SotFrontPortTemplate.__tablename__ == "sot_front_port_templates"

    def test_front_port_template_has_rear_port_fk(self):
        fk_cols = {fk.parent.name for fk in SotFrontPortTemplate.__table__.foreign_keys}
        assert "rear_port_template_id" in fk_cols

    def test_device_bay_template_table(self):
        assert SotDeviceBayTemplate.__tablename__ == "sot_device_bay_templates"

    def test_device_bay_template_columns(self):
        cols = {c.name for c in SotDeviceBayTemplate.__table__.columns}
        assert {"id", "device_type_id", "name", "label", "position"}.issubset(cols)

    def test_module_bay_template_table(self):
        assert SotModuleBayTemplate.__tablename__ == "sot_module_bay_templates"

    def test_module_bay_template_columns(self):
        cols = {c.name for c in SotModuleBayTemplate.__table__.columns}
        assert {"id", "device_type_id", "name", "label", "position"}.issubset(cols)


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestInstanceModels:
    """Tests for device instance models (Interface, RearPort, FrontPort)."""

    def test_interface_table(self):
        assert SotInterface.__tablename__ == "sot_interfaces"

    def test_interface_columns(self):
        cols = {c.name for c in SotInterface.__table__.columns}
        assert {"id", "device_id", "name", "label", "type", "enabled", "description"}.issubset(cols)

    def test_interface_enabled_default(self):
        col = SotInterface.__table__.c.enabled
        assert col.default is not None
        assert col.default.arg is True

    def test_interface_unique_constraint(self):
        constraints = [c for c in SotInterface.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_sot_interfaces_device_name"]
        assert len(constraints) == 1

    def test_rear_port_table(self):
        assert SotRearPort.__tablename__ == "sot_rear_ports"

    def test_rear_port_columns(self):
        cols = {c.name for c in SotRearPort.__table__.columns}
        assert {"id", "device_id", "name", "label", "type", "positions"}.issubset(cols)

    def test_rear_port_positions_default(self):
        col = SotRearPort.__table__.c.positions
        assert col.default is not None
        assert col.default.arg == 1

    def test_front_port_table(self):
        assert SotFrontPort.__tablename__ == "sot_front_ports"

    def test_front_port_has_rear_port_fk(self):
        fk_cols = {fk.parent.name for fk in SotFrontPort.__table__.foreign_keys}
        assert "rear_port_id" in fk_cols


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestSotCableModel:
    """Tests for SotCable model structure."""

    def test_table_name(self):
        assert SotCable.__tablename__ == "sot_cables"

    def test_has_required_columns(self):
        cols = {c.name for c in SotCable.__table__.columns}
        expected = {"id", "label", "type", "status", "color", "length", "length_unit",
                    "termination_a_type", "termination_a_id",
                    "termination_b_type", "termination_b_id",
                    "description"}
        assert expected.issubset(cols)

    def test_has_termination_indexes(self):
        idx_names = {idx.name for idx in SotCable.__table__.indexes}
        assert "idx_sot_cables_term_a" in idx_names
        assert "idx_sot_cables_term_b" in idx_names

    def test_status_default(self):
        col = SotCable.__table__.c.status
        assert col.default is not None
        assert col.default.arg == "connected"


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestNetworkSwitchModel:
    """Tests for NetworkSwitch model structure."""

    def test_table_name(self):
        assert NetworkSwitch.__tablename__ == "network_switches"

    def test_has_required_columns(self):
        cols = {c.name for c in NetworkSwitch.__table__.columns}
        expected = {"id", "device_id", "project_id", "management_ip", "gateway",
                    "subnet", "hostname", "loopback_ip", "status",
                    "vlan_count", "ports_configured", "total_ports"}
        assert expected.issubset(cols)

    def test_unique_constraint_device_project(self):
        constraints = [c for c in NetworkSwitch.__table__.constraints
                       if hasattr(c, 'name') and c.name == "uq_network_switches_device_project"]
        assert len(constraints) == 1

    def test_status_default(self):
        col = NetworkSwitch.__table__.c.status
        assert col.default is not None
        assert col.default.arg == "pending"

    def test_counter_defaults(self):
        assert NetworkSwitch.__table__.c.vlan_count.default.arg == 0
        assert NetworkSwitch.__table__.c.ports_configured.default.arg == 0
        assert NetworkSwitch.__table__.c.total_ports.default.arg == 0

    def test_has_status_index(self):
        idx_names = {idx.name for idx in NetworkSwitch.__table__.indexes}
        assert "idx_network_switches_status" in idx_names


@pytest.mark.skipif(not _HAS_MODELS, reason="SoT-DB models not available")
class TestAllModelsRegistered:
    """Test that all models are properly registered in SotBase metadata."""

    def test_all_table_names_in_metadata(self):
        table_names = set(SotBase.metadata.tables.keys())
        expected = {
            "sot_sites", "sot_locations", "sot_racks",
            "sot_manufacturers", "sot_device_roles", "sot_device_types",
            "sot_devices",
            "sot_interface_templates", "sot_rear_port_templates", "sot_front_port_templates",
            "sot_device_bay_templates", "sot_module_bay_templates",
            "sot_interfaces", "sot_rear_ports", "sot_front_ports",
            "sot_cables",
            "network_switches",
        }
        assert expected.issubset(table_names), f"Missing: {expected - table_names}"

    def test_total_table_count(self):
        """Ensure the expected number of SoT tables exist."""
        table_names = set(SotBase.metadata.tables.keys())
        # At minimum 17 tables
        assert len(table_names) >= 17

    def test_all_tables_have_primary_key(self):
        for table_name, table in SotBase.metadata.tables.items():
            pk = list(table.primary_key.columns)
            assert len(pk) > 0, f"Table {table_name} has no primary key"

    def test_all_tables_have_id_column(self):
        for table_name, table in SotBase.metadata.tables.items():
            assert "id" in {c.name for c in table.columns}, \
                f"Table {table_name} missing 'id' column"
