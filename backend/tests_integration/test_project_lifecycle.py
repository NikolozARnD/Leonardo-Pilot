"""Integration tests for project CRUD lifecycle."""

import uuid

import pytest


@pytest.mark.integration
def test_project_crud(api_client, valid_graph):
    project_name = f"test-project-{uuid.uuid4().hex[:8]}"
    project_id = None

    try:
        # CREATE
        resp = api_client.post(
            "/api/projects",
            json={"name": project_name, "state": valid_graph},
        )
        assert resp.status_code in (200, 201), f"Create failed: {resp.text}"
        data = resp.json()
        project_id = data.get("id") or data.get("projectId") or data.get("project_id")
        assert project_id is not None

        # READ
        resp = api_client.get(f"/api/projects/{project_id}")
        assert resp.status_code == 200
        data = resp.json()
        assert data.get("name") == project_name or data.get("id") == project_id

        # UPDATE
        updated_graph = dict(valid_graph)
        updated_graph["devices"] = valid_graph["devices"] + [
            {
                "id": "sw-001",
                "role": "switcher",
                "ports": [
                    {"id": "SDI Input 1", "family": "SDI", "direction": "Input", "index": 1}
                ],
            }
        ]
        resp = api_client.patch(
            f"/api/projects/{project_id}",
            json={"name": project_name, "state": updated_graph},
        )
        assert resp.status_code == 200

        # DELETE
        resp = api_client.delete(f"/api/projects/{project_id}")
        assert resp.status_code in (200, 204)

        # CONFIRM DELETED
        resp = api_client.get(f"/api/projects/{project_id}")
        assert resp.status_code == 404

    finally:
        if project_id:
            try:
                api_client.delete(f"/api/projects/{project_id}")
            except Exception:
                pass
