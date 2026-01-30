# backend/app/operations.py
"""
Operational Transform (OT) logic for conflict-free multi-user collaboration.

This module provides:
1. Operation transformation rules for resolving concurrent edits
2. Operation application to project state
3. Conflict detection and resolution

Key insight: Operations on different entities are commutative and don't need
transformation. Operations on the same entity need transformation rules.
"""
from __future__ import annotations

import logging
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel

logger = logging.getLogger("leonardo.operations")


# ---------------------------------------------------------------------------
# Data Transfer Objects
# ---------------------------------------------------------------------------


class OperationDTO(BaseModel):
    """Single operation from client."""

    opType: str  # "device.move", "device.add", "device.delete", etc.
    targetId: str  # deviceId, connectionId, etc.
    payload: Dict[str, Any]
    clientSeq: int
    canvas: Optional[str] = None  # "master", "video", "audio", etc.
    userId: Optional[str] = None
    timestamp: Optional[str] = None


class OperationBatch(BaseModel):
    """Batch of operations from client with context."""

    operations: List[OperationDTO]
    baseVersion: int  # Project version when operations were generated


class AppliedOperation(BaseModel):
    """Record of an applied operation."""

    clientSeq: int
    serverSeq: int
    opType: str
    targetId: str


class OperationConflict(BaseModel):
    """Information about a conflicting operation."""

    clientSeq: int
    reason: str
    opType: str
    targetId: str


class OperationResult(BaseModel):
    """Result of applying a batch of operations."""

    serverSeq: int  # Last server sequence number
    appliedOps: List[AppliedOperation]  # Successfully applied operations
    conflicts: List[OperationConflict]  # Operations that conflicted
    newVersion: int  # New project version after operations


# ---------------------------------------------------------------------------
# Exceptions
# ---------------------------------------------------------------------------


class OperationConflictError(Exception):
    """Raised when an operation conflicts with server state."""

    pass


class OperationValidationError(Exception):
    """Raised when an operation is invalid."""

    pass


# ---------------------------------------------------------------------------
# Transformation Rules
# ---------------------------------------------------------------------------


def operations_independent(op1: OperationDTO, op2: Dict[str, Any]) -> bool:
    """
    Check if two operations affect different entities.

    Independent operations are commutative - their order doesn't matter.
    """
    # Different targets = independent
    if op1.targetId != op2.get("target_id"):
        return True

    # Same target but different canvases = independent
    # (device can exist in multiple canvases with different positions)
    op1_canvas = op1.canvas or "master"
    op2_canvas = op2.get("canvas") or "master"
    if op1_canvas != op2_canvas:
        return True

    return False


def transform_pair(
    client_op: OperationDTO, server_op: Dict[str, Any]
) -> OperationDTO:
    """
    Transform client_op given that server_op was applied first.

    This is the core of Operational Transform (OT). The goal is to
    adjust client_op so it achieves the user's intent even though
    server_op was applied first.

    Transformation rules (by operation type):
    - device.move + device.move (same device) → update oldPos to server's newPos
    - device.delete + device.move → discard move (device deleted)
    - connection.add + device.delete → conflict if device involved
    - port.add + port.add → both valid (different IDs)
    """
    client_type = client_op.opType
    server_type = server_op.get("op_type", "")

    # Rule: If server deleted the target, client op becomes invalid
    if server_type.endswith(".delete"):
        raise OperationConflictError(
            f"Target {client_op.targetId} was deleted by another user"
        )

    # Rule: Concurrent moves on same device
    # The client's intended final position is still valid, but we need to
    # acknowledge that the starting position changed
    if client_type == "device.move" and server_type == "device.move":
        server_new_pos = server_op.get("payload", {}).get("newPos")
        if server_new_pos:
            # Update the "oldPos" to reflect server's change
            # This allows us to track the actual movement delta
            client_op = client_op.model_copy(deep=True)
            client_op.payload["oldPos"] = server_new_pos
        return client_op

    # Rule: Concurrent property updates on same device
    if client_type == "device.update" and server_type == "device.update":
        # Both updates are valid - they will be merged
        # Later property update wins for conflicting fields
        return client_op

    # Rule: Connection to a device that was deleted
    if client_type == "connection.add" and server_type == "device.delete":
        deleted_device_id = server_op.get("target_id")
        client_from = client_op.payload.get("from", {}).get("deviceId")
        client_to = client_op.payload.get("to", {}).get("deviceId")

        if client_from == deleted_device_id or client_to == deleted_device_id:
            raise OperationConflictError(
                f"Cannot connect to deleted device {deleted_device_id}"
            )

    # Rule: Connection to a deleted port
    if client_type == "connection.add" and server_type == "port.delete":
        port_id = server_op.get("target_id")
        client_from_port = client_op.payload.get("from", {}).get("portId")
        client_to_port = client_op.payload.get("to", {}).get("portId")

        if client_from_port == port_id or client_to_port == port_id:
            raise OperationConflictError(
                f"Cannot connect to deleted port {port_id}"
            )

    # Rule: Concurrent additions (ports, devices, connections) are always valid
    # since they have unique IDs
    if client_type.endswith(".add") and server_type.endswith(".add"):
        return client_op

    # Default: operations are compatible, no transformation needed
    return client_op


def transform_operations(
    client_ops: List[OperationDTO], server_ops: List[Dict[str, Any]]
) -> List[OperationDTO]:
    """
    Transform a list of client operations against concurrent server operations.

    Uses Operational Transformation (OT) rules:
    - Independent operations (different targets) → no transform needed
    - Dependent operations (same target) → apply transformation rules
    """
    transformed = []

    for client_op in client_ops:
        transformed_op = client_op

        for server_op in server_ops:
            if operations_independent(transformed_op, server_op):
                continue  # No transformation needed

            # Apply transformation rules
            transformed_op = transform_pair(transformed_op, server_op)

        transformed.append(transformed_op)

    return transformed


# ---------------------------------------------------------------------------
# Operation Application
# ---------------------------------------------------------------------------


def apply_operation_to_state(
    state: Dict[str, Any],
    op: OperationDTO,
) -> None:
    """
    Apply a single operation to the project state.

    Modifies state in-place. Handles both legacy single-graph format
    and new multi-canvas format (graphsByCanvas).
    """
    op_type = op.opType
    target_id = op.targetId
    payload = op.payload
    canvas = op.canvas or "master"

    # Determine where to apply the operation
    graphs_by_canvas = state.get("graphsByCanvas")

    if graphs_by_canvas:
        # Multi-canvas format
        if canvas == "master":
            graph = graphs_by_canvas.setdefault("master", {"devices": [], "connections": [], "deviceVertices": [], "routes": []})
        else:
            layers = graphs_by_canvas.setdefault("layers", {})
            graph = layers.setdefault(canvas, {"devices": [], "connections": [], "deviceVertices": [], "routes": []})
    else:
        # Legacy single-graph format - apply to top-level state
        graph = state

    # Apply operation based on type
    if op_type == "device.move":
        _apply_device_move(graph, target_id, payload)
    elif op_type == "device.add":
        _apply_device_add(graph, target_id, payload)
    elif op_type == "device.delete":
        _apply_device_delete(graph, state, target_id)
    elif op_type == "device.update":
        _apply_device_update(graph, target_id, payload)
    elif op_type == "connection.add":
        _apply_connection_add(graph, target_id, payload)
    elif op_type == "connection.delete":
        _apply_connection_delete(graph, target_id)
    elif op_type == "connection.update":
        _apply_connection_update(graph, target_id, payload)
    elif op_type == "deviceVertex.add":
        _apply_device_vertex_add(graph, target_id, payload)
    elif op_type == "deviceVertex.move":
        _apply_device_vertex_move(graph, target_id, payload)
    elif op_type == "deviceVertex.delete":
        _apply_device_vertex_delete(graph, target_id)
    elif op_type == "route.add":
        _apply_route_add(graph, target_id, payload)
    elif op_type == "route.delete":
        _apply_route_delete(graph, target_id)
    else:
        logger.warning("Unknown operation type: %s", op_type)


def _apply_device_move(graph: Dict, target_id: str, payload: Dict) -> None:
    """Move a device to a new position."""
    devices = graph.get("devices", [])
    new_pos = payload.get("newPos", {})

    for device in devices:
        if device.get("id") == target_id:
            if "x" in new_pos:
                device["x"] = new_pos["x"]
            if "y" in new_pos:
                device["y"] = new_pos["y"]
            break


def _apply_device_add(graph: Dict, target_id: str, payload: Dict) -> None:
    """Add a new device."""
    devices = graph.setdefault("devices", [])
    device_data = payload.get("device", {})

    # Ensure the device has the correct ID
    device_data["id"] = target_id

    # Check for duplicate
    if not any(d.get("id") == target_id for d in devices):
        devices.append(device_data)


def _apply_device_delete(graph: Dict, state: Dict, target_id: str) -> None:
    """Delete a device and cascade to connections."""
    devices = graph.get("devices", [])
    graph["devices"] = [d for d in devices if d.get("id") != target_id]

    # Cascade: remove connections involving this device
    connections = graph.get("connections", [])
    graph["connections"] = [
        c
        for c in connections
        if c.get("from", {}).get("deviceId") != target_id
        and c.get("to", {}).get("deviceId") != target_id
    ]

    # Also clean up device vertices
    vertices = graph.get("deviceVertices", [])
    graph["deviceVertices"] = [v for v in vertices if v.get("deviceId") != target_id]


def _apply_device_update(graph: Dict, target_id: str, payload: Dict) -> None:
    """Update device properties."""
    devices = graph.get("devices", [])
    updates = payload.get("updates", {})

    for device in devices:
        if device.get("id") == target_id:
            device.update(updates)
            break


def _apply_connection_add(graph: Dict, target_id: str, payload: Dict) -> None:
    """Add a new connection."""
    connections = graph.setdefault("connections", [])
    connection_data = payload.get("connection", {})

    # Ensure the connection has the correct ID
    connection_data["id"] = target_id

    # Check for duplicate
    if not any(c.get("id") == target_id for c in connections):
        connections.append(connection_data)


def _apply_connection_delete(graph: Dict, target_id: str) -> None:
    """Delete a connection."""
    connections = graph.get("connections", [])
    graph["connections"] = [c for c in connections if c.get("id") != target_id]


def _apply_connection_update(graph: Dict, target_id: str, payload: Dict) -> None:
    """Update connection properties."""
    connections = graph.get("connections", [])
    updates = payload.get("updates", {})

    for connection in connections:
        if connection.get("id") == target_id:
            connection.update(updates)
            break


def _apply_device_vertex_add(graph: Dict, target_id: str, payload: Dict) -> None:
    """Add a device vertex."""
    vertices = graph.setdefault("deviceVertices", [])
    vertex_data = payload.get("vertex", {})
    vertex_data["id"] = target_id

    if not any(v.get("id") == target_id for v in vertices):
        vertices.append(vertex_data)


def _apply_device_vertex_move(graph: Dict, target_id: str, payload: Dict) -> None:
    """Move a device vertex."""
    vertices = graph.get("deviceVertices", [])
    new_pos = payload.get("newPos", {})

    for vertex in vertices:
        if vertex.get("id") == target_id:
            if "x" in new_pos:
                vertex["x"] = new_pos["x"]
            if "y" in new_pos:
                vertex["y"] = new_pos["y"]
            break


def _apply_device_vertex_delete(graph: Dict, target_id: str) -> None:
    """Delete a device vertex."""
    vertices = graph.get("deviceVertices", [])
    graph["deviceVertices"] = [v for v in vertices if v.get("id") != target_id]


def _apply_route_add(graph: Dict, target_id: str, payload: Dict) -> None:
    """Add a route."""
    routes = graph.setdefault("routes", [])
    route_data = payload.get("route", {})
    route_data["id"] = target_id

    if not any(r.get("id") == target_id for r in routes):
        routes.append(route_data)


def _apply_route_delete(graph: Dict, target_id: str) -> None:
    """Delete a route."""
    routes = graph.get("routes", [])
    graph["routes"] = [r for r in routes if r.get("id") != target_id]


# ---------------------------------------------------------------------------
# Operation Persistence (DB integration)
# ---------------------------------------------------------------------------


def persist_operation(
    session: Any,  # SQLAlchemy session
    project_id: str,
    user_id: str,
    op: OperationDTO,
    base_version: int,
) -> int:
    """
    Persist an operation to the database and return the server sequence number.
    """
    from .db.models import Operation

    op_record = Operation(
        project_id=UUID(project_id) if isinstance(project_id, str) else project_id,
        user_id=user_id,
        op_type=op.opType,
        target_id=op.targetId,
        canvas=op.canvas,
        payload=op.payload,
        client_seq=op.clientSeq,
        base_version=base_version,
    )
    session.add(op_record)
    session.flush()  # Get the server_seq from the identity column

    return op_record.server_seq


def get_operations_since_version(
    session: Any,
    project_id: str,
    since_version: int,
) -> List[Dict[str, Any]]:
    """
    Get all operations applied since a given project version.
    """
    from sqlalchemy import select

    from .db.models import Operation

    stmt = (
        select(Operation)
        .where(Operation.project_id == UUID(project_id) if isinstance(project_id, str) else project_id)
        .where(Operation.base_version > since_version)
        .order_by(Operation.server_seq.asc())
    )

    result = session.execute(stmt)
    operations = result.scalars().all()

    return [
        {
            "id": str(op.id),
            "op_type": op.op_type,
            "target_id": op.target_id,
            "canvas": op.canvas,
            "payload": op.payload,
            "user_id": op.user_id,
            "client_seq": op.client_seq,
            "server_seq": op.server_seq,
            "base_version": op.base_version,
            "timestamp": op.timestamp.isoformat() if op.timestamp else None,
        }
        for op in operations
    ]


def get_last_server_seq(
    session: Any,
    project_id: str,
) -> int:
    """Get the last server sequence number for a project."""
    from sqlalchemy import func, select

    from .db.models import Operation

    stmt = select(func.max(Operation.server_seq)).where(
        Operation.project_id == UUID(project_id) if isinstance(project_id, str) else project_id
    )

    result = session.execute(stmt)
    max_seq = result.scalar()

    return max_seq or 0
