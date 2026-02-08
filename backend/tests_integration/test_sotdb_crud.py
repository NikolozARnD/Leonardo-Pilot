"""Integration tests for SoT-DB CRUD operations."""

import uuid

import pytest


@pytest.mark.integration
def test_sotdb_site_lifecycle(api_client):
    slug = f"test-site-{uuid.uuid4().hex[:8]}"
    site_id = None

    try:
        # Create site
        resp = api_client.post(
            "/api/sotdb/sites",
            json={"name": f"Test Site {slug}", "slug": slug},
        )
        assert resp.status_code in (200, 201), f"Create site failed: {resp.text}"
        data = resp.json()
        site_id = data.get("id")
        assert data.get("slug") == slug

        # Check stats
        resp = api_client.get("/api/sotdb/stats")
        assert resp.status_code == 200

        # Delete site
        resp = api_client.delete(f"/api/sotdb/sites/{site_id}")
        assert resp.status_code in (200, 204)

    finally:
        if site_id:
            try:
                api_client.delete(f"/api/sotdb/sites/{site_id}")
            except Exception:
                pass


@pytest.mark.integration
def test_sotdb_full_hierarchy(api_client):
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        # Site
        resp = api_client.post(
            "/api/sotdb/sites",
            json={"name": f"Hierarchy Site {suffix}", "slug": f"hier-{suffix}"},
        )
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json().get("id")

        # Manufacturer
        resp = api_client.post(
            "/api/sotdb/manufacturers",
            json={"name": f"Test Mfg {suffix}", "slug": f"mfg-{suffix}"},
        )
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json().get("id")

        # Role
        resp = api_client.post(
            "/api/sotdb/roles",
            json={"name": f"Test Role {suffix}", "slug": f"role-{suffix}"},
        )
        assert resp.status_code in (200, 201)
        ids["role"] = resp.json().get("id")

        # Device type
        resp = api_client.post(
            "/api/sotdb/device-types",
            json={
                "model": f"DT-{suffix}",
                "slug": f"dt-{suffix}",
                "manufacturer_id": ids["manufacturer"],
            },
        )
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json().get("id")

        # Location
        resp = api_client.post(
            "/api/sotdb/locations",
            json={
                "name": f"Location {suffix}",
                "slug": f"loc-{suffix}",
                "site_id": ids["site"],
            },
        )
        assert resp.status_code in (200, 201)
        ids["location"] = resp.json().get("id")

        # Rack
        resp = api_client.post(
            "/api/sotdb/racks",
            json={
                "name": f"Rack {suffix}",
                "site_id": ids["site"],
                "location_id": ids["location"],
            },
        )
        assert resp.status_code in (200, 201)
        ids["rack"] = resp.json().get("id")

        # Device
        resp = api_client.post(
            "/api/sotdb/devices",
            json={
                "name": f"Device {suffix}",
                "site_id": ids["site"],
                "device_type_id": ids["device_type"],
                "role_id": ids["role"],
                "location_id": ids["location"],
                "rack_id": ids["rack"],
            },
        )
        assert resp.status_code in (200, 201)
        device_data = resp.json()
        ids["device"] = device_data.get("id")

        # Verify device has correct FK references
        assert device_data.get("site_id") == ids["site"]
        assert device_data.get("device_type_id") == ids["device_type"]
        assert device_data.get("role_id") == ids["role"]

    finally:
        # Delete in reverse order
        for resource in ("device", "rack", "location", "device_type", "role", "manufacturer", "site"):
            resource_id = ids.get(resource)
            if resource_id is None:
                continue
            endpoint_map = {
                "device": "devices",
                "rack": "racks",
                "location": "locations",
                "device_type": "device-types",
                "role": "roles",
                "manufacturer": "manufacturers",
                "site": "sites",
            }
            try:
                api_client.delete(f"/api/sotdb/{endpoint_map[resource]}/{resource_id}")
            except Exception:
                pass


@pytest.mark.integration
def test_sotdb_interface_lifecycle(api_client):
    """Test full interface CRUD: create, list, get, update, delete."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        # Setup: site, manufacturer, role, device type, device
        resp = api_client.post("/api/sotdb/sites", json={"name": f"IF-Site-{suffix}", "slug": f"if-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"IF-Mfg-{suffix}", "slug": f"if-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/roles", json={"name": f"IF-Role-{suffix}", "slug": f"if-role-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["role"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"IF-DT-{suffix}", "slug": f"if-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/devices", json={"name": f"IF-Dev-{suffix}", "site_id": ids["site"], "device_type_id": ids["device_type"], "role_id": ids["role"]})
        assert resp.status_code in (200, 201)
        ids["device"] = resp.json()["id"]

        # Create interface
        resp = api_client.post("/api/sotdb/interfaces", json={
            "device_id": ids["device"],
            "name": "eth0",
            "type": "1000base-t",
            "description": "Management interface",
        })
        assert resp.status_code in (200, 201), f"Create interface failed: {resp.text}"
        iface_data = resp.json()
        ids["interface"] = iface_data["id"]
        assert iface_data["name"] == "eth0"
        assert iface_data["type"] == "1000base-t"

        # List interfaces (all)
        resp = api_client.get("/api/sotdb/interfaces")
        assert resp.status_code == 200
        ifaces = resp.json()
        assert any(i["id"] == ids["interface"] for i in ifaces)

        # List interfaces (filtered by device)
        resp = api_client.get(f"/api/sotdb/interfaces?device_id={ids['device']}")
        assert resp.status_code == 200
        ifaces = resp.json()
        assert len(ifaces) >= 1
        assert all(i["device_id"] == ids["device"] for i in ifaces)

        # Get single interface
        resp = api_client.get(f"/api/sotdb/interfaces/{ids['interface']}")
        assert resp.status_code == 200
        iface = resp.json()
        assert iface["name"] == "eth0"

        # Update interface
        resp = api_client.patch(f"/api/sotdb/interfaces/{ids['interface']}", json={"name": "mgmt0", "enabled": False})
        assert resp.status_code == 200
        updated = resp.json()
        assert updated["name"] == "mgmt0"
        assert updated["enabled"] is False

        # Delete interface
        resp = api_client.delete(f"/api/sotdb/interfaces/{ids['interface']}")
        assert resp.status_code in (200, 204)
        ids.pop("interface")

        # Verify deletion
        resp = api_client.get(f"/api/sotdb/interfaces?device_id={ids['device']}")
        assert resp.status_code == 200
        assert len(resp.json()) == 0

    finally:
        if "interface" in ids:
            try: api_client.delete(f"/api/sotdb/interfaces/{ids['interface']}")
            except Exception: pass
        for resource in ("device", "device_type", "role", "manufacturer", "site"):
            if resource in ids:
                endpoint_map = {"device": "devices", "device_type": "device-types", "role": "roles", "manufacturer": "manufacturers", "site": "sites"}
                try: api_client.delete(f"/api/sotdb/{endpoint_map[resource]}/{ids[resource]}")
                except Exception: pass


@pytest.mark.integration
def test_sotdb_port_lifecycle(api_client):
    """Test rear port and front port CRUD lifecycle."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        # Setup infrastructure
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Port-Site-{suffix}", "slug": f"port-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"Port-Mfg-{suffix}", "slug": f"port-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/roles", json={"name": f"Port-Role-{suffix}", "slug": f"port-role-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["role"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"Port-DT-{suffix}", "slug": f"port-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/devices", json={"name": f"Port-Dev-{suffix}", "site_id": ids["site"], "device_type_id": ids["device_type"], "role_id": ids["role"]})
        assert resp.status_code in (200, 201)
        ids["device"] = resp.json()["id"]

        # Create rear port
        resp = api_client.post("/api/sotdb/rear-ports", json={
            "device_id": ids["device"], "name": "SDI In 1", "type": "bnc", "positions": 1, "description": "dir=IN",
        })
        assert resp.status_code in (200, 201), f"Create rear port failed: {resp.text}"
        ids["rear_port"] = resp.json()["id"]
        assert resp.json()["name"] == "SDI In 1"
        assert resp.json()["type"] == "bnc"

        # List rear ports
        resp = api_client.get(f"/api/sotdb/rear-ports?device_id={ids['device']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Get rear port
        resp = api_client.get(f"/api/sotdb/rear-ports/{ids['rear_port']}")
        assert resp.status_code == 200

        # Update rear port
        resp = api_client.patch(f"/api/sotdb/rear-ports/{ids['rear_port']}", json={"name": "SDI In 1 Updated", "positions": 2})
        assert resp.status_code == 200
        assert resp.json()["name"] == "SDI In 1 Updated"
        assert resp.json()["positions"] == 2

        # Create front port
        resp = api_client.post("/api/sotdb/front-ports", json={
            "device_id": ids["device"], "name": "SDI Out 1", "type": "bnc", "rear_port_id": ids["rear_port"], "description": "dir=OUT",
        })
        assert resp.status_code in (200, 201), f"Create front port failed: {resp.text}"
        ids["front_port"] = resp.json()["id"]

        # List front ports
        resp = api_client.get(f"/api/sotdb/front-ports?device_id={ids['device']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Get front port
        resp = api_client.get(f"/api/sotdb/front-ports/{ids['front_port']}")
        assert resp.status_code == 200
        assert resp.json()["rear_port_id"] == ids["rear_port"]

        # Update front port
        resp = api_client.patch(f"/api/sotdb/front-ports/{ids['front_port']}", json={"name": "SDI Out 1 Updated"})
        assert resp.status_code == 200
        assert resp.json()["name"] == "SDI Out 1 Updated"

        # Delete front port first (depends on rear port)
        resp = api_client.delete(f"/api/sotdb/front-ports/{ids['front_port']}")
        assert resp.status_code in (200, 204)
        ids.pop("front_port")

        # Delete rear port
        resp = api_client.delete(f"/api/sotdb/rear-ports/{ids['rear_port']}")
        assert resp.status_code in (200, 204)
        ids.pop("rear_port")

    finally:
        for res, ep in [("front_port", "front-ports"), ("rear_port", "rear-ports"), ("device", "devices"), ("device_type", "device-types"), ("role", "roles"), ("manufacturer", "manufacturers"), ("site", "sites")]:
            if res in ids:
                try: api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception: pass


@pytest.mark.integration
def test_sotdb_cable_lifecycle(api_client):
    """Test cable CRUD lifecycle with interface terminations."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        # Setup: site, mfg, role, device type, device, two interfaces
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Cable-Site-{suffix}", "slug": f"cable-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"Cable-Mfg-{suffix}", "slug": f"cable-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/roles", json={"name": f"Cable-Role-{suffix}", "slug": f"cable-role-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["role"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"Cable-DT-{suffix}", "slug": f"cable-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/devices", json={"name": f"Cable-Dev-{suffix}", "site_id": ids["site"], "device_type_id": ids["device_type"], "role_id": ids["role"]})
        assert resp.status_code in (200, 201)
        ids["device"] = resp.json()["id"]

        # Two interfaces for cable terminations
        resp = api_client.post("/api/sotdb/interfaces", json={"device_id": ids["device"], "name": "eth0", "type": "1000base-t"})
        assert resp.status_code in (200, 201)
        ids["iface_a"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/interfaces", json={"device_id": ids["device"], "name": "eth1", "type": "1000base-t"})
        assert resp.status_code in (200, 201)
        ids["iface_b"] = resp.json()["id"]

        # Create cable
        resp = api_client.post("/api/sotdb/cables", json={
            "termination_a_type": "interface",
            "termination_a_id": ids["iface_a"],
            "termination_b_type": "interface",
            "termination_b_id": ids["iface_b"],
            "type": "cat6",
            "label": f"Cable-{suffix}",
            "status": "connected",
            "length": 5.0,
            "length_unit": "m",
        })
        assert resp.status_code in (200, 201), f"Create cable failed: {resp.text}"
        cable_data = resp.json()
        ids["cable"] = cable_data["id"]
        assert cable_data["label"] == f"Cable-{suffix}"
        assert cable_data["type"] == "cat6"
        assert cable_data["status"] == "connected"
        assert cable_data["length"] == 5.0

        # List cables
        resp = api_client.get("/api/sotdb/cables")
        assert resp.status_code == 200
        cables = resp.json()
        assert any(c["id"] == ids["cable"] for c in cables)

        # Get single cable
        resp = api_client.get(f"/api/sotdb/cables/{ids['cable']}")
        assert resp.status_code == 200
        assert resp.json()["label"] == f"Cable-{suffix}"

        # Update cable
        resp = api_client.patch(f"/api/sotdb/cables/{ids['cable']}", json={"label": "Updated Cable", "status": "planned"})
        assert resp.status_code == 200
        assert resp.json()["label"] == "Updated Cable"
        assert resp.json()["status"] == "planned"

        # Delete cable
        resp = api_client.delete(f"/api/sotdb/cables/{ids['cable']}")
        assert resp.status_code in (200, 204)
        ids.pop("cable")

    finally:
        for res, ep in [("cable", "cables"), ("iface_a", "interfaces"), ("iface_b", "interfaces"), ("device", "devices"), ("device_type", "device-types"), ("role", "roles"), ("manufacturer", "manufacturers"), ("site", "sites")]:
            if res in ids:
                try: api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception: pass


@pytest.mark.integration
def test_sotdb_stats_include_new_counts(api_client):
    """Test that stats include interfaces, ports, and cables counts."""
    resp = api_client.get("/api/sotdb/stats")
    assert resp.status_code == 200
    data = resp.json()
    # New count fields should exist
    assert "interfaces" in data
    assert "rear_ports" in data
    assert "front_ports" in data
    assert "cables" in data
    # All should be non-negative integers
    assert isinstance(data["interfaces"], int)
    assert isinstance(data["rear_ports"], int)
    assert isinstance(data["front_ports"], int)
    assert isinstance(data["cables"], int)


@pytest.mark.integration
def test_sotdb_choices_endpoint(api_client):
    """Test that /api/sotdb/choices returns type choices without needing NetBox."""
    resp = api_client.get("/api/sotdb/choices")
    assert resp.status_code == 200
    data = resp.json()
    assert "interface_types" in data
    assert "rear_port_types" in data
    assert "front_port_types" in data
    assert "cable_types" in data
    assert "role_colors" in data
    # Check that each list has items
    assert len(data["interface_types"]) > 5
    assert len(data["rear_port_types"]) > 5
    assert len(data["cable_types"]) > 5
    assert len(data["role_colors"]) >= 10


@pytest.mark.integration
def test_sotdb_netbox_status_endpoint(api_client):
    """Test that /api/sotdb/netbox-status returns NetBox availability info."""
    resp = api_client.get("/api/sotdb/netbox-status")
    assert resp.status_code == 200
    data = resp.json()
    assert "netbox_enabled" in data
    assert isinstance(data["netbox_enabled"], bool)


@pytest.mark.integration
def test_sotdb_template_lifecycle(api_client):
    """Test interface/port template CRUD within a device type."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        # Setup: manufacturer, device type
        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"Tpl-Mfg-{suffix}", "slug": f"tpl-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"Tpl-DT-{suffix}", "slug": f"tpl-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        # Create interface template
        resp = api_client.post("/api/sotdb/interface-templates", json={
            "device_type_id": ids["device_type"], "name": "ge-0/0/0", "type": "1000base-t",
        })
        assert resp.status_code in (200, 201)
        ids["iface_tpl"] = resp.json()["id"]

        # List interface templates
        resp = api_client.get(f"/api/sotdb/interface-templates?device_type_id={ids['device_type']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Get interface template
        resp = api_client.get(f"/api/sotdb/interface-templates/{ids['iface_tpl']}")
        assert resp.status_code == 200
        assert resp.json()["name"] == "ge-0/0/0"

        # Create rear port template
        resp = api_client.post("/api/sotdb/rear-port-templates", json={
            "device_type_id": ids["device_type"], "name": "RP-1", "type": "bnc", "positions": 4,
        })
        assert resp.status_code in (200, 201)
        ids["rpt"] = resp.json()["id"]

        # List rear port templates
        resp = api_client.get(f"/api/sotdb/rear-port-templates?device_type_id={ids['device_type']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Create front port template
        resp = api_client.post("/api/sotdb/front-port-templates", json={
            "device_type_id": ids["device_type"], "name": "FP-1", "type": "bnc",
        })
        assert resp.status_code in (200, 201)
        ids["fpt"] = resp.json()["id"]

        # List front port templates
        resp = api_client.get(f"/api/sotdb/front-port-templates?device_type_id={ids['device_type']}")
        assert resp.status_code == 200

        # Create device bay template
        resp = api_client.post("/api/sotdb/device-bay-templates", json={
            "device_type_id": ids["device_type"], "name": "Bay 1", "position": 1,
        })
        assert resp.status_code in (200, 201)
        ids["dbt"] = resp.json()["id"]

        # List device bay templates
        resp = api_client.get(f"/api/sotdb/device-bay-templates?device_type_id={ids['device_type']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Create module bay template
        resp = api_client.post("/api/sotdb/module-bay-templates", json={
            "device_type_id": ids["device_type"], "name": "Module 1",
        })
        assert resp.status_code in (200, 201)
        ids["mbt"] = resp.json()["id"]

        # List module bay templates
        resp = api_client.get(f"/api/sotdb/module-bay-templates?device_type_id={ids['device_type']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

        # Clean up templates
        for tpl, ep in [("mbt", "module-bay-templates"), ("dbt", "device-bay-templates"), ("fpt", "front-port-templates"), ("rpt", "rear-port-templates"), ("iface_tpl", "interface-templates")]:
            if tpl in ids:
                resp = api_client.delete(f"/api/sotdb/{ep}/{ids[tpl]}")
                assert resp.status_code in (200, 204)
                ids.pop(tpl)

    finally:
        for res, ep in [("mbt", "module-bay-templates"), ("dbt", "device-bay-templates"), ("fpt", "front-port-templates"), ("rpt", "rear-port-templates"), ("iface_tpl", "interface-templates"), ("device_type", "device-types"), ("manufacturer", "manufacturers")]:
            if res in ids:
                try: api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception: pass
