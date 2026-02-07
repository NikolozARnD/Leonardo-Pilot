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
