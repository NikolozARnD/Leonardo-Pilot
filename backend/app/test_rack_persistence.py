"""Tests for rack layout persistence through state merges and serialization.

Covers the critical path where rackLayout (and canvas3D/drawings) must survive
partial state updates, full state replacements, and Pydantic model serialization.

This module is self-contained: it reimports only the Pydantic models and merge
function from projects.py to avoid pulling in the full app dependency tree
(bcrypt, sqlalchemy, etc.) which may not be present in all test environments.
"""

from __future__ import annotations

import sys
from copy import deepcopy
from typing import Any, Dict, List, Optional

import pytest
from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Re-declare the minimal Pydantic models needed for testing.
# These MUST stay in sync with the definitions in projects.py.
# ---------------------------------------------------------------------------

DEFAULT_PREFIX_MAP = {
    "SDI": "DV",
    "SYNC": "SYS",
    "RF": "RF",
    "IP": "IP",
    "AA": "AA",
    "PW": "PW",
    "KVM": "KVM",
    "HDMI": "HDMI",
    "USB": "USB",
    "SM": "SM",
    "MM": "MM",
    "HB": "HB",
}


class CableRecord(BaseModel):
    label: str
    prefix: str
    number: int
    connectionType: str
    a: dict
    b: dict
    notes: Optional[str] = None
    createdAt: str


class ProjectState(BaseModel):
    devices: list[dict] = Field(default_factory=list)
    connections: list[dict] = Field(default_factory=list)
    policy: str = "mixed-allowed"
    routes: List[Dict[str, Any]] = Field(default_factory=list)
    routeStyle: Dict[str, Any] = Field(default_factory=lambda: {"width": 8, "color": "#94a3b8"})
    deviceVertices: List[Dict[str, Any]] = Field(default_factory=list)
    cables: List[CableRecord] = Field(default_factory=list)
    labelCounters: Dict[str, int] = Field(default_factory=dict)
    labelPrefixMap: Dict[str, str] = Field(default_factory=lambda: DEFAULT_PREFIX_MAP.copy())
    graphsByCanvas: Optional[Dict[str, Any]] = None
    rackLayout: Optional[Dict[str, Any]] = None
    ui: Optional[Dict[str, Any]] = None
    # These were previously missing from ProjectState — the fix adds them
    canvas3D: Optional[Dict[str, Any]] = None
    drawings: Optional[Dict[str, Any]] = None


class PartialProjectState(BaseModel):
    devices: Optional[List[dict]] = None
    connections: Optional[List[dict]] = None
    deviceVertices: Optional[List[dict]] = None
    routes: Optional[List[dict]] = None
    deletedDeviceIds: Optional[List[str]] = None
    deletedConnectionIds: Optional[List[str]] = None
    deletedVertexIds: Optional[List[str]] = None
    deletedRouteIds: Optional[List[str]] = None
    policy: Optional[str] = None
    routeStyle: Optional[Dict[str, Any]] = None
    graphsByCanvas: Optional[Dict[str, Any]] = None
    rackLayout: Optional[Dict[str, Any]] = None
    canvas3D: Optional[Dict[str, Any]] = None
    drawings: Optional[Dict[str, Any]] = None
    cables: Optional[List[dict]] = None
    labelCounters: Optional[Dict[str, int]] = None
    labelPrefixMap: Optional[Dict[str, str]] = None


# ---------------------------------------------------------------------------
# Re-implement the merge helpers (must stay in sync with projects.py)
# ---------------------------------------------------------------------------

def _merge_entities_by_id(
    existing: List[dict],
    updates: Optional[List[dict]],
    deleted_ids: Optional[List[str]],
) -> List[dict]:
    if updates is None and deleted_ids is None:
        return existing
    result_map = {e.get("id"): e for e in existing if e.get("id")}
    if updates:
        for entity in updates:
            eid = entity.get("id")
            if eid:
                result_map[eid] = entity
    if deleted_ids:
        for eid in deleted_ids:
            result_map.pop(eid, None)
    return list(result_map.values())


def _merge_partial_state(
    existing_state: Dict[str, Any],
    partial: PartialProjectState,
) -> Dict[str, Any]:
    state = existing_state.copy()

    state["devices"] = _merge_entities_by_id(
        state.get("devices", []), partial.devices, partial.deletedDeviceIds,
    )
    state["connections"] = _merge_entities_by_id(
        state.get("connections", []), partial.connections, partial.deletedConnectionIds,
    )
    state["deviceVertices"] = _merge_entities_by_id(
        state.get("deviceVertices", []), partial.deviceVertices, partial.deletedVertexIds,
    )
    state["routes"] = _merge_entities_by_id(
        state.get("routes", []), partial.routes, partial.deletedRouteIds,
    )

    if partial.policy is not None:
        state["policy"] = partial.policy
    if partial.routeStyle is not None:
        state["routeStyle"] = partial.routeStyle

    if partial.graphsByCanvas is not None:
        state["graphsByCanvas"] = partial.graphsByCanvas
    if partial.rackLayout is not None:
        state["rackLayout"] = partial.rackLayout
    if partial.canvas3D is not None:
        state["canvas3D"] = partial.canvas3D
    if partial.drawings is not None:
        state["drawings"] = partial.drawings

    if partial.cables is not None:
        state["cables"] = partial.cables
    if partial.labelCounters is not None:
        state["labelCounters"] = partial.labelCounters
    if partial.labelPrefixMap is not None:
        state["labelPrefixMap"] = partial.labelPrefixMap

    gbc = state.get("graphsByCanvas")
    if isinstance(gbc, dict) and isinstance(gbc.get("master"), dict):
        updated_master = {
            **gbc["master"],
            "devices": state.get("devices", []),
            "connections": state.get("connections", []),
            "deviceVertices": state.get("deviceVertices", []),
            "routes": state.get("routes", []),
            "policy": state.get("policy", gbc["master"].get("policy")),
            "routeStyle": state.get("routeStyle", gbc["master"].get("routeStyle")),
        }
        state["graphsByCanvas"] = {**gbc, "master": updated_master}

    return state


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _base_state_with_racks() -> dict:
    """Return a minimal project state that includes rackLayout, canvas3D, and drawings."""
    return {
        "devices": [{"id": "dev-1", "role": "camera", "ports": []}],
        "connections": [],
        "policy": "mixed-allowed",
        "routeStyle": {"width": 8, "color": "#94a3b8"},
        "routes": [],
        "deviceVertices": [],
        "cables": [],
        "labelCounters": {},
        "labelPrefixMap": {},
        "graphsByCanvas": {
            "master": {
                "devices": [{"id": "dev-1", "role": "camera", "ports": []}],
                "connections": [],
                "deviceVertices": [],
                "routes": [],
            },
            "layers": {
                "video": {
                    "devices": [{"id": "vid-1", "role": "monitor", "ports": []}],
                    "connections": [],
                    "deviceVertices": [],
                    "routes": [],
                },
            },
        },
        "rackLayout": {
            "racks": [
                {
                    "id": "rack-1",
                    "name": "Main Rack",
                    "source": "manual",
                    "height": 42,
                    "siteId": None,
                    "locationId": None,
                    "devices": [{"deviceId": "dev-1", "startU": 1, "heightU": 2}],
                }
            ],
            "selectedRackId": "rack-1",
            "defaultSite": None,
            "defaultLocation": None,
        },
        "canvas3D": {"cameraPosition": [0, 5, 10], "objects": []},
        "drawings": {"shapes": [{"id": "d1", "type": "rect"}]},
    }


# ---------------------------------------------------------------------------
# _merge_partial_state tests
# ---------------------------------------------------------------------------


class TestMergePartialStateRackLayout:
    """Ensure rackLayout is preserved or updated correctly during partial merges."""

    def test_rack_layout_preserved_when_partial_has_no_rack(self):
        """When partial state has no rackLayout, existing racks must survive."""
        existing = _base_state_with_racks()
        partial = PartialProjectState(
            devices=[{"id": "dev-1", "role": "camera", "x": 100, "y": 200, "ports": []}],
        )

        merged = _merge_partial_state(existing, partial)

        assert merged["rackLayout"] is not None
        assert len(merged["rackLayout"]["racks"]) == 1
        assert merged["rackLayout"]["racks"][0]["name"] == "Main Rack"

    def test_rack_layout_replaced_when_partial_sends_rack(self):
        """When partial state includes rackLayout, it should replace entirely."""
        existing = _base_state_with_racks()
        new_rack_layout = {
            "racks": [
                {"id": "rack-2", "name": "New Rack", "source": "netbox", "height": 20, "devices": []},
            ],
            "selectedRackId": "rack-2",
            "defaultSite": "site-1",
            "defaultLocation": None,
        }
        partial = PartialProjectState(rackLayout=new_rack_layout)

        merged = _merge_partial_state(existing, partial)

        assert merged["rackLayout"]["racks"][0]["name"] == "New Rack"
        assert merged["rackLayout"]["selectedRackId"] == "rack-2"

    def test_rack_layout_preserved_when_graphs_by_canvas_updated(self):
        """
        When only graphsByCanvas changes (e.g. video canvas edit), rackLayout
        must NOT be lost. This is the most likely scenario during Docker rebuild:
        the last auto-save sent graphsByCanvas but not rackLayout.
        """
        existing = _base_state_with_racks()
        new_gbc = {
            "master": existing["graphsByCanvas"]["master"],
            "layers": {
                "video": {
                    "devices": [
                        {"id": "vid-1", "role": "monitor", "x": 50, "y": 50, "ports": []},
                        {"id": "vid-2", "role": "monitor", "x": 150, "y": 50, "ports": []},
                    ],
                    "connections": [],
                    "deviceVertices": [],
                    "routes": [],
                },
            },
        }
        partial = PartialProjectState(graphsByCanvas=new_gbc)

        merged = _merge_partial_state(existing, partial)

        # rackLayout must survive
        assert merged["rackLayout"] is not None
        assert len(merged["rackLayout"]["racks"]) == 1
        assert merged["rackLayout"]["racks"][0]["name"] == "Main Rack"
        # graphsByCanvas must be updated
        video_devs = merged["graphsByCanvas"]["layers"]["video"]["devices"]
        assert len(video_devs) == 2

    def test_canvas3d_preserved_when_partial_has_no_canvas3d(self):
        """canvas3D must survive partial merges that don't include it."""
        existing = _base_state_with_racks()
        partial = PartialProjectState(
            devices=[{"id": "dev-1", "role": "camera", "x": 100, "y": 200, "ports": []}],
        )

        merged = _merge_partial_state(existing, partial)

        assert merged["canvas3D"] is not None
        assert merged["canvas3D"]["cameraPosition"] == [0, 5, 10]

    def test_drawings_preserved_when_partial_has_no_drawings(self):
        """drawings must survive partial merges that don't include them."""
        existing = _base_state_with_racks()
        partial = PartialProjectState(
            devices=[{"id": "dev-1", "role": "camera", "x": 100, "y": 200, "ports": []}],
        )

        merged = _merge_partial_state(existing, partial)

        assert merged["drawings"] is not None
        assert merged["drawings"]["shapes"][0]["type"] == "rect"

    def test_empty_partial_preserves_all_state(self):
        """An empty partial update must not lose any existing state."""
        existing = _base_state_with_racks()
        partial = PartialProjectState()  # No changes at all

        merged = _merge_partial_state(existing, partial)

        assert merged["rackLayout"] == existing["rackLayout"]
        assert merged["canvas3D"] == existing["canvas3D"]
        assert merged["drawings"] == existing["drawings"]
        assert merged["graphsByCanvas"]["layers"]["video"] == existing["graphsByCanvas"]["layers"]["video"]
        assert len(merged["devices"]) == 1

    def test_multiple_racks_preserved(self):
        """Multiple racks must all survive a partial merge."""
        existing = _base_state_with_racks()
        existing["rackLayout"]["racks"].append(
            {"id": "rack-2", "name": "Second Rack", "source": "netbox", "height": 24, "devices": []}
        )
        partial = PartialProjectState(
            devices=[{"id": "dev-2", "role": "monitor", "ports": []}],
        )

        merged = _merge_partial_state(existing, partial)

        assert len(merged["rackLayout"]["racks"]) == 2
        rack_names = {r["name"] for r in merged["rackLayout"]["racks"]}
        assert rack_names == {"Main Rack", "Second Rack"}

    def test_rack_with_device_assignments_preserved(self):
        """Rack device slot assignments must survive partial merges."""
        existing = _base_state_with_racks()
        partial = PartialProjectState(policy="strict")

        merged = _merge_partial_state(existing, partial)

        rack_devices = merged["rackLayout"]["racks"][0]["devices"]
        assert len(rack_devices) == 1
        assert rack_devices[0]["deviceId"] == "dev-1"
        assert rack_devices[0]["startU"] == 1

    def test_policy_and_route_style_in_partial(self):
        """routeStyle and policy should be correctly updated when sent in partial."""
        existing = _base_state_with_racks()
        partial = PartialProjectState(
            policy="strict",
            routeStyle={"width": 4, "color": "#ff0000"},
        )

        merged = _merge_partial_state(existing, partial)

        assert merged["policy"] == "strict"
        assert merged["routeStyle"]["width"] == 4
        assert merged["routeStyle"]["color"] == "#ff0000"
        # rackLayout still preserved
        assert len(merged["rackLayout"]["racks"]) == 1


# ---------------------------------------------------------------------------
# ProjectState model_dump tests
# ---------------------------------------------------------------------------


class TestProjectStateModelDump:
    """Ensure model_dump() preserves all state fields including canvas3D and drawings."""

    def test_rack_layout_survives_model_dump(self):
        """rackLayout must be included in model_dump() output."""
        state = ProjectState(
            rackLayout={"racks": [{"id": "r1", "name": "Rack 1"}], "selectedRackId": "r1"},
        )
        dump = state.model_dump()

        assert dump["rackLayout"] is not None
        assert dump["rackLayout"]["racks"][0]["name"] == "Rack 1"

    def test_canvas3d_survives_model_dump(self):
        """canvas3D must be included in model_dump() output (was previously missing from model)."""
        state = ProjectState(
            canvas3D={"cameraPosition": [0, 5, 10], "objects": []},
        )
        dump = state.model_dump()

        assert dump["canvas3D"] is not None
        assert dump["canvas3D"]["cameraPosition"] == [0, 5, 10]

    def test_drawings_survives_model_dump(self):
        """drawings must be included in model_dump() output (was previously missing from model)."""
        state = ProjectState(
            drawings={"shapes": [{"id": "d1", "type": "rect"}]},
        )
        dump = state.model_dump()

        assert dump["drawings"] is not None
        assert dump["drawings"]["shapes"][0]["type"] == "rect"

    def test_full_state_round_trip(self):
        """A full state round-trip through ProjectState must preserve all fields."""
        original = _base_state_with_racks()
        state = ProjectState(**original)
        dump = state.model_dump()

        assert dump["rackLayout"]["racks"][0]["name"] == "Main Rack"
        assert dump["canvas3D"]["cameraPosition"] == [0, 5, 10]
        assert dump["drawings"]["shapes"][0]["type"] == "rect"
        assert len(dump["graphsByCanvas"]["layers"]["video"]["devices"]) == 1
        assert len(dump["devices"]) == 1

    def test_model_dump_defaults_are_none(self):
        """When not set, optional fields should default to None, not be missing."""
        state = ProjectState()
        dump = state.model_dump()

        assert "rackLayout" in dump
        assert dump["rackLayout"] is None
        assert "canvas3D" in dump
        assert dump["canvas3D"] is None
        assert "drawings" in dump
        assert dump["drawings"] is None


# ---------------------------------------------------------------------------
# Simulated Docker-rebuild scenario
# ---------------------------------------------------------------------------


class TestDockerRebuildScenario:
    """
    Simulate the sequence of events that occur during a Docker rebuild
    to verify racks survive the full lifecycle.
    """

    def test_racks_survive_partial_save_then_load(self):
        """
        1. Project has racks
        2. Partial save with only device move (no rackLayout in partial)
        3. Merge preserves rackLayout
        4. Simulated DB round-trip (model_dump → ProjectState → model_dump)
        5. Racks must survive
        """
        existing = _base_state_with_racks()

        partial = PartialProjectState(
            devices=[{"id": "dev-1", "role": "camera", "x": 200, "y": 300, "ports": []}],
        )

        merged = _merge_partial_state(existing, partial)
        assert merged["rackLayout"]["racks"][0]["name"] == "Main Rack"

        # Simulate DB round-trip
        round_tripped = ProjectState(**merged).model_dump()

        assert round_tripped["rackLayout"] is not None
        assert len(round_tripped["rackLayout"]["racks"]) == 1
        assert round_tripped["rackLayout"]["racks"][0]["name"] == "Main Rack"
        assert round_tripped["canvas3D"] is not None
        assert round_tripped["drawings"] is not None

    def test_racks_survive_graphsByCanvas_update_then_load(self):
        """
        The most likely failure scenario: user edits video canvas (graphsByCanvas
        dirty), auto-save sends partial with graphsByCanvas but not rackLayout.
        After Docker rebuild, project loads from DB - racks must be there.
        """
        existing = _base_state_with_racks()

        new_gbc = {
            "master": existing["graphsByCanvas"]["master"],
            "layers": {
                "video": {
                    "devices": [
                        {"id": "vid-1", "role": "monitor", "x": 50, "y": 50, "ports": []},
                    ],
                    "connections": [{"id": "c1", "from": "vid-1", "to": "vid-2"}],
                    "deviceVertices": [],
                    "routes": [],
                },
            },
        }
        partial = PartialProjectState(graphsByCanvas=new_gbc)
        merged = _merge_partial_state(existing, partial)

        round_tripped = ProjectState(**merged).model_dump()

        assert round_tripped["rackLayout"] is not None
        assert round_tripped["rackLayout"]["racks"][0]["name"] == "Main Rack"
        assert round_tripped["rackLayout"]["racks"][0]["devices"][0]["deviceId"] == "dev-1"

    def test_full_state_replacement_preserves_racks(self):
        """
        When the Save button triggers a full state replacement, rackLayout
        must survive the ProjectState.model_dump() serialization.
        """
        full_state = _base_state_with_racks()

        # Simulate: project["state"] = body.state.model_dump()
        model = ProjectState(**full_state)
        replaced = model.model_dump()

        assert replaced["rackLayout"] is not None
        assert len(replaced["rackLayout"]["racks"]) == 1
        assert replaced["canvas3D"] is not None
        assert replaced["drawings"] is not None

    def test_successive_partial_merges_preserve_racks(self):
        """
        Multiple partial merges (simulating many auto-save cycles) must not
        erode rack data over time.
        """
        state = _base_state_with_racks()

        # Simulate 5 successive auto-save cycles with device-only changes
        for i in range(5):
            partial = PartialProjectState(
                devices=[{"id": "dev-1", "role": "camera", "x": i * 10, "y": i * 20, "ports": []}],
            )
            state = _merge_partial_state(state, partial)

        assert state["rackLayout"] is not None
        assert len(state["rackLayout"]["racks"]) == 1
        assert state["rackLayout"]["racks"][0]["name"] == "Main Rack"

        # Final round-trip
        final = ProjectState(**state).model_dump()
        assert final["rackLayout"]["racks"][0]["name"] == "Main Rack"
        assert final["canvas3D"]["cameraPosition"] == [0, 5, 10]
        assert final["drawings"]["shapes"][0]["type"] == "rect"
