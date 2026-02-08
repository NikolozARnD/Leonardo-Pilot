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


# ---------------------------------------------------------------------------
# Network switch tests
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_network_switch_lifecycle(api_client):
    """Test network switch designation: create, list, get, update, delete."""
    suffix = uuid.uuid4().hex[:8]
    device_id = f"ns-device-{suffix}"

    try:
        # Designate as network switch
        resp = api_client.post(
            "/api/sotdb/network-switches",
            json={"deviceId": device_id, "projectId": "default"},
        )
        assert resp.status_code in (200, 201), f"Designate switch failed: {resp.text}"
        assert resp.json().get("device_id") == device_id

        # Duplicate designation should be idempotent
        resp = api_client.post(
            "/api/sotdb/network-switches",
            json={"deviceId": device_id, "projectId": "default"},
        )
        assert resp.status_code in (200, 201)
        assert "already" in resp.json().get("message", "").lower()

        # List switches
        resp = api_client.get("/api/sotdb/network-switches")
        assert resp.status_code == 200
        switches = resp.json().get("switches", [])
        assert any(s.get("device_id") == device_id for s in switches)

        # List with project filter
        resp = api_client.get("/api/sotdb/network-switches?project_id=default")
        assert resp.status_code == 200
        switches = resp.json().get("switches", [])
        assert any(s.get("device_id") == device_id for s in switches)

        # Get single switch
        resp = api_client.get(f"/api/sotdb/network-switches/{device_id}")
        assert resp.status_code == 200
        switch = resp.json()
        assert switch.get("device_id") == device_id
        assert switch.get("status") == "pending"

        # Update switch
        resp = api_client.patch(
            f"/api/sotdb/network-switches/{device_id}",
            json={"management_ip": "10.0.0.1", "gateway": "10.0.0.254", "hostname": "sw-test-01"},
        )
        assert resp.status_code == 200
        updated = resp.json()
        assert updated.get("management_ip") == "10.0.0.1"

        # Delete switch
        resp = api_client.delete(f"/api/sotdb/network-switches/{device_id}")
        assert resp.status_code == 200
        assert resp.json().get("device_id") == device_id

        # Verify deleted
        resp = api_client.get(f"/api/sotdb/network-switches/{device_id}")
        assert resp.status_code == 404

    finally:
        try:
            api_client.delete(f"/api/sotdb/network-switches/{device_id}")
        except Exception:
            pass


@pytest.mark.integration
def test_sotdb_network_switch_not_found(api_client):
    """Test 404 for non-existent network switch."""
    resp = api_client.get("/api/sotdb/network-switches/nonexistent-device-9999")
    assert resp.status_code == 404

    resp = api_client.patch(
        "/api/sotdb/network-switches/nonexistent-device-9999",
        json={"management_ip": "10.0.0.1"},
    )
    assert resp.status_code == 404

    resp = api_client.delete("/api/sotdb/network-switches/nonexistent-device-9999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_network_switch_empty_update_rejected(api_client):
    """PATCH with no fields should return 400."""
    suffix = uuid.uuid4().hex[:8]
    device_id = f"ns-empty-{suffix}"

    try:
        api_client.post("/api/sotdb/network-switches", json={"deviceId": device_id})

        resp = api_client.patch(
            f"/api/sotdb/network-switches/{device_id}",
            json={},
        )
        assert resp.status_code == 400

    finally:
        try:
            api_client.delete(f"/api/sotdb/network-switches/{device_id}")
        except Exception:
            pass


# ---------------------------------------------------------------------------
# 404 response tests for CRUD endpoints
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_get_nonexistent_site(api_client):
    resp = api_client.get("/api/sotdb/sites/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_location(api_client):
    resp = api_client.get("/api/sotdb/locations/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_rack(api_client):
    resp = api_client.get("/api/sotdb/racks/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_manufacturer(api_client):
    resp = api_client.get("/api/sotdb/manufacturers/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_role(api_client):
    resp = api_client.get("/api/sotdb/roles/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_device_type(api_client):
    resp = api_client.get("/api/sotdb/device-types/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_device(api_client):
    resp = api_client.get("/api/sotdb/devices/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_interface(api_client):
    resp = api_client.get("/api/sotdb/interfaces/999999")
    assert resp.status_code == 404


@pytest.mark.integration
def test_sotdb_get_nonexistent_cable(api_client):
    resp = api_client.get("/api/sotdb/cables/999999")
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Update (PATCH) tests
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_site_update(api_client):
    """Test updating site fields."""
    suffix = uuid.uuid4().hex[:8]
    site_id = None

    try:
        resp = api_client.post(
            "/api/sotdb/sites",
            json={"name": f"Update-Site-{suffix}", "slug": f"upd-{suffix}"},
        )
        assert resp.status_code in (200, 201)
        site_id = resp.json()["id"]

        # Update name and description
        resp = api_client.patch(
            f"/api/sotdb/sites/{site_id}",
            json={"name": f"Updated-Site-{suffix}", "description": "Updated desc"},
        )
        assert resp.status_code == 200, f"PATCH site/{site_id} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data["name"] == f"Updated-Site-{suffix}"
        assert data["description"] == "Updated desc"

        # Verify with GET
        resp = api_client.get(f"/api/sotdb/sites/{site_id}")
        assert resp.status_code == 200
        assert resp.json()["description"] == "Updated desc"

    finally:
        if site_id:
            try:
                api_client.delete(f"/api/sotdb/sites/{site_id}")
            except Exception:
                pass


@pytest.mark.integration
def test_sotdb_manufacturer_update(api_client):
    """Test updating manufacturer fields."""
    suffix = uuid.uuid4().hex[:8]
    mfr_id = None

    try:
        resp = api_client.post(
            "/api/sotdb/manufacturers",
            json={"name": f"Mfr-{suffix}", "slug": f"mfr-{suffix}"},
        )
        assert resp.status_code in (200, 201)
        mfr_id = resp.json()["id"]

        resp = api_client.patch(
            f"/api/sotdb/manufacturers/{mfr_id}",
            json={"description": "Updated description"},
        )
        assert resp.status_code == 200
        assert resp.json()["description"] == "Updated description"

    finally:
        if mfr_id:
            try:
                api_client.delete(f"/api/sotdb/manufacturers/{mfr_id}")
            except Exception:
                pass


@pytest.mark.integration
def test_sotdb_device_role_update(api_client):
    """Test updating device role fields."""
    suffix = uuid.uuid4().hex[:8]
    role_id = None

    try:
        resp = api_client.post(
            "/api/sotdb/roles",
            json={"name": f"Role-{suffix}", "slug": f"role-{suffix}", "color": "ff0000"},
        )
        assert resp.status_code in (200, 201)
        role_id = resp.json()["id"]

        resp = api_client.patch(
            f"/api/sotdb/roles/{role_id}",
            json={"color": "00ff00", "description": "Updated"},
        )
        assert resp.status_code == 200, f"PATCH role/{role_id} failed: {resp.status_code} {resp.text}"
        assert resp.json()["color"] == "00ff00"
        assert resp.json()["description"] == "Updated"

    finally:
        if role_id:
            try:
                api_client.delete(f"/api/sotdb/roles/{role_id}")
            except Exception:
                pass


@pytest.mark.integration
def test_sotdb_device_update(api_client):
    """Test updating device fields."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Dev-Upd-Site-{suffix}", "slug": f"dev-upd-site-{suffix}"})
        assert resp.status_code in (200, 201), f"Create site failed: {resp.status_code} {resp.text}"
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"Dev-Upd-Mfg-{suffix}", "slug": f"dev-upd-mfg-{suffix}"})
        assert resp.status_code in (200, 201), f"Create manufacturer failed: {resp.status_code} {resp.text}"
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/roles", json={"name": f"Dev-Upd-Role-{suffix}", "slug": f"dev-upd-role-{suffix}"})
        assert resp.status_code in (200, 201), f"Create role failed: {resp.status_code} {resp.text}"
        ids["role"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"Dev-Upd-DT-{suffix}", "slug": f"dev-upd-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201), f"Create device-type failed: {resp.status_code} {resp.text}"
        ids["device_type"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/devices", json={
            "name": f"Dev-Upd-{suffix}", "site_id": ids["site"],
            "device_type_id": ids["device_type"], "role_id": ids["role"],
        })
        assert resp.status_code in (200, 201), f"Create device failed: {resp.status_code} {resp.text}"
        ids["device"] = resp.json()["id"]

        # Update device
        resp = api_client.patch(
            f"/api/sotdb/devices/{ids['device']}",
            json={"serial": "SN-123", "status": "staged", "description": "Updated device"},
        )
        assert resp.status_code == 200, f"PATCH device/{ids['device']} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data["serial"] == "SN-123"
        assert data["status"] == "staged"
        assert data["description"] == "Updated device"

    finally:
        for resource in ("device", "device_type", "role", "manufacturer", "site"):
            if resource in ids:
                endpoint_map = {"device": "devices", "device_type": "device-types", "role": "roles", "manufacturer": "manufacturers", "site": "sites"}
                try:
                    api_client.delete(f"/api/sotdb/{endpoint_map[resource]}/{ids[resource]}")
                except Exception:
                    pass


# ---------------------------------------------------------------------------
# Filtering tests
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_list_devices_filtered_by_site(api_client):
    """Test listing devices filtered by site_slug."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Filter-Site-{suffix}", "slug": f"filter-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]
        site_slug = resp.json()["slug"]

        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"Filter-Mfg-{suffix}", "slug": f"filter-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/roles", json={"name": f"Filter-Role-{suffix}", "slug": f"filter-role-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["role"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={"model": f"Filter-DT-{suffix}", "slug": f"filter-dt-{suffix}", "manufacturer_id": ids["manufacturer"]})
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/devices", json={
            "name": f"Filter-Dev-{suffix}", "site_id": ids["site"],
            "device_type_id": ids["device_type"], "role_id": ids["role"],
        })
        assert resp.status_code in (200, 201)
        ids["device"] = resp.json()["id"]

        # Filter by site slug (query param alias is "site", not "site_slug")
        resp = api_client.get(f"/api/sotdb/devices?site={site_slug}")
        assert resp.status_code == 200
        devices = resp.json()
        assert len(devices) >= 1
        assert all(d["site"]["slug"] == site_slug for d in devices if d.get("site"))

    finally:
        for resource in ("device", "device_type", "role", "manufacturer", "site"):
            if resource in ids:
                endpoint_map = {"device": "devices", "device_type": "device-types", "role": "roles", "manufacturer": "manufacturers", "site": "sites"}
                try:
                    api_client.delete(f"/api/sotdb/{endpoint_map[resource]}/{ids[resource]}")
                except Exception:
                    pass


@pytest.mark.integration
def test_sotdb_list_locations_filtered_by_site(api_client):
    """Test listing locations filtered by site_id."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Loc-Filter-Site-{suffix}", "slug": f"loc-filter-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/locations", json={
            "name": f"Loc-{suffix}", "slug": f"loc-{suffix}", "site_id": ids["site"],
        })
        assert resp.status_code in (200, 201)
        ids["location"] = resp.json()["id"]

        # Filter by site_id
        resp = api_client.get(f"/api/sotdb/locations?site_id={ids['site']}")
        assert resp.status_code == 200
        locs = resp.json()
        assert len(locs) >= 1
        assert all(l["site_id"] == ids["site"] for l in locs)

    finally:
        for res, ep in [("location", "locations"), ("site", "sites")]:
            if res in ids:
                try:
                    api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception:
                    pass


@pytest.mark.integration
def test_sotdb_list_racks_filtered_by_site(api_client):
    """Test listing racks filtered by site_id."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Rack-Filter-Site-{suffix}", "slug": f"rack-filter-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/racks", json={
            "name": f"Rack-{suffix}", "site_id": ids["site"],
        })
        assert resp.status_code in (200, 201)
        ids["rack"] = resp.json()["id"]

        # Filter by site_id
        resp = api_client.get(f"/api/sotdb/racks?site_id={ids['site']}")
        assert resp.status_code == 200
        racks = resp.json()
        assert len(racks) >= 1
        assert all(r["site_id"] == ids["site"] for r in racks)

    finally:
        for res, ep in [("rack", "racks"), ("site", "sites")]:
            if res in ids:
                try:
                    api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception:
                    pass


# ---------------------------------------------------------------------------
# Health endpoint test
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_health_endpoint(api_client):
    """Test that /api/sotdb/health returns ok."""
    resp = api_client.get("/api/sotdb/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data.get("status") == "ok" or "ok" in str(data).lower()


# ---------------------------------------------------------------------------
# Additional PATCH tests for location, rack, device-type
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_location_update(api_client):
    """Test updating location fields."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Loc-Upd-Site-{suffix}", "slug": f"loc-upd-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/locations", json={
            "name": f"Loc-Upd-{suffix}", "slug": f"loc-upd-{suffix}", "site_id": ids["site"],
        })
        assert resp.status_code in (200, 201)
        ids["location"] = resp.json()["id"]

        # Update location
        resp = api_client.patch(
            f"/api/sotdb/locations/{ids['location']}",
            json={"name": f"Loc-Updated-{suffix}", "description": "Updated loc desc"},
        )
        assert resp.status_code == 200, f"PATCH location/{ids['location']} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data["name"] == f"Loc-Updated-{suffix}"
        assert data["description"] == "Updated loc desc"

        # Verify with GET
        resp = api_client.get(f"/api/sotdb/locations/{ids['location']}")
        assert resp.status_code == 200
        assert resp.json()["description"] == "Updated loc desc"

    finally:
        for res, ep in [("location", "locations"), ("site", "sites")]:
            if res in ids:
                try:
                    api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception:
                    pass


@pytest.mark.integration
def test_sotdb_rack_update(api_client):
    """Test updating rack fields."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Rack-Upd-Site-{suffix}", "slug": f"rack-upd-site-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["site"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/racks", json={
            "name": f"Rack-Upd-{suffix}", "site_id": ids["site"], "u_height": 42,
        })
        assert resp.status_code in (200, 201)
        ids["rack"] = resp.json()["id"]

        # Update rack
        resp = api_client.patch(
            f"/api/sotdb/racks/{ids['rack']}",
            json={"u_height": 24, "description": "Updated rack"},
        )
        assert resp.status_code == 200, f"PATCH rack/{ids['rack']} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data["u_height"] == 24
        assert data["description"] == "Updated rack"

    finally:
        for res, ep in [("rack", "racks"), ("site", "sites")]:
            if res in ids:
                try:
                    api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception:
                    pass


@pytest.mark.integration
def test_sotdb_device_type_update(api_client):
    """Test updating device type fields."""
    suffix = uuid.uuid4().hex[:8]
    ids = {}

    try:
        resp = api_client.post("/api/sotdb/manufacturers", json={"name": f"DT-Upd-Mfg-{suffix}", "slug": f"dt-upd-mfg-{suffix}"})
        assert resp.status_code in (200, 201)
        ids["manufacturer"] = resp.json()["id"]

        resp = api_client.post("/api/sotdb/device-types", json={
            "model": f"DT-Upd-{suffix}", "slug": f"dt-upd-{suffix}", "manufacturer_id": ids["manufacturer"],
        })
        assert resp.status_code in (200, 201)
        ids["device_type"] = resp.json()["id"]

        # Update device type
        resp = api_client.patch(
            f"/api/sotdb/device-types/{ids['device_type']}",
            json={"u_height": 3, "description": "Updated DT", "part_number": "PN-999"},
        )
        assert resp.status_code == 200, f"PATCH device-type/{ids['device_type']} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data["u_height"] == 3
        assert data["description"] == "Updated DT"
        assert data["part_number"] == "PN-999"

    finally:
        for res, ep in [("device_type", "device-types"), ("manufacturer", "manufacturers")]:
            if res in ids:
                try:
                    api_client.delete(f"/api/sotdb/{ep}/{ids[res]}")
                except Exception:
                    pass


@pytest.mark.integration
def test_sotdb_delete_site_cascades_to_rack(api_client):
    """Deleting a site should cascade-delete its racks."""
    suffix = uuid.uuid4().hex[:8]
    site_id = None

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Cascade-Rack-Site-{suffix}", "slug": f"cascade-rack-{suffix}"})
        assert resp.status_code in (200, 201)
        site_id = resp.json()["id"]

        resp = api_client.post("/api/sotdb/racks", json={
            "name": f"Cascade-Rack-{suffix}", "site_id": site_id,
        })
        assert resp.status_code in (200, 201)
        rack_id = resp.json()["id"]

        # Delete site
        resp = api_client.delete(f"/api/sotdb/sites/{site_id}")
        assert resp.status_code in (200, 204)
        site_id = None

        # Rack should be gone (cascade delete)
        resp = api_client.get(f"/api/sotdb/racks/{rack_id}")
        assert resp.status_code == 404, (
            f"Rack {rack_id} should have been cascade-deleted with site, "
            f"but got {resp.status_code}: {resp.text}"
        )

    finally:
        if site_id:
            try:
                api_client.delete(f"/api/sotdb/sites/{site_id}")
            except Exception:
                pass


# ---------------------------------------------------------------------------
# Delete cascade verification
# ---------------------------------------------------------------------------

@pytest.mark.integration
def test_sotdb_delete_site_cascades_to_location(api_client):
    """Deleting a site should cascade-delete its locations."""
    suffix = uuid.uuid4().hex[:8]
    site_id = None

    try:
        resp = api_client.post("/api/sotdb/sites", json={"name": f"Cascade-Site-{suffix}", "slug": f"cascade-{suffix}"})
        assert resp.status_code in (200, 201)
        site_id = resp.json()["id"]

        resp = api_client.post("/api/sotdb/locations", json={
            "name": f"Cascade-Loc-{suffix}", "slug": f"cascade-loc-{suffix}", "site_id": site_id,
        })
        assert resp.status_code in (200, 201)
        loc_id = resp.json()["id"]

        # Delete site
        resp = api_client.delete(f"/api/sotdb/sites/{site_id}")
        assert resp.status_code in (200, 204), f"Delete site failed: {resp.status_code} {resp.text}"
        site_id = None  # Don't try to clean up

        # Location should be gone (cascade delete)
        resp = api_client.get(f"/api/sotdb/locations/{loc_id}")
        assert resp.status_code == 404, (
            f"Location {loc_id} should have been cascade-deleted with site, "
            f"but got {resp.status_code}: {resp.text}"
        )

    finally:
        if site_id:
            try:
                api_client.delete(f"/api/sotdb/sites/{site_id}")
            except Exception:
                pass
