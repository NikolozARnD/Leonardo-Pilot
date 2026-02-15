"""Command router for server-authoritative mode.

Routes incoming commands to action-specific handlers that mutate project state.
"""

from __future__ import annotations

import logging
from copy import deepcopy

from .mode import is_server_mode

logger = logging.getLogger("leonardo.command_router")

SUPPORTED_ACTIONS: set[str] = {
    "DEVICE_ADD",
    "DEVICE_MOVE",
    "DEVICE_DELETE",
    "DEVICE_UPDATE",
    "CONNECTION_ADD",
    "CONNECTION_DELETE",
    "PORT_ADD",
    "PORT_DELETE",
    "PORT_UPDATE",
    "VERTEX_ADD",
    "VERTEX_DELETE",
    "VERTEX_MOVE",
    "GRAPH_REPLACE",
    "RACK_UPDATE",
    "DRAWINGS_UPDATE",
}


class CommandRouter:
    """Routes commands to the appropriate handler and persists state changes."""

    async def handle_command(
        self, command: dict, user_id: str, project_id: str
    ) -> dict:
        action = command.get("action")
        if not isinstance(action, str):
            return {"status": "rejected", "reason": "missing_or_invalid_action"}

        payload = command.get("payload")
        if not isinstance(payload, dict):
            return {"status": "rejected", "reason": "missing_or_invalid_payload"}

        if action not in SUPPORTED_ACTIONS:
            return {"status": "rejected", "reason": "unknown_action"}

        command_id = command.get("commandId")

        logger.info(
            "Command received: %s (user=%s, project=%s)",
            action,
            user_id,
            project_id,
        )

        ACTION_HANDLERS = {
            "DEVICE_MOVE": self._handle_device_move,
            "DEVICE_ADD": self._handle_device_add,
            "DEVICE_DELETE": self._handle_device_delete,
            "DEVICE_UPDATE": self._handle_device_update,
            "CONNECTION_ADD": self._handle_connection_add,
            "CONNECTION_DELETE": self._handle_connection_delete,
            "GRAPH_REPLACE": self._handle_graph_replace,
            "PORT_ADD": self._handle_device_update,
            "PORT_DELETE": self._handle_device_update,
            "PORT_UPDATE": self._handle_device_update,
            "VERTEX_ADD": self._handle_vertex_add,
            "VERTEX_DELETE": self._handle_vertex_delete,
            "VERTEX_MOVE": self._handle_vertex_move,
            "RACK_UPDATE": self._handle_rack_update,
            "DRAWINGS_UPDATE": self._handle_drawings_update,
        }

        if is_server_mode():
            # ----- Server mode: use in-memory state cache (no DB round-trip) -----
            from .server_mode.state_cache import state_cache

            # Ensure project is in cache
            cached_state = await state_cache.get_state(project_id)
            if cached_state is None:
                return {"status": "rejected", "reason": "project_not_found", "commandId": command_id}

            # Get mutable reference (no deepcopy, no DB round-trip)
            state = state_cache.get_state_ref(project_id)
            if state is None:
                return {"status": "rejected", "reason": "cache_error", "commandId": command_id}

            # Run handler (mutates state in-place)
            handler = ACTION_HANDLERS.get(action)
            if not handler:
                return {"status": "rejected", "reason": "no_handler_for_action", "commandId": command_id}

            handler_result = await handler(state, payload)

            if handler_result.get("ok"):
                new_version = state_cache.bump_version(project_id)
                return {
                    "status": "accepted",
                    "action": action,
                    "version": new_version,
                    "payload": payload,
                    "commandId": command_id,
                }
            else:
                return {
                    "status": "rejected",
                    "reason": handler_result.get("reason", "handler_failed"),
                    "commandId": command_id,
                }
        else:
            # ----- Studio mode: existing DB-based logic (unchanged) -----
            from .projects import load_project, _commit_project_change

            project = load_project(project_id)
            if project is None:
                result = {"status": "rejected", "reason": "project_not_found"}
                result["commandId"] = command_id
                return result

            state = deepcopy(project.get("state", {}))

            handler = ACTION_HANDLERS.get(action)
            if not handler:
                result = {"status": "rejected", "reason": "no_handler_for_action"}
                result["commandId"] = command_id
                return result

            handler_result = await handler(state, payload)

            if not handler_result.get("ok"):
                result = {
                    "status": "rejected",
                    "reason": handler_result.get("reason", "handler_failed"),
                    "commandId": command_id,
                }
                return result

            # Persist the mutated state
            project["state"] = state
            project["version"] = int(project.get("version", 1)) + 1
            _commit_project_change(project, bump_version=False, snapshot=True)

            result = {
                "status": "accepted",
                "action": action,
                "version": project["version"],
                "payload": payload,
                "commandId": command_id,
            }
            return result

    # ------------------------------------------------------------------
    # Private action handlers
    # ------------------------------------------------------------------

    async def _handle_device_move(self, state: dict, payload: dict) -> dict:
        """Move a device to new coordinates."""
        device_id = payload.get("deviceId")
        new_pos = payload.get("position")
        if not device_id or not new_pos:
            return {"ok": False, "reason": "missing deviceId or position"}

        found = False
        old_x = None
        old_y = None

        # Update in flat devices list
        for d in state.get("devices", []):
            if d.get("id") == device_id:
                old_x = d.get("x", 0)
                old_y = d.get("y", 0)
                d["x"] = new_pos["x"]
                d["y"] = new_pos["y"]
                found = True
                break

        # Update in graphsByCanvas.master.devices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        for d in master.get("devices", []):
            if d.get("id") == device_id:
                if old_x is None:
                    old_x = d.get("x", 0)
                    old_y = d.get("y", 0)
                d["x"] = new_pos["x"]
                d["y"] = new_pos["y"]
                found = True
                break

        # Also check all layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_key, layer_graph in layers.items():
            if isinstance(layer_graph, dict):
                for d in layer_graph.get("devices", []):
                    if d.get("id") == device_id:
                        if old_x is None:
                            old_x = d.get("x", 0)
                            old_y = d.get("y", 0)
                        d["x"] = new_pos["x"]
                        d["y"] = new_pos["y"]
                        found = True
                        break

        if not found:
            return {"ok": False, "reason": f"device {device_id} not found"}

        # Move associated deviceVertices by the same delta.
        # Vertices use absolute world coordinates (x, yTop, yBottom),
        # so they must shift when their parent device moves.
        dx = new_pos["x"] - (old_x or 0)
        dy = new_pos["y"] - (old_y or 0)
        if dx != 0 or dy != 0:
            self._shift_device_vertices(state, device_id, dx, dy)

        return {"ok": True}

    @staticmethod
    def _shift_device_vertices(state: dict, device_id: str, dx: float, dy: float) -> None:
        """Shift all deviceVertices belonging to *device_id* by (dx, dy)."""
        def _shift_list(vertices: list) -> None:
            for v in vertices:
                if v.get("deviceId") == device_id:
                    v["x"] = v.get("x", 0) + dx
                    v["yTop"] = v.get("yTop", 0) + dy
                    v["yBottom"] = v.get("yBottom", 0) + dy

        # Top-level deviceVertices
        _shift_list(state.get("deviceVertices", []))

        # graphsByCanvas.master.deviceVertices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        _shift_list(master.get("deviceVertices", []))

        # All layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_graph in layers.values():
            if isinstance(layer_graph, dict):
                _shift_list(layer_graph.get("deviceVertices", []))

    async def _handle_device_add(self, state: dict, payload: dict) -> dict:
        """Add a new device."""
        device = payload.get("device")
        if not device or not device.get("id"):
            return {"ok": False, "reason": "missing device data"}
        canvas_id = payload.get("canvasId", "master")
        device_id = device["id"]

        devices = state.get("devices", [])
        # Check for duplicate
        if any(d.get("id") == device_id for d in devices):
            return {"ok": False, "reason": f"device {device_id} already exists"}
        devices.append(device)
        state["devices"] = devices

        # Always add to graphsByCanvas.master (devices are always synced to master)
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "devices" in master:
            if not any(d.get("id") == device_id for d in master["devices"]):
                master["devices"].append(device)

        # If added on a layer canvas, also add to that specific layer
        if canvas_id != "master":
            layers = (state.get("graphsByCanvas") or {}).get("layers", {})
            layer_graph = layers.get(canvas_id)
            if isinstance(layer_graph, dict) and "devices" in layer_graph:
                if not any(d.get("id") == device_id for d in layer_graph["devices"]):
                    layer_graph["devices"].append(device)

        return {"ok": True}

    async def _handle_device_delete(self, state: dict, payload: dict) -> dict:
        """Delete a device and its connections."""
        device_id = payload.get("deviceId")
        if not device_id:
            return {"ok": False, "reason": "missing deviceId"}

        found = False

        # Remove from flat devices list
        old_devices = state.get("devices", [])
        new_devices = [d for d in old_devices if d.get("id") != device_id]
        if len(new_devices) < len(old_devices):
            found = True
        state["devices"] = new_devices

        # Remove connections involving this device from flat list
        state["connections"] = [
            c for c in state.get("connections", [])
            if c.get("fromDevice") != device_id and c.get("toDevice") != device_id
        ]

        # Remove deviceVertices belonging to this device from flat list
        state["deviceVertices"] = [
            v for v in state.get("deviceVertices", [])
            if v.get("deviceId") != device_id
        ]

        # Remove from graphsByCanvas.master
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "devices" in master:
            old_master = master["devices"]
            new_master = [d for d in old_master if d.get("id") != device_id]
            if len(new_master) < len(old_master):
                found = True
            master["devices"] = new_master
        if "connections" in master:
            master["connections"] = [
                c for c in master["connections"]
                if c.get("fromDevice") != device_id and c.get("toDevice") != device_id
            ]
        if "deviceVertices" in master:
            master["deviceVertices"] = [
                v for v in master["deviceVertices"]
                if v.get("deviceId") != device_id
            ]

        # Remove from all layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_key, layer_graph in layers.items():
            if isinstance(layer_graph, dict):
                if "devices" in layer_graph:
                    old_layer = layer_graph["devices"]
                    new_layer = [d for d in old_layer if d.get("id") != device_id]
                    if len(new_layer) < len(old_layer):
                        found = True
                    layer_graph["devices"] = new_layer
                if "connections" in layer_graph:
                    layer_graph["connections"] = [
                        c for c in layer_graph["connections"]
                        if c.get("fromDevice") != device_id and c.get("toDevice") != device_id
                    ]
                if "deviceVertices" in layer_graph:
                    layer_graph["deviceVertices"] = [
                        v for v in layer_graph["deviceVertices"]
                        if v.get("deviceId") != device_id
                    ]

        if not found:
            return {"ok": False, "reason": f"device {device_id} not found"}
        return {"ok": True}

    async def _handle_device_update(self, state: dict, payload: dict) -> dict:
        """Update device properties."""
        device_id = payload.get("deviceId")
        updates = payload.get("updates", {})
        if not device_id:
            return {"ok": False, "reason": "missing deviceId"}

        found = False

        # Update in flat devices list
        for d in state.get("devices", []):
            if d.get("id") == device_id:
                d.update(updates)
                found = True
                break

        # Update in graphsByCanvas.master.devices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        for d in master.get("devices", []):
            if d.get("id") == device_id:
                d.update(updates)
                found = True
                break

        # Update in all layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_key, layer_graph in layers.items():
            if isinstance(layer_graph, dict):
                for d in layer_graph.get("devices", []):
                    if d.get("id") == device_id:
                        d.update(updates)
                        found = True
                        break

        if not found:
            return {"ok": False, "reason": f"device {device_id} not found"}
        return {"ok": True}

    async def _handle_connection_add(self, state: dict, payload: dict) -> dict:
        """Add a new connection."""
        connection = payload.get("connection")
        if not connection:
            return {"ok": False, "reason": "missing connection data"}
        # Support both flat (fromDevice/fromPort) and nested (from.deviceId/from.portId) formats
        from_obj = connection.get("from") or {}
        to_obj = connection.get("to") or {}
        from_device = connection.get("fromDevice") or from_obj.get("deviceId")
        from_port = connection.get("fromPort") or from_obj.get("portId") or from_obj.get("portName")
        to_device = connection.get("toDevice") or to_obj.get("deviceId")
        to_port = connection.get("toPort") or to_obj.get("portId") or to_obj.get("portName")
        if not all([from_device, from_port, to_device, to_port]):
            return {"ok": False, "reason": "connection missing required fields"}

        # Add to flat connections list
        connections = state.get("connections", [])
        connections.append(connection)
        state["connections"] = connections

        # Add to graphsByCanvas.master.connections
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "connections" in master:
            master["connections"].append(connection)

        # Add to all layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_key, layer_graph in layers.items():
            if isinstance(layer_graph, dict) and "connections" in layer_graph:
                layer_graph["connections"].append(connection)

        return {"ok": True}

    async def _handle_connection_delete(self, state: dict, payload: dict) -> dict:
        """Delete a connection."""
        conn_id = payload.get("connectionId")
        from_device = payload.get("fromDevice")
        from_port = payload.get("fromPort")
        to_device = payload.get("toDevice")
        to_port = payload.get("toPort")

        def _conn_from_device(c):
            """Extract from-device from flat or nested format."""
            return c.get("fromDevice") or (c.get("from") or {}).get("deviceId")

        def _conn_from_port(c):
            """Extract from-port from flat or nested format."""
            f = c.get("from") or {}
            return c.get("fromPort") or f.get("portId") or f.get("portName")

        def _conn_to_device(c):
            """Extract to-device from flat or nested format."""
            return c.get("toDevice") or (c.get("to") or {}).get("deviceId")

        def _conn_to_port(c):
            """Extract to-port from flat or nested format."""
            t = c.get("to") or {}
            return c.get("toPort") or t.get("portId") or t.get("portName")

        def matches(c):
            if conn_id and c.get("id") == conn_id:
                return True
            if (from_device and from_port and to_device and to_port and
                _conn_from_device(c) == from_device and _conn_from_port(c) == from_port and
                _conn_to_device(c) == to_device and _conn_to_port(c) == to_port):
                return True
            return False

        found = False

        # Remove from flat connections list
        old_conns = state.get("connections", [])
        new_conns = [c for c in old_conns if not matches(c)]
        if len(new_conns) < len(old_conns):
            found = True
        state["connections"] = new_conns

        # Remove from graphsByCanvas.master.connections
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "connections" in master:
            old_master = master["connections"]
            new_master = [c for c in old_master if not matches(c)]
            if len(new_master) < len(old_master):
                found = True
            master["connections"] = new_master

        # Remove from all layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_key, layer_graph in layers.items():
            if isinstance(layer_graph, dict) and "connections" in layer_graph:
                old_layer = layer_graph["connections"]
                new_layer = [c for c in old_layer if not matches(c)]
                if len(new_layer) < len(old_layer):
                    found = True
                layer_graph["connections"] = new_layer

        if not found:
            return {"ok": False, "reason": "connection not found"}
        return {"ok": True}

    async def _handle_graph_replace(self, state: dict, payload: dict) -> dict:
        """Replace entire graph state (used for AI generation, undo/redo, multi-canvas ops)."""
        new_graph = payload.get("graph")
        if not new_graph:
            return {"ok": False, "reason": "missing graph data"}
        if "devices" in new_graph:
            state["devices"] = new_graph["devices"]
        if "connections" in new_graph:
            state["connections"] = new_graph["connections"]
        if "graphsByCanvas" in new_graph:
            state["graphsByCanvas"] = new_graph["graphsByCanvas"]
        if "rackLayout" in new_graph:
            state["rackLayout"] = new_graph["rackLayout"]
        if "drawings" in new_graph:
            state["drawings"] = new_graph["drawings"]
        if "deviceVertices" in new_graph:
            state["deviceVertices"] = new_graph["deviceVertices"]
        if "routes" in new_graph:
            state["routes"] = new_graph["routes"]
        if "routeStyle" in new_graph:
            state["routeStyle"] = new_graph["routeStyle"]
        if "policy" in new_graph:
            state["policy"] = new_graph["policy"]
        if "cables" in new_graph:
            state["cables"] = new_graph["cables"]
        if "labelCounters" in new_graph:
            state["labelCounters"] = new_graph["labelCounters"]
        if "labelPrefixMap" in new_graph:
            state["labelPrefixMap"] = new_graph["labelPrefixMap"]
        return {"ok": True}

    async def _handle_vertex_add(self, state: dict, payload: dict) -> dict:
        """Add a device vertex."""
        vertex = payload.get("vertex")
        if not vertex or not vertex.get("id"):
            return {"ok": False, "reason": "missing vertex data"}

        vertex_id = vertex["id"]

        def _add_to_list(vertices: list) -> None:
            if not any(v.get("id") == vertex_id for v in vertices):
                vertices.append(vertex)

        # Top-level deviceVertices
        dv = state.setdefault("deviceVertices", [])
        _add_to_list(dv)

        # graphsByCanvas.master.deviceVertices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "deviceVertices" in master:
            _add_to_list(master["deviceVertices"])

        # All layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_graph in layers.values():
            if isinstance(layer_graph, dict) and "deviceVertices" in layer_graph:
                _add_to_list(layer_graph["deviceVertices"])

        return {"ok": True}

    async def _handle_vertex_delete(self, state: dict, payload: dict) -> dict:
        """Delete a device vertex."""
        vertex_id = payload.get("vertexId")
        if not vertex_id:
            return {"ok": False, "reason": "missing vertexId"}

        found = False

        # Top-level deviceVertices
        old = state.get("deviceVertices", [])
        new = [v for v in old if v.get("id") != vertex_id]
        if len(new) < len(old):
            found = True
        state["deviceVertices"] = new

        # graphsByCanvas.master.deviceVertices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if "deviceVertices" in master:
            old_m = master["deviceVertices"]
            new_m = [v for v in old_m if v.get("id") != vertex_id]
            if len(new_m) < len(old_m):
                found = True
            master["deviceVertices"] = new_m

        # All layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_graph in layers.values():
            if isinstance(layer_graph, dict) and "deviceVertices" in layer_graph:
                old_l = layer_graph["deviceVertices"]
                new_l = [v for v in old_l if v.get("id") != vertex_id]
                if len(new_l) < len(old_l):
                    found = True
                layer_graph["deviceVertices"] = new_l

        if not found:
            return {"ok": False, "reason": f"vertex {vertex_id} not found"}
        return {"ok": True}

    async def _handle_vertex_move(self, state: dict, payload: dict) -> dict:
        """Move a device vertex to new coordinates."""
        vertex_id = payload.get("vertexId")
        position = payload.get("position")
        if not vertex_id or not position:
            return {"ok": False, "reason": "missing vertexId or position"}

        found = False

        def _update_vertex(vertices: list) -> bool:
            for v in vertices:
                if v.get("id") == vertex_id:
                    v["x"] = position.get("x", v.get("x", 0))
                    v["yTop"] = position.get("yTop", v.get("yTop", 0))
                    v["yBottom"] = position.get("yBottom", v.get("yBottom", 0))
                    return True
            return False

        # Top-level deviceVertices
        if _update_vertex(state.get("deviceVertices", [])):
            found = True

        # graphsByCanvas.master.deviceVertices
        master = (state.get("graphsByCanvas") or {}).get("master", {})
        if _update_vertex(master.get("deviceVertices", [])):
            found = True

        # All layer canvases
        layers = (state.get("graphsByCanvas") or {}).get("layers", {})
        for layer_graph in layers.values():
            if isinstance(layer_graph, dict):
                if _update_vertex(layer_graph.get("deviceVertices", [])):
                    found = True

        if not found:
            return {"ok": False, "reason": f"vertex {vertex_id} not found"}
        return {"ok": True}

    async def _handle_rack_update(self, state: dict, payload: dict) -> dict:
        """Update rack layout state."""
        rack_layout = payload.get("rackLayout")
        if rack_layout is None:
            return {"ok": False, "reason": "missing rackLayout"}
        state["rackLayout"] = rack_layout
        return {"ok": True}

    async def _handle_drawings_update(self, state: dict, payload: dict) -> dict:
        """Update drawings state."""
        drawings = payload.get("drawings")
        if drawings is None:
            return {"ok": False, "reason": "missing drawings"}
        state["drawings"] = drawings
        return {"ok": True}


command_router = CommandRouter()
