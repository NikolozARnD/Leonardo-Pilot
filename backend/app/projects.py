# backend/app/projects.py
from __future__ import annotations
import asyncio
import json
import logging
import os
import re
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Lock
from typing import Any, Dict, List, Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .auth import get_current_user
from .config.projects_store import PROJECTS_DIR, ensure_projects_dir
from .operations import (
    AppliedOperation,
    OperationBatch,
    OperationConflict,
    OperationConflictError,
    OperationDTO,
    OperationResult,
    apply_operation_to_state,
    get_last_server_seq,
    get_operations_since_version,
    persist_operation,
    transform_operations,
)
from .users import User, get_user
from .websocket_manager import manager as ws_manager

logger = logging.getLogger("leonardo.projects")

USE_DB = os.getenv("USE_DB", "0") == "1"

if USE_DB:
    from .db.engine import get_sessionmaker
    from .db.repositories.projects_repo import (
        PresenceRepository,
        ProjectsRepository,
        RevisionConflict,
    )
    from .db.setup import init_db

    SessionLocal = get_sessionmaker()
    PROJECT_REPO = ProjectsRepository()
    PRESENCE_REPO = PresenceRepository()
    init_db()
    logger.info("Using PostgreSQL project backend")
else:  # pragma: no cover - environment switch
    SessionLocal = None
    PROJECT_REPO = None
    PRESENCE_REPO = None
    logger.info("Using JSON project backend")

HISTORY_DIR = PROJECTS_DIR / "history"
MAX_HISTORY_ENTRIES = 50  # Cap history to prevent unbounded file growth

router = APIRouter(prefix="/api/projects", tags=["projects"])

# Simple in-memory caches backed by on-disk JSON files.
PROJECTS: Dict[str, Dict[str, Any]] = {}
PROJECT_HISTORY: Dict[str, Dict[str, Any]] = {}
_PROJECT_LOCKS: Dict[str, Lock] = {}
_LOCKS_LOCK = Lock()
PROJECT_PRESENCE: Dict[str, Dict[str, str]] = {}
PRESENCE_TTL = timedelta(seconds=60)

# ---- Labeling defaults ----

# Default mapping from connection type → label prefix
DEFAULT_PREFIX_MAP = {
    "SDI": "DV",     # video / SDI
    "SYNC": "SYS",   # sync/genlock
    "RF": "RF",      # reference but not SDI
    "IP": "IP",      # LAN
    "AA": "AA",      # audio
    "PW": "PW",      # power
    "KVM": "KVM",
    "HDMI": "HDMI",
    "USB": "USB",
    "SM": "SM",      # fiber single-mode
    "MM": "MM",      # fiber multi-mode
    "HB": "HB",      # hybrid
}

LABEL_RE = re.compile(r"^[A-Z]{2,4}\d{4,}$")

# ---- Models ----

class PortEndpoint(BaseModel):
    deviceId: str
    portId: Optional[str] = None
    portName: Optional[str] = None

class CableRecord(BaseModel):
    label: str                 # e.g., DV0001
    prefix: str                # e.g., DV
    number: int                # e.g., 1
    connectionType: str        # e.g., SDI
    a: PortEndpoint
    b: PortEndpoint
    notes: Optional[str] = None
    createdAt: str

class ProjectState(BaseModel):
    devices: list[dict] = Field(default_factory=list)
    connections: list[dict] = Field(default_factory=list)
    policy: str = "mixed-allowed"
    routes: List[Dict[str, Any]] = Field(default_factory=list)
    routeStyle: Dict[str, Any] = Field(default_factory=lambda: {"width": 8, "color": "#94a3b8"})

    deviceVertices: List[Dict[str, Any]] = Field(default_factory=list)  # river/device vertices on the canvas

    # Cable labeling storage
    cables: List[CableRecord] = Field(default_factory=list)
    labelCounters: Dict[str, int] = Field(default_factory=dict)  # {"DV": 12, "IP": 3}
    labelPrefixMap: Dict[str, str] = Field(default_factory=lambda: DEFAULT_PREFIX_MAP.copy())

    # Multi-canvas + rack layout support
    graphsByCanvas: Optional[Dict[str, Any]] = None
    rackLayout: Optional[Dict[str, Any]] = None
    ui: Optional[Dict[str, Any]] = None

    # 3D canvas and drawings state (must be present so model_dump() preserves
    # them during full-state replacement and response serialization)
    canvas3D: Optional[Dict[str, Any]] = None
    drawings: Optional[Dict[str, Any]] = None

class ProjectCreate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None
    sourceOfTruth: Optional[str] = "netbox"  # "netbox" or "sotdb"
    # SoT-DB project-scoped site/location selection
    sotdbSiteId: Optional[int] = None
    sotdbLocationIds: Optional[List[int]] = None

class ProjectDTO(BaseModel):
    id: str
    name: Optional[str] = None
    ownerId: Optional[str] = None
    sharedWith: List[str] = Field(default_factory=list)
    createdAt: str
    updatedAt: str
    state: ProjectState
    version: int
    sourceOfTruth: Optional[str] = "netbox"  # "netbox" or "sotdb"
    sotdbSiteId: Optional[int] = None
    sotdbLocationIds: Optional[List[int]] = None


class ProjectSummary(BaseModel):
    id: str
    name: str | None = None
    ownerId: str | None = None
    sharedWith: List[str] = Field(default_factory=list)
    createdAt: str
    updatedAt: str
    stateSummary: dict | None = None
    sourceOfTruth: str | None = "netbox"  # "netbox" or "sotdb"
    sotdbSiteId: int | None = None
    sotdbLocationIds: List[int] | None = None

class PartialProjectState(BaseModel):
    """
    Partial state update for efficient delta sync.

    Instead of sending the entire state (~900KB), clients can send only
    the entities that changed. The server merges these into the existing state.

    For array fields (devices, connections, etc.):
    - Items in the array are merged by ID (update existing or add new)
    - Use the corresponding deleted*Ids field to remove items

    For scalar fields (policy, routeStyle, etc.):
    - If provided, replaces the existing value entirely
    """
    # Entities to add/update (merged by ID)
    devices: Optional[List[dict]] = None
    connections: Optional[List[dict]] = None
    deviceVertices: Optional[List[dict]] = None
    routes: Optional[List[dict]] = None

    # IDs of entities to delete
    deletedDeviceIds: Optional[List[str]] = None
    deletedConnectionIds: Optional[List[str]] = None
    deletedVertexIds: Optional[List[str]] = None
    deletedRouteIds: Optional[List[str]] = None

    # Scalar fields (replace entirely if provided)
    policy: Optional[str] = None
    routeStyle: Optional[Dict[str, Any]] = None

    # Complex fields (replace entirely if provided)
    graphsByCanvas: Optional[Dict[str, Any]] = None
    rackLayout: Optional[Dict[str, Any]] = None
    canvas3D: Optional[Dict[str, Any]] = None
    drawings: Optional[Dict[str, Any]] = None

    # Cable labeling (replace entirely if provided)
    cables: Optional[List[dict]] = None
    labelCounters: Optional[Dict[str, int]] = None
    labelPrefixMap: Optional[Dict[str, str]] = None


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None
    partialState: Optional[PartialProjectState] = None  # Delta updates (more efficient)


class ShareIn(BaseModel):
    userIds: List[str] = Field(default_factory=list)
    mode: str = Field(default="read-write")

class PresenceEntry(BaseModel):
    userId: str
    lastSeen: str

class CableCreate(BaseModel):
    connectionType: str                # e.g. "SDI", "IP", "AA", ...
    a: PortEndpoint
    b: PortEndpoint
    prefix: Optional[str] = None       # optional override, e.g. "DV"
    customLabel: Optional[str] = None  # optional manual label, e.g. "DV0100"
    notes: Optional[str] = None

class CableRename(BaseModel):
    newLabel: str
    notes: Optional[str] = None


# ---- Delta Sync Models (Phase 1 Collaboration) ----

class EntityChange(BaseModel):
    """Represents a change to a single entity (device, connection, vertex, etc.)."""
    op: Literal["add", "update", "delete"]
    entityId: str
    entity: Optional[Dict[str, Any]] = None  # Full entity for add/update, None for delete


class ProjectDelta(BaseModel):
    """
    Delta response for efficient sync.

    Returns either:
    - fullState: Complete project state (client too far behind)
    - changes: Granular changes by entity type
    """
    version: int
    fullState: Optional[Dict[str, Any]] = None
    changes: Optional[Dict[str, List[EntityChange]]] = None

# ---- Helpers ----

def _ensure_storage_dirs() -> None:
    try:
        ensure_projects_dir()
        HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    except Exception as exc:
        logger.error("Failed to initialize project storage: %s", exc)
        raise HTTPException(status_code=500, detail="Projects storage unavailable")


def _project_file(project_id: str) -> Path:
    return PROJECTS_DIR / f"{project_id}.leonardo.json"


def _history_file(project_id: str) -> Path:
    return HISTORY_DIR / f"{project_id}.history.json"


def _get_project_lock(project_id: str) -> Lock:
    with _LOCKS_LOCK:
        lock = _PROJECT_LOCKS.get(project_id)
        if lock is None:
            lock = Lock()
            _PROJECT_LOCKS[project_id] = lock
        return lock


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _merge_entities_by_id(
    existing: List[dict],
    updates: Optional[List[dict]],
    deleted_ids: Optional[List[str]],
) -> List[dict]:
    """
    Merge entity updates into existing list by ID.

    - Updates: entities in 'updates' replace existing ones with same ID, or are added
    - Deletes: entities with IDs in 'deleted_ids' are removed
    """
    if updates is None and deleted_ids is None:
        return existing

    # Build map of existing entities
    result_map = {e.get("id"): e for e in existing if e.get("id")}

    # Apply updates (add or replace)
    if updates:
        for entity in updates:
            eid = entity.get("id")
            if eid:
                result_map[eid] = entity

    # Apply deletes
    if deleted_ids:
        for eid in deleted_ids:
            result_map.pop(eid, None)

    return list(result_map.values())


def _merge_partial_state(
    existing_state: Dict[str, Any],
    partial: PartialProjectState,
) -> Dict[str, Any]:
    """
    Merge a partial state update into existing project state.

    This enables efficient delta sync where clients only send changed entities
    instead of the entire state (~900KB → ~1-5KB for typical moves).
    """
    state = existing_state.copy()

    # Merge array fields by ID
    state["devices"] = _merge_entities_by_id(
        state.get("devices", []),
        partial.devices,
        partial.deletedDeviceIds,
    )
    state["connections"] = _merge_entities_by_id(
        state.get("connections", []),
        partial.connections,
        partial.deletedConnectionIds,
    )

    # Safety net: when devices are deleted, cascade-remove any connections
    # that reference them.  The frontend should already send the connection
    # deletions via deletedConnectionIds, but older clients or edge-cases
    # (e.g. MasterCanvas setGraphs path) may omit them.
    if partial.deletedDeviceIds:
        deleted_device_set = set(partial.deletedDeviceIds)
        state["connections"] = [
            c for c in state["connections"]
            if c.get("from", {}).get("deviceId") not in deleted_device_set
            and c.get("to", {}).get("deviceId") not in deleted_device_set
        ]

    state["deviceVertices"] = _merge_entities_by_id(
        state.get("deviceVertices", []),
        partial.deviceVertices,
        partial.deletedVertexIds,
    )
    state["routes"] = _merge_entities_by_id(
        state.get("routes", []),
        partial.routes,
        partial.deletedRouteIds,
    )

    # Replace scalar fields if provided
    if partial.policy is not None:
        state["policy"] = partial.policy
    if partial.routeStyle is not None:
        state["routeStyle"] = partial.routeStyle

    # Replace complex fields if provided
    if partial.graphsByCanvas is not None:
        state["graphsByCanvas"] = partial.graphsByCanvas
    if partial.rackLayout is not None:
        state["rackLayout"] = partial.rackLayout
    if partial.canvas3D is not None:
        state["canvas3D"] = partial.canvas3D
    if partial.drawings is not None:
        state["drawings"] = partial.drawings

    # Replace cable labeling fields if provided
    if partial.cables is not None:
        state["cables"] = partial.cables
    if partial.labelCounters is not None:
        state["labelCounters"] = partial.labelCounters
    if partial.labelPrefixMap is not None:
        state["labelPrefixMap"] = partial.labelPrefixMap

    # Keep graphsByCanvas.master in sync with flat-level fields.
    # The frontend's buildGraphsFromState() prefers graphsByCanvas when present,
    # so if we only update the flat-level arrays, the frontend would read stale
    # data from graphsByCanvas.master and the device would snap back.
    #
    # Strategy: copy the already-merged flat-level fields into graphsByCanvas.master.
    # The flat-level devices/connections/etc. and graphsByCanvas.master always mirror
    # each other (the frontend's buildProjectStatePayload() writes both from the
    # same source), so copying is correct and simpler than a second merge pass.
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
        logger.debug(
            "Synced graphsByCanvas.master with flat-level fields: %d devices, %d connections",
            len(updated_master.get("devices", [])),
            len(updated_master.get("connections", [])),
        )

    # Safety net: cascade device deletions into graphsByCanvas.layers.
    # When devices are deleted, any connections referencing them in layer
    # canvases must also be removed to prevent ghost cables.
    if partial.deletedDeviceIds:
        deleted_device_set = set(partial.deletedDeviceIds)
        gbc = state.get("graphsByCanvas")
        if isinstance(gbc, dict):
            layers = gbc.get("layers")
            if isinstance(layers, dict):
                updated_layers = {}
                for layer_key, layer_graph in layers.items():
                    if not isinstance(layer_graph, dict):
                        updated_layers[layer_key] = layer_graph
                        continue
                    conns = layer_graph.get("connections", [])
                    cleaned = [
                        c for c in conns
                        if c.get("from", {}).get("deviceId") not in deleted_device_set
                        and c.get("to", {}).get("deviceId") not in deleted_device_set
                    ]
                    if len(cleaned) != len(conns):
                        updated_layers[layer_key] = {**layer_graph, "connections": cleaned}
                        logger.debug(
                            "Cascade-removed %d orphaned connections from layer %s",
                            len(conns) - len(cleaned), layer_key,
                        )
                    else:
                        updated_layers[layer_key] = layer_graph
                state["graphsByCanvas"] = {**state["graphsByCanvas"], "layers": updated_layers}

    return state


def _normalize_project(project: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure legacy projects include the new sharing metadata."""

    shared = project.get("sharedWith")
    if isinstance(shared, list):
        project["sharedWith"] = [str(uid) for uid in shared if isinstance(uid, str)]
    elif shared is None:
        project["sharedWith"] = []
    else:
        project["sharedWith"] = [str(shared)]
    return project


def _normalized_role(user: User) -> str:
    return (user.role or "").strip().lower()


AccessType = Literal["read", "write"]


def _has_project_access(user: User, project: Dict[str, Any], access: AccessType = "read") -> bool:
    """
    Centralized ACL for projects.

    Rules:
    - Admin: full access to everything.
    - Owner: always has full access to their own project.
    - Guest: only own projects or those explicitly shared via sharedWith.
    - Engineer: can see/edit all projects.
    - Fallback: previous behavior (owner or shared).
    """

    owner_id = project.get("ownerId")
    shared = project.get("sharedWith") or []
    role = _normalized_role(user)

    # Admins can do anything
    if user.is_admin:
        return True

    # Owner always allowed
    if owner_id == user.id:
        return True

    # Guests: only shared projects beyond their own
    if role == "guest":
        return user.id in shared

    # Engineers: can see/edit all projects
    if role == "engineer":
        return True

    # Fallback: preserve previous semantics (owner or shared)
    return user.id in shared


def _require_project_access(user: User, project: Dict[str, Any], access: str = "read") -> None:
    """Raise if the user does not have the requested access to the project."""

    if not _has_project_access(user, project, access=access):  # type: ignore[arg-type]
        raise HTTPException(status_code=403, detail="Not authorized for this project")


def _touch_presence(project_id: str, user: User) -> None:
    if USE_DB and PRESENCE_REPO and SessionLocal:
        with SessionLocal() as session:
            PRESENCE_REPO.heartbeat(session, project_id, user.id, cursor=user.cursor if hasattr(user, "cursor") else None)
            cutoff_dt = datetime.now(timezone.utc) - PRESENCE_TTL
            PRESENCE_REPO.prune(session, project_id, cutoff_dt)
        return

    now = datetime.now(timezone.utc).isoformat()
    bucket = PROJECT_PRESENCE.setdefault(project_id, {})
    bucket[user.id] = now

    cutoff = datetime.now(timezone.utc) - PRESENCE_TTL
    for pid, users in list(PROJECT_PRESENCE.items()):
        for uid, ts in list(users.items()):
            try:
                seen_at = datetime.fromisoformat(ts)
            except Exception:
                del users[uid]
                continue
            if seen_at < cutoff:
                del users[uid]
        if not users:
            del PROJECT_PRESENCE[pid]


def load_all_projects() -> Dict[str, Dict[str, Any]]:
    """Scan the project storage directory and load every project file."""
    if USE_DB and PROJECT_REPO and SessionLocal:
        with SessionLocal() as session:
            rows = PROJECT_REPO.list_projects(session)
        return {row["id"]: row for row in rows}

    _ensure_storage_dirs()
    projects: Dict[str, Dict[str, Any]] = {}
    files = list(PROJECTS_DIR.glob("*.leonardo.json"))
    files += [p for p in PROJECTS_DIR.glob("*.json") if not str(p).endswith(".leonardo.json")]

    for file_path in files:
        try:
            with file_path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
        except Exception:
            continue

        if not isinstance(payload, dict):
            continue

        project_id = str(payload.get("id") or file_path.name.replace(".leonardo.json", "").replace(".json", ""))
        payload["id"] = project_id
        payload.setdefault("version", 1)
        projects[project_id] = _normalize_project(payload)

    return projects


def _load_history_entries(project_id: str) -> List[Dict[str, Any]]:
    """Read history snapshots for a project from disk."""
    _ensure_storage_dirs()
    path = _history_file(project_id)
    lock = _get_project_lock(project_id)
    with lock:
        if not path.exists():
            return []
        try:
            with path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
        except Exception:
            return []

    if isinstance(payload, list):
        return payload
    return []


def _save_history_entries(project_id: str, entries: List[Dict[str, Any]]) -> None:
    _ensure_storage_dirs()
    lock = _get_project_lock(project_id)
    with lock:
        with _history_file(project_id).open("w", encoding="utf-8") as fh:
            json.dump(entries, fh, indent=2)


def _make_history_entry(project: Dict[str, Any], *, timestamp: Optional[str] = None) -> Dict[str, Any]:
    return {
        "version": int(project.get("version", 1)),
        "timestamp": timestamp or _now_iso(),
        "name": project.get("name"),
        "state": deepcopy(project.get("state", {})),
    }


def _ensure_history_initialized(project: Dict[str, Any]) -> None:
    project_id = project["id"]
    entries = _load_history_entries(project_id)
    if entries:
        PROJECT_HISTORY[project_id] = {
            "entries": entries,
            "index": len(entries) - 1,
        }
        return

    entry = _make_history_entry(
        project,
        timestamp=project.get("updatedAt") or project.get("createdAt") or _now_iso(),
    )
    PROJECT_HISTORY[project_id] = {"entries": [entry], "index": 0}
    _save_history_entries(project_id, [entry])


def load_project(project_id: str) -> Optional[Dict[str, Any]]:
    project = PROJECTS.get(project_id)
    if project:
        return project

    if USE_DB and PROJECT_REPO and SessionLocal:
        with SessionLocal() as session:
            payload = PROJECT_REPO.get_project(session, project_id)
        if not payload:
            return None
        PROJECTS[project_id] = payload
        _ensure_history_initialized(payload)
        return payload

    _ensure_storage_dirs()
    path = _project_file(project_id)
    legacy_path = PROJECTS_DIR / f"{project_id}.json"
    lock = _get_project_lock(project_id)
    with lock:
        file_path = path if path.exists() else legacy_path
        if not file_path.exists():
            return None
        try:
            with file_path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
        except Exception as exc:
            logger.error("Failed to read project %s: %s", project_id, exc)
            raise HTTPException(status_code=500, detail="Unable to read project file")

    if not isinstance(payload, dict):
        return None

    payload.setdefault("id", project_id)
    payload.setdefault("version", 1)
    payload = _normalize_project(payload)
    PROJECTS[project_id] = payload
    _ensure_history_initialized(payload)
    return payload


def save_project(project: Dict[str, Any], *, sync_devices: bool = True) -> None:
    if USE_DB and PROJECT_REPO and SessionLocal:
        project = _normalize_project(project)
        try:
            with SessionLocal() as session:
                saved = PROJECT_REPO.upsert_project(session, project, sync_devices=sync_devices)
            PROJECTS[saved["id"]] = saved
            project.update(saved)
        except RevisionConflict:
            raise HTTPException(status_code=409, detail="Project was updated by someone else")
        return

    _ensure_storage_dirs()
    project = _normalize_project(project)
    project_id = project["id"]
    lock = _get_project_lock(project_id)
    with lock:
        try:
            with _project_file(project_id).open("w", encoding="utf-8") as fh:
                json.dump(project, fh, indent=2)
            legacy_path = PROJECTS_DIR / f"{project_id}.json"
            if legacy_path.exists():
                try:
                    legacy_path.unlink()
                except Exception:
                    logger.warning("Unable to remove legacy project file %s", legacy_path)
        except Exception as exc:
            logger.error("Failed to write project %s: %s", project_id, exc)
            raise HTTPException(status_code=500, detail="Unable to save project")

    PROJECTS[project_id] = project


def delete_project_file(project_id: str) -> None:
    if USE_DB and PROJECT_REPO and SessionLocal:
        with SessionLocal() as session:
            PROJECT_REPO.delete_project(session, project_id)
        PROJECTS.pop(project_id, None)
        PROJECT_HISTORY.pop(project_id, None)
        return

    _ensure_storage_dirs()
    lock = _get_project_lock(project_id)
    with lock:
        project_path = _project_file(project_id)
        if project_path.exists():
            try:
                project_path.unlink()
            except Exception as exc:
                logger.error("Failed to remove project %s: %s", project_id, exc)
                raise HTTPException(status_code=500, detail="Unable to delete project file")

        legacy_path = PROJECTS_DIR / f"{project_id}.json"
        if legacy_path.exists():
            try:
                legacy_path.unlink()
            except Exception:
                pass

        history_path = _history_file(project_id)
        if history_path.exists():
            try:
                history_path.unlink()
            except Exception:
                pass

    PROJECTS.pop(project_id, None)
    PROJECT_HISTORY.pop(project_id, None)


def _append_history_snapshot(project: Dict[str, Any], *, timestamp: Optional[str] = None) -> None:
    project_id = project["id"]
    history = PROJECT_HISTORY.setdefault(project_id, {"entries": [], "index": -1})
    entries: List[Dict[str, Any]] = history.setdefault("entries", [])

    index = history.get("index", len(entries) - 1)
    if index is None:
        index = len(entries) - 1

    # If we undid to an older snapshot, discard forward history.
    if 0 <= index < len(entries) - 1:
        del entries[index + 1 :]

    entry = _make_history_entry(project, timestamp=timestamp)
    entries.append(entry)

    # Trim old entries to prevent unbounded growth.
    # Each entry holds a full state deepcopy (~1MB); without a cap the history
    # file grows to hundreds of MB and the synchronous json.dump blocks the
    # event loop for seconds on every save.
    if len(entries) > MAX_HISTORY_ENTRIES:
        trim_count = len(entries) - MAX_HISTORY_ENTRIES
        del entries[:trim_count]

    history["index"] = len(entries) - 1
    _save_history_entries(project_id, entries)


def _commit_project_change(
    project: Dict[str, Any],
    *,
    bump_version: bool = True,
    snapshot: bool = True,
    sync_devices: bool = True,
) -> None:
    timestamp = _now_iso()
    if bump_version:
        project["version"] = int(project.get("version", 1)) + 1
    project["updatedAt"] = timestamp
    save_project(project, sync_devices=sync_devices)
    if snapshot:
        _append_history_snapshot(project, timestamp=timestamp)


def _apply_history_entry(project: Dict[str, Any], entry: Dict[str, Any]) -> None:
    project["name"] = entry.get("name")
    project["state"] = deepcopy(entry.get("state", {}))
    project["version"] = int(entry.get("version", project.get("version", 1)))


# ---- Delta Sync Helpers (Phase 1 Collaboration) ----

def _compute_entity_changes(
    before_list: List[Dict[str, Any]],
    after_list: List[Dict[str, Any]],
    id_field: str = "id"
) -> List[Dict[str, Any]]:
    """
    Compare two lists of entities and compute add/update/delete operations.

    Args:
        before_list: Entities at the previous version
        after_list: Entities at the current version
        id_field: Field name used as unique identifier (default: "id")

    Returns:
        List of EntityChange dicts
    """
    changes: List[Dict[str, Any]] = []

    before_map = {e.get(id_field): e for e in before_list if e.get(id_field)}
    after_map = {e.get(id_field): e for e in after_list if e.get(id_field)}

    # Detect additions and updates
    for entity_id, entity in after_map.items():
        if entity_id not in before_map:
            changes.append({
                "op": "add",
                "entityId": entity_id,
                "entity": entity
            })
        elif entity != before_map[entity_id]:
            changes.append({
                "op": "update",
                "entityId": entity_id,
                "entity": entity
            })

    # Detect deletions
    for entity_id in before_map:
        if entity_id not in after_map:
            changes.append({
                "op": "delete",
                "entityId": entity_id,
                "entity": None
            })

    return changes


def _compute_nested_graph_changes(
    before_graphs: Optional[Dict[str, Any]],
    after_graphs: Optional[Dict[str, Any]]
) -> Dict[str, List[Dict[str, Any]]]:
    """
    Compute changes for the multi-canvas graphsByCanvas structure.

    Returns changes grouped by entity type across all canvases.
    """
    changes: Dict[str, List[Dict[str, Any]]] = {
        "devices": [],
        "connections": [],
        "deviceVertices": [],
        "routes": [],
    }

    if not before_graphs and not after_graphs:
        return changes

    before_graphs = before_graphs or {}
    after_graphs = after_graphs or {}

    def extract_graph_entities(graphs: Dict[str, Any], canvas_key: str) -> Dict[str, Any]:
        """Extract entity lists from a canvas in graphsByCanvas."""
        if canvas_key == "master":
            graph = graphs.get("master", {})
        else:
            graph = graphs.get("layers", {}).get(canvas_key, {})
        return graph if isinstance(graph, dict) else {}

    # Get all canvas keys from both states
    canvas_keys = {"master"}
    for key in (before_graphs.get("layers", {}) or {}).keys():
        canvas_keys.add(key)
    for key in (after_graphs.get("layers", {}) or {}).keys():
        canvas_keys.add(key)

    # Compute changes for each canvas
    for canvas_key in canvas_keys:
        before_graph = extract_graph_entities(before_graphs, canvas_key)
        after_graph = extract_graph_entities(after_graphs, canvas_key)

        for entity_type in ["devices", "connections", "deviceVertices", "routes"]:
            before_list = before_graph.get(entity_type, []) or []
            after_list = after_graph.get(entity_type, []) or []

            # Add canvas context to entity IDs for uniqueness
            entity_changes = _compute_entity_changes(before_list, after_list, "id")
            for change in entity_changes:
                change["canvas"] = canvas_key
                changes[entity_type].append(change)

    return changes


def _compute_delta_from_history(
    history_entries: List[Dict[str, Any]],
    from_version: int,
    to_version: int
) -> Optional[Dict[str, List[Dict[str, Any]]]]:
    """
    Analyze history snapshots to compute minimal delta between two versions.

    Args:
        history_entries: List of history snapshots
        from_version: Client's current version
        to_version: Server's current version

    Returns:
        Dict of changes by entity type, or None if unable to compute delta
    """
    snapshot_before = None
    snapshot_after = None

    # Find snapshots at the requested versions
    for entry in history_entries:
        ver = entry.get("version")
        if ver == from_version:
            snapshot_before = entry.get("state", {})
        if ver == to_version:
            snapshot_after = entry.get("state", {})

    if snapshot_before is None or snapshot_after is None:
        # Cannot find exact versions - caller should fall back to full state
        return None

    changes: Dict[str, List[Dict[str, Any]]] = {
        "devices": [],
        "connections": [],
        "deviceVertices": [],
        "routes": [],
        "cables": [],
        "rackLayout": [],
    }

    # Handle graphsByCanvas (multi-canvas support)
    before_graphs = snapshot_before.get("graphsByCanvas")
    after_graphs = snapshot_after.get("graphsByCanvas")

    if before_graphs or after_graphs:
        graph_changes = _compute_nested_graph_changes(before_graphs, after_graphs)
        for entity_type, entity_changes in graph_changes.items():
            changes[entity_type].extend(entity_changes)
    else:
        # Legacy single-graph format
        for entity_type in ["devices", "connections", "deviceVertices", "routes"]:
            before_list = snapshot_before.get(entity_type, []) or []
            after_list = snapshot_after.get(entity_type, []) or []
            entity_changes = _compute_entity_changes(before_list, after_list, "id")
            changes[entity_type].extend(entity_changes)

    # Handle cables
    before_cables = snapshot_before.get("cables", []) or []
    after_cables = snapshot_after.get("cables", []) or []
    cable_changes = _compute_entity_changes(before_cables, after_cables, "label")
    changes["cables"].extend(cable_changes)

    # Handle rack layout changes (simplified - detect if layout changed)
    before_rack = snapshot_before.get("rackLayout", {})
    after_rack = snapshot_after.get("rackLayout", {})
    if before_rack != after_rack:
        # For rack layout, we send the full new layout as a single "update" change
        changes["rackLayout"] = [{
            "op": "update",
            "entityId": "rackLayout",
            "entity": after_rack
        }]

    # Remove empty change lists
    changes = {k: v for k, v in changes.items() if v}

    return changes


def _full_state_as_delta(state: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    """
    Convert full state to delta format (all 'add' operations).

    Used when client is too far behind to compute incremental delta.
    """
    changes: Dict[str, List[Dict[str, Any]]] = {
        "devices": [],
        "connections": [],
        "deviceVertices": [],
        "routes": [],
        "cables": [],
    }

    # Handle graphsByCanvas
    graphs_by_canvas = state.get("graphsByCanvas")
    if graphs_by_canvas:
        # Master graph
        master = graphs_by_canvas.get("master", {})
        for entity_type in ["devices", "connections", "deviceVertices", "routes"]:
            for entity in master.get(entity_type, []) or []:
                if entity.get("id"):
                    changes[entity_type].append({
                        "op": "add",
                        "entityId": entity["id"],
                        "entity": entity,
                        "canvas": "master"
                    })

        # Layer graphs
        for layer_key, layer_graph in (graphs_by_canvas.get("layers", {}) or {}).items():
            for entity_type in ["devices", "connections", "deviceVertices", "routes"]:
                for entity in (layer_graph.get(entity_type, []) or []):
                    if entity.get("id"):
                        changes[entity_type].append({
                            "op": "add",
                            "entityId": entity["id"],
                            "entity": entity,
                            "canvas": layer_key
                        })
    else:
        # Legacy format
        for entity_type in ["devices", "connections", "deviceVertices", "routes"]:
            for entity in state.get(entity_type, []) or []:
                if entity.get("id"):
                    changes[entity_type].append({
                        "op": "add",
                        "entityId": entity["id"],
                        "entity": entity
                    })

    # Cables
    for cable in state.get("cables", []) or []:
        if cable.get("label"):
            changes["cables"].append({
                "op": "add",
                "entityId": cable["label"],
                "entity": cable
            })

    # Rack layout
    rack_layout = state.get("rackLayout")
    if rack_layout:
        changes["rackLayout"] = [{
            "op": "add",
            "entityId": "rackLayout",
            "entity": rack_layout
        }]

    return {k: v for k, v in changes.items() if v}


# Prime the in-memory caches from disk on import.
PROJECTS = load_all_projects()
for _project in list(PROJECTS.values()):
    _ensure_history_initialized(_project)


def _all_used_labels(project: Dict[str, Any]) -> set:
    """Collect every label already used in the project (cables + connection labels).

    Scans:
    - project.state.cables[]
    - project.state.connections[] (top-level / legacy)
    - project.state.graphsByCanvas.master.connections[]
    - project.state.graphsByCanvas.layers.<layer>.connections[]
    """
    used: set = set()
    state = project["state"]

    # 1. Cable records
    for c in state.get("cables", []):
        lbl = (c.get("label") or "").upper()
        if lbl:
            used.add(lbl)

    # 2. Top-level connections (backward-compat flat state)
    for conn in state.get("connections", []):
        lbl = (conn.get("label") or "").upper()
        if lbl:
            used.add(lbl)

    # 3. graphsByCanvas.master.connections
    gbc = state.get("graphsByCanvas")
    if isinstance(gbc, dict):
        master = gbc.get("master")
        if isinstance(master, dict):
            for conn in master.get("connections", []):
                lbl = (conn.get("label") or "").upper()
                if lbl:
                    used.add(lbl)
        # 4. graphsByCanvas.layers.<layer>.connections
        layers = gbc.get("layers")
        if isinstance(layers, dict):
            for _layer_key, layer_graph in layers.items():
                if not isinstance(layer_graph, dict):
                    continue
                for conn in layer_graph.get("connections", []):
                    lbl = (conn.get("label") or "").upper()
                    if lbl:
                        used.add(lbl)

    return used


def _ensure_unique_label(project: Dict[str, Any], label: str):
    used = _all_used_labels(project)
    if label.upper() in used:
        raise HTTPException(409, f"Label {label} already exists in this project")


def _bump_counter_for_label(project: Dict[str, Any], prefix: str, number: int):
    counters = project["state"].setdefault("labelCounters", {})
    current = int(counters.get(prefix, 0))
    if number > current:
        counters[prefix] = number


def _next_label(project: Dict[str, Any], prefix: str) -> tuple[str, int]:
    """Generate the next unique label for a prefix, skipping any labels already in use."""
    counters = project["state"].setdefault("labelCounters", {})
    used = _all_used_labels(project)
    nxt = int(counters.get(prefix, 0)) + 1
    label = f"{prefix}{nxt:04d}"
    # Skip labels that are already in use (e.g. manually created or from vertex connect)
    while label in used:
        nxt += 1
        label = f"{prefix}{nxt:04d}"
    counters[prefix] = nxt  # reserve
    return label, nxt

def _type_to_prefix(project: Dict[str, Any], connection_type: str, explicit_prefix: Optional[str]) -> str:
    if explicit_prefix:
        return explicit_prefix.upper()
    mp = project["state"].get("labelPrefixMap") or DEFAULT_PREFIX_MAP
    key = (connection_type or "").strip().upper()
    return (mp.get(key) or key)

def _parse_manual_label(label: str) -> tuple[str, int]:
    up = (label or "").upper()
    if not LABEL_RE.match(up):
        raise HTTPException(400, "Invalid label format. Expect PREFIX + 4+ digits, e.g. DV0001 or DV16012")
    i = 0
    while i < len(up) and up[i].isalpha():
        i += 1
    prefix, num = up[:i], int(up[i:])
    return prefix, num


def _resolve_sot_port(
    repo, session, project_id: str, endpoint, all_devices: list
) -> tuple:
    """Resolve a canvas PortEndpoint to a SoT-DB port type and ID.

    Walks canvas devices to find sotDbDeviceId, then looks up matching
    interface, rear port, or front port by name.
    Returns (termination_type, port_id) — e.g. ("interface", 42).
    Returns ("interface", 0) if unresolvable.
    """
    if not endpoint:
        return ("interface", 0)
    device_id = endpoint.deviceId
    port_name = endpoint.portName or endpoint.portId
    if not device_id:
        return ("interface", 0)

    # Find the canvas device and its SoT-DB id
    sot_device_id = None
    for d in all_devices:
        if isinstance(d, dict) and d.get("id") == device_id:
            sot_device_id = d.get("sotDbDeviceId")
            break
    if not sot_device_id:
        return ("interface", 0)

    dev_id = int(sot_device_id)

    # Look up the SoT-DB interfaces for this device
    interfaces = repo.list_interfaces(session, device_id=dev_id)
    if not port_name:
        return ("interface", interfaces[0]["id"]) if interfaces else ("interface", 0)
    for iface in interfaces:
        if iface.get("name") == port_name or iface.get("label") == port_name:
            return ("interface", iface["id"])

    # Also search rear ports and front ports
    try:
        rear_ports = repo.list_rear_ports(session, device_id=dev_id)
        for rp in rear_ports:
            if rp.get("name") == port_name or rp.get("label") == port_name:
                return ("rear_port", rp["id"])
    except Exception:
        pass

    try:
        front_ports = repo.list_front_ports(session, device_id=dev_id)
        for fp in front_ports:
            if fp.get("name") == port_name or fp.get("label") == port_name:
                return ("front_port", fp["id"])
    except Exception:
        pass

    return ("interface", 0)


def _resolve_sot_interface(
    repo, session, project_id: str, endpoint, all_devices: list
) -> int:
    """Backwards-compatible wrapper that returns just the port ID."""
    _, port_id = _resolve_sot_port(repo, session, project_id, endpoint, all_devices)
    return port_id


def _sync_cables_to_sotdb(project_id: str, cables: List[CableRecord]):
    """Best-effort sync of cable records into SoT DB (if enabled)."""
    if not USE_DB or not SessionLocal:
        return
    try:
        from .sotdb.repository import SotDbRepository
        repo = SotDbRepository()

        # Load canvas devices so we can map deviceId → sotDbDeviceId
        project = load_project(project_id)
        state = project.get("state", {}) if project else {}
        all_devices: list = state.get("devices", [])
        # Also check graphsByCanvas.master.devices
        master_devs = (state.get("graphsByCanvas") or {}).get("master", {}).get("devices", [])
        if master_devs and not all_devices:
            all_devices = master_devs

        with SessionLocal() as session:
            for cable in cables:
                # Check if this cable already exists in SoT DB
                existing = repo.get_cable_by_label(
                    session, cable.label, project_id=project_id
                )
                if existing:
                    continue

                # Resolve SoT-DB port type and IDs from canvas endpoints
                term_a_type, term_a_id = _resolve_sot_port(repo, session, project_id, cable.a, all_devices)
                term_b_type, term_b_id = _resolve_sot_port(repo, session, project_id, cable.b, all_devices)

                # Build description with device/port info for display
                desc_parts = []
                if cable.a and (cable.a.portName or cable.a.portId):
                    a_dev = next((d for d in all_devices if isinstance(d, dict) and d.get("id") == cable.a.deviceId), None)
                    a_name = (a_dev.get("customName") or a_dev.get("name") or cable.a.deviceId) if a_dev else cable.a.deviceId
                    desc_parts.append(f"{a_name} > {cable.a.portName or cable.a.portId}")
                if cable.b and (cable.b.portName or cable.b.portId):
                    b_dev = next((d for d in all_devices if isinstance(d, dict) and d.get("id") == cable.b.deviceId), None)
                    b_name = (b_dev.get("customName") or b_dev.get("name") or cable.b.deviceId) if b_dev else cable.b.deviceId
                    desc_parts.append(f"{b_name} > {cable.b.portName or cable.b.portId}")
                description = cable.notes or " — ".join(desc_parts) if desc_parts else cable.notes

                repo.create_cable(
                    session,
                    termination_a_type=term_a_type,
                    termination_a_id=term_a_id,
                    termination_b_type=term_b_type,
                    termination_b_id=term_b_id,
                    project_id=project_id,
                    label=cable.label,
                    type=cable.connectionType.lower() if cable.connectionType else None,
                    status="connected",
                    description=description,
                )
            session.commit()
    except Exception as exc:
        logger.warning("Failed to sync cables to SoT DB: %s", exc)


def reresolve_unresolved_cables(project_id: str):
    """Re-resolve SoT cables with termination_id=0 after device registration.

    When cables are synced to SoT DB before a device is registered, the
    termination IDs can't be resolved and fall back to 0. This function
    re-checks those cables and fills in the correct port IDs now that the
    device and ports exist in SoT DB.
    """
    if not USE_DB or not SessionLocal:
        return
    try:
        from .sotdb.repository import SotDbRepository
        repo = SotDbRepository()

        project = load_project(project_id)
        state = project.get("state", {}) if project else {}
        all_devices: list = state.get("devices", [])
        master_devs = (state.get("graphsByCanvas") or {}).get("master", {}).get("devices", [])
        if master_devs and not all_devices:
            all_devices = master_devs

        with SessionLocal() as session:
            cables = repo.list_cables(session, project_id=project_id)
            updated = 0
            for cable in cables:
                a_id = cable.get("termination_a_id", 0)
                b_id = cable.get("termination_b_id", 0)
                needs_update = (a_id == 0 or b_id == 0)
                if not needs_update:
                    continue

                # Try to re-resolve from the cable description
                desc = cable.get("description") or ""
                parts = desc.split(" — ")
                updates = {}

                if a_id == 0 and len(parts) >= 1 and ">" in parts[0]:
                    dev_name, port_name = [s.strip() for s in parts[0].split(">", 1)]
                    resolved_type, resolved_id = _resolve_sot_port_by_name(
                        repo, session, dev_name, port_name
                    )
                    if resolved_id != 0:
                        updates["termination_a_type"] = resolved_type
                        updates["termination_a_id"] = resolved_id

                if b_id == 0 and len(parts) >= 2 and ">" in parts[1]:
                    dev_name, port_name = [s.strip() for s in parts[1].split(">", 1)]
                    resolved_type, resolved_id = _resolve_sot_port_by_name(
                        repo, session, dev_name, port_name
                    )
                    if resolved_id != 0:
                        updates["termination_b_type"] = resolved_type
                        updates["termination_b_id"] = resolved_id

                if updates:
                    repo.update_cable(session, cable["id"], **updates)
                    updated += 1

            if updated:
                session.commit()
                logger.info(
                    "Re-resolved %d cable(s) for project %s", updated, project_id
                )
    except Exception as exc:
        logger.warning("Failed to re-resolve cables: %s", exc)


def _resolve_sot_port_by_name(
    repo, session, device_name: str, port_name: str
) -> tuple:
    """Resolve a SoT-DB port by device name and port name.

    Returns (termination_type, port_id) or ("interface", 0) if unresolvable.
    """
    # Find the SoT device by name
    devices = repo.list_devices(session)
    sot_device = next(
        (d for d in devices if d.get("name") == device_name), None
    )
    if not sot_device:
        return ("interface", 0)

    dev_id = sot_device["id"]

    # Search interfaces
    try:
        interfaces = repo.list_interfaces(session, device_id=dev_id)
        for iface in interfaces:
            if iface.get("name") == port_name:
                return ("interface", iface["id"])
    except Exception:
        pass

    # Search rear ports
    try:
        rear_ports = repo.list_rear_ports(session, device_id=dev_id)
        for rp in rear_ports:
            if rp.get("name") == port_name:
                return ("rear_port", rp["id"])
    except Exception:
        pass

    # Search front ports
    try:
        front_ports = repo.list_front_ports(session, device_id=dev_id)
        for fp in front_ports:
            if fp.get("name") == port_name:
                return ("front_port", fp["id"])
    except Exception:
        pass

    return ("interface", 0)


def _delete_cable_from_sotdb(project_id: str, label: str):
    """Best-effort removal of a cable from SoT DB."""
    if not USE_DB or not SessionLocal:
        return
    try:
        from .sotdb.repository import SotDbRepository
        repo = SotDbRepository()
        with SessionLocal() as session:
            existing = repo.get_cable_by_label(session, label, project_id=project_id)
            if existing:
                repo.delete_cable(session, existing["id"])
                session.commit()
    except Exception as exc:
        logger.warning("Failed to delete cable from SoT DB: %s", exc)


# ---- Project endpoints ----


@router.get("", response_model=List[ProjectSummary])
def list_projects(
    include_details: bool = False,
    user: User = Depends(get_current_user),
):
    projects: List[ProjectSummary] = []
    for project in PROJECTS.values():
        if not _has_project_access(user, project, access="read"):
            continue

        owner_id = project.get("ownerId")
        shared = project.get("sharedWith") or []

        if include_details:
            state = project.get("state") or {}
            summary = {
                "deviceCount": len(state.get("devices") or []),
                "connectionCount": len(state.get("connections") or []),
            }
        else:
            summary = None

        projects.append(
            ProjectSummary(
                id=project["id"],
                name=project.get("name"),
                ownerId=owner_id,
                sharedWith=list(shared),
                createdAt=project.get("createdAt"),
                updatedAt=project.get("updatedAt"),
                stateSummary=summary,
                sourceOfTruth=project.get("sourceOfTruth", "netbox"),
            )
        )

    projects.sort(key=lambda x: x.updatedAt or "", reverse=True)
    return projects

@router.post("", response_model=ProjectDTO)
def create_project(body: ProjectCreate, user: User = Depends(get_current_user)):
    pid = str(uuid4())
    ts = _now_iso()
    project = {
        "id": pid,
        "name": body.name or "Untitled Project",
        "ownerId": user.id,
        "sharedWith": [],
        "createdAt": ts,
        "updatedAt": ts,
        "state": (body.state or ProjectState()).model_dump(),
        "version": 1,
        "sourceOfTruth": body.sourceOfTruth or "netbox",
        "sotdbSiteId": body.sotdbSiteId,
        "sotdbLocationIds": body.sotdbLocationIds,
    }
    # Persist the new project immediately and capture an initial history snapshot.
    save_project(project)
    _ensure_history_initialized(project)
    return project

@router.get("/{project_id}", response_model=ProjectDTO)
def get_project(
    project_id: str,
    include_details: bool = True,
    user: User = Depends(get_current_user),
):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")
    if include_details:
        return project

    slim = deepcopy(project)
    state = deepcopy(slim.get("state") or {})
    summary = {
        "deviceCount": len(state.get("devices") or []),
        "connectionCount": len(state.get("connections") or []),
    }
    state["devices"] = []
    state["connections"] = []
    slim["state"] = state
    slim["stateSummary"] = summary
    return slim


@router.get("/{project_id}/delta")
def get_project_delta(
    project_id: str,
    since_version: int = Query(..., ge=1, description="Client's current version"),
    user: User = Depends(get_current_user),
):
    """
    Return only changes since specified version for efficient sync.

    Returns:
    - 204 No Content: If client is already up to date
    - ProjectDelta with fullState: If client is too far behind (>100 versions)
    - ProjectDelta with changes: Granular delta for incremental sync

    This endpoint reduces network traffic by 85%+ compared to fetching full state.
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    current_version = int(project.get("version", 1))

    # Client is up to date - return 204 No Content
    if since_version >= current_version:
        return JSONResponse(status_code=204, content=None)

    # Client too far behind (>100 versions) - send full state
    version_gap = current_version - since_version
    if version_gap > 100:
        logger.info(
            "Delta sync: client %d versions behind (project %s), sending full state",
            version_gap,
            project_id,
        )
        return ProjectDelta(
            version=current_version,
            fullState=project.get("state"),
            changes=None,
        )

    # Load history and compute delta
    history_entries = _load_history_entries(project_id)

    if not history_entries:
        # No history available - send full state as delta
        logger.info(
            "Delta sync: no history for project %s, sending full state as delta",
            project_id,
        )
        return ProjectDelta(
            version=current_version,
            fullState=None,
            changes=_full_state_as_delta(project.get("state", {})),
        )

    # Try to compute delta from history
    changes = _compute_delta_from_history(history_entries, since_version, current_version)

    if changes is None:
        # Cannot find exact versions in history - send full state
        logger.info(
            "Delta sync: versions %d-%d not found in history for project %s, sending full state",
            since_version,
            current_version,
            project_id,
        )
        return ProjectDelta(
            version=current_version,
            fullState=project.get("state"),
            changes=None,
        )

    # If no changes detected but version increased, still send empty changes dict
    # to confirm version update
    logger.debug(
        "Delta sync: sending %d total changes for project %s (v%d -> v%d)",
        sum(len(v) for v in changes.values()),
        project_id,
        since_version,
        current_version,
    )

    return ProjectDelta(
        version=current_version,
        fullState=None,
        changes=changes if changes else {},
    )


def _bg_sync_devices(project_id: str, state: Dict[str, Any]) -> None:
    """Schedule device/port row sync to run in a background thread.

    This keeps the PATCH response fast while ensuring the denormalized
    device/port tables stay eventually consistent.
    """
    def _do_sync() -> None:
        try:
            with SessionLocal() as session:
                PROJECT_REPO.sync_devices_for_project(session, project_id, state)
            logger.debug("Background device sync completed for project %s", project_id)
        except Exception as exc:
            logger.warning("Background device sync failed for project %s: %s", project_id, exc)

    loop = asyncio.get_event_loop()
    loop.run_in_executor(None, _do_sync)


@router.patch("/{project_id}", response_model=ProjectDTO)
async def update_project(
    project_id: str,
    body: ProjectUpdate,
    user: User = Depends(get_current_user),
):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    changed = False
    state_changed = False
    is_partial_update = False

    if body.name is not None:
        project["name"] = body.name
        changed = True

    # Handle partial state updates (efficient delta sync)
    if body.partialState is not None:
        existing_state = project.get("state", {})
        project["state"] = _merge_partial_state(existing_state, body.partialState)
        changed = True
        state_changed = True
        is_partial_update = True
        # Log at INFO level to help diagnose collaboration sync issues
        merged_state = project["state"]
        gbc_master = (merged_state.get("graphsByCanvas") or {}).get("master") or {}
        logger.info(
            "Partial state merge for project %s: "
            "incoming devices=%d, flat-level devices=%d, graphsByCanvas.master devices=%d",
            project_id,
            len(body.partialState.devices or []),
            len(merged_state.get("devices", [])),
            len(gbc_master.get("devices", [])),
        )
        logger.debug(
            "Partial state update for project %s: devices=%s, connections=%s, deletedDevices=%s",
            project_id,
            len(body.partialState.devices or []),
            len(body.partialState.connections or []),
            len(body.partialState.deletedDeviceIds or []),
        )
    # Handle full state replacement (backward compatible)
    elif body.state is not None:
        project["state"] = body.state.model_dump()
        changed = True
        state_changed = True

    if changed:
        # For state-only saves (auto-save during collaboration), skip the
        # expensive per-device/port DB sync and history snapshot to keep the
        # critical path fast.  Device rows are synced in the background.
        is_state_only = state_changed and body.name is None

        # Diagnostic: capture device positions BEFORE save (which may do a
        # DB round-trip and replace project["state"] via project.update(saved))
        _pre_save_positions = {
            d.get("id"): (d.get("x"), d.get("y"))
            for d in project.get("state", {}).get("devices", [])
            if d.get("id")
        } if state_changed else {}

        _commit_project_change(
            project,
            bump_version=True,
            snapshot=not is_state_only,
            sync_devices=not is_state_only,
        )

        # Diagnostic: check if DB round-trip changed any device positions
        if state_changed and _pre_save_positions:
            _post_save_positions = {
                d.get("id"): (d.get("x"), d.get("y"))
                for d in project.get("state", {}).get("devices", [])
                if d.get("id")
            }
            _diffs = [
                (did, _pre_save_positions.get(did), _post_save_positions.get(did))
                for did in _pre_save_positions
                if _pre_save_positions.get(did) != _post_save_positions.get(did)
            ]
            if _diffs:
                logger.warning(
                    "DEVICE POSITION DRIFT after save for project %s: %s",
                    project_id, _diffs,
                )
            else:
                logger.info(
                    "Device positions stable after save for project %s (version %s, %d devices)",
                    project_id, project.get("version"), len(_post_save_positions),
                )

        # Broadcast state sync to other connected clients (cross-tab sync)
        if state_changed:
            # Diagnostic: log device positions being broadcast
            _broadcast_state = project["state"]
            _gbc_devs = ((_broadcast_state.get("graphsByCanvas") or {}).get("master") or {}).get("devices", [])
            _flat_devs = _broadcast_state.get("devices", [])
            _pos_summary = ", ".join(
                f"{d.get('id','?')[-6:]}:({d.get('x','?')},{d.get('y','?')})"
                for d in (_gbc_devs or _flat_devs)[:12]
            )
            logger.info(
                "Broadcasting state_sync for project %s v%s: devices=[%s]",
                project_id, project.get("version"), _pos_summary,
            )
            try:
                await ws_manager.broadcast_state_sync(
                    project_id=project_id,
                    state=project["state"],
                    new_version=project.get("version", 1),
                    user_id=user.id,
                )
            except Exception as e:
                logger.warning(f"Failed to broadcast state_sync via WebSocket: {e}")

            # Sync device/port rows in the background so they stay
            # eventually consistent without blocking the response.
            if is_state_only and USE_DB and PROJECT_REPO and SessionLocal:
                try:
                    _bg_sync_devices(project_id, project["state"])
                except Exception as e:
                    logger.debug(f"Background device sync scheduling failed: {e}")

    return project

@router.delete("/{project_id}")
def delete_project(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")
    delete_project_file(project_id)
    return {"ok": True}


@router.post("/{project_id}/share", response_model=ProjectDTO)
def share_project(project_id: str, body: ShareIn, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")

    if not (user.is_admin or project.get("ownerId") == user.id):
        raise HTTPException(status_code=403, detail="Only the owner or an admin may share the project")

    sharees = sorted({uid for uid in body.userIds if isinstance(uid, str) and uid})
    owner_id = project.get("ownerId")
    if owner_id:
        sharees = [uid for uid in sharees if uid != owner_id]

    project["sharedWith"] = sharees
    _commit_project_change(project, bump_version=False, snapshot=False)
    return project


@router.post("/{project_id}/presence", response_model=List[PresenceEntry])
def heartbeat_presence(project_id: str, user: User = Depends(get_current_user)):
    """Heartbeat presence and return current presence list (combines POST+GET into one call)."""
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")
    _touch_presence(project_id, user)
    # Return presence list to eliminate need for separate GET call
    if USE_DB and PRESENCE_REPO and SessionLocal:
        cutoff_dt = datetime.now(timezone.utc) - PRESENCE_TTL
        with SessionLocal() as session:
            entries = PRESENCE_REPO.list_recent(session, project_id, cutoff_dt)
        return [PresenceEntry(**entry) for entry in entries]
    bucket = PROJECT_PRESENCE.get(project_id) or {}
    return [PresenceEntry(userId=uid, lastSeen=ts) for uid, ts in bucket.items()]


@router.get("/{project_id}/presence", response_model=List[PresenceEntry])
def get_presence(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")
    _touch_presence(project_id, user)
    if USE_DB and PRESENCE_REPO and SessionLocal:
        cutoff_dt = datetime.now(timezone.utc) - PRESENCE_TTL
        with SessionLocal() as session:
            entries = PRESENCE_REPO.list_recent(session, project_id, cutoff_dt)
        return [PresenceEntry(**entry) for entry in entries]

    bucket = PROJECT_PRESENCE.get(project_id) or {}
    return [PresenceEntry(userId=uid, lastSeen=ts) for uid, ts in bucket.items()]

# Export: return JSON (or downloadable response if you later add ?download=1)
@router.get("/{project_id}/export", response_model=ProjectDTO)
def export_project(
    project_id: str,
    download: bool = False,
    user: User = Depends(get_current_user),
):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    if download:
        safe = (project.get("name") or "Leonardo_Project").replace(" ", "_")
        return JSONResponse(
            content=project,
            headers={"Content-Disposition": f'attachment; filename="{safe}.json"'},
        )
    return project

# Import: accept either full Project JSON or a plain State JSON
@router.post("/import", response_model=ProjectDTO)
def import_project(payload: dict, user: User = Depends(get_current_user)):
    """
    Be generous with input:
      - If the file looks like { name?, state: { devices, connections, policy, ... } }, use it.
      - If the file looks like { devices, connections, policy, ... } (no wrapper), use it as state.
      - Ignore incoming id/owner/timestamps; always mint a new id and set owner to caller.
    """
    name = payload.get("name") if isinstance(payload.get("name"), str) else None

    if isinstance(payload.get("state"), dict):
        state_dict = payload["state"]
    else:
        # maybe the whole payload *is* the state
        state_dict = {
            k: payload.get(k)
            for k in (
                "devices",
                "connections",
                "policy",
                "cables",
                "labelCounters",
                "labelPrefixMap",
                "routes",
                "routeStyle",
            )
        }

    try:
        state = ProjectState(**(state_dict or {}))
    except Exception:
        raise HTTPException(
            400,
            "Invalid project file. Expected {name?, state{...}} or a plain state object.",
        )

    new_id = str(uuid4())
    ts = _now_iso()
    new_proj = {
        "id": new_id,
        "name": name or "Imported Project",
        "ownerId": user.id,
        "sharedWith": [],
        "createdAt": ts,
        "updatedAt": ts,
        "state": state.model_dump(),
        "version": 1,
    }
    save_project(new_proj)
    _ensure_history_initialized(new_proj)
    return new_proj

# ---- Labeling endpoints ----

@router.get("/{project_id}/labels/preview")
def preview_next_label(project_id: str, prefix: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")
    pfx = (prefix or "").upper()
    used = _all_used_labels(project)
    counters = project["state"].setdefault("labelCounters", {})
    nxt = int(counters.get(pfx, 0)) + 1
    label = f"{pfx}{nxt:04d}"
    while label in used:
        nxt += 1
        label = f"{pfx}{nxt:04d}"
    return {"label": label, "number": nxt}

@router.get("/{project_id}/cables", response_model=List[CableRecord])
def list_cables(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")
    return [CableRecord(**c) for c in project["state"].get("cables", [])]

@router.post("/{project_id}/cables", response_model=CableRecord)
def create_cable(project_id: str, body: CableCreate, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    # decide prefix from type map or explicit override
    prefix = _type_to_prefix(project, body.connectionType, body.prefix).upper()

    # allocate/validate label
    if body.customLabel:
        custom = body.customLabel.upper()
        pfx, num = _parse_manual_label(custom)
        # if custom uses another prefix, allow it and adopt that prefix
        if pfx != prefix:
            prefix = pfx
        _ensure_unique_label(project, custom)
        _bump_counter_for_label(project, prefix, num)
        label, number = custom, num
    else:
        label, number = _next_label(project, prefix)

    record = {
        "label": label,
        "prefix": prefix,
        "number": number,
        "connectionType": (body.connectionType or "").upper(),
        "a": body.a.model_dump(),
        "b": body.b.model_dump(),
        "notes": body.notes,
        "createdAt": _now_iso(),
    }

    state = project["state"]
    state.setdefault("cables", []).append(record)
    _commit_project_change(project, bump_version=True, snapshot=True)
    result = CableRecord(**record)
    _sync_cables_to_sotdb(project_id, [result])
    return result

@router.patch("/{project_id}/cables/{label}", response_model=CableRecord)
def rename_cable(project_id: str, label: str, body: CableRename, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    cables = project["state"].get("cables", [])
    idx = next((i for i, c in enumerate(cables) if c["label"].upper() == (label or "").upper()), -1)
    if idx < 0:
        raise HTTPException(404, f"Cable {label} not found")

    new_label = (body.newLabel or "").upper()
    new_prefix, new_num = _parse_manual_label(new_label)
    if new_label != (label or "").upper():
        _ensure_unique_label(project, new_label)

    rec = dict(cables[idx])
    rec["label"] = new_label
    rec["prefix"] = new_prefix
    rec["number"] = new_num
    if body.notes is not None:
        rec["notes"] = body.notes

    _bump_counter_for_label(project, new_prefix, new_num)
    cables[idx] = rec
    _commit_project_change(project, bump_version=True, snapshot=True)
    return CableRecord(**rec)


@router.delete("/{project_id}/cables/{label}", status_code=200)
def delete_cable(project_id: str, label: str, user: User = Depends(get_current_user)):
    """Delete a cable record by label. Also removes from SoT DB if present.

    The label counter is NOT decremented — the label becomes free to re-use
    only because _next_label / _all_used_labels no longer sees it.
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    cables = project["state"].get("cables", [])
    upper = (label or "").upper()
    idx = next((i for i, c in enumerate(cables) if c["label"].upper() == upper), -1)
    if idx < 0:
        raise HTTPException(404, f"Cable {label} not found")

    removed = cables.pop(idx)
    _commit_project_change(project, bump_version=True, snapshot=True)

    # Also remove from SoT DB
    _delete_cable_from_sotdb(project_id, upper)

    return {"deleted": removed["label"]}


class BulkCableDeleteRequest(BaseModel):
    labels: List[str]


@router.post("/{project_id}/cables/bulk-delete", status_code=200)
def bulk_delete_cables(
    project_id: str,
    body: BulkCableDeleteRequest,
    user: User = Depends(get_current_user),
):
    """Delete multiple cable records by label. Also removes from SoT DB."""
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    cables = project["state"].get("cables", [])
    labels_upper = {l.upper() for l in body.labels}
    removed = [c["label"] for c in cables if c["label"].upper() in labels_upper]
    project["state"]["cables"] = [c for c in cables if c["label"].upper() not in labels_upper]

    if removed:
        _commit_project_change(project, bump_version=True, snapshot=True)
        for lbl in removed:
            _delete_cable_from_sotdb(project_id, lbl)

    return {"deleted": removed}


class BulkCableItem(BaseModel):
    connectionType: str
    a: PortEndpoint
    b: PortEndpoint
    label: Optional[str] = None
    prefix: Optional[str] = None
    notes: Optional[str] = None


class BulkCableRequest(BaseModel):
    cables: List[BulkCableItem]


@router.post("/{project_id}/cables/bulk", response_model=List[CableRecord])
def bulk_register_cables(
    project_id: str,
    body: BulkCableRequest,
    user: User = Depends(get_current_user),
):
    """Register multiple cables at once (e.g. after VertexConnect).

    Idempotent: labels that already exist in cables[] are returned as-is.
    Labels that exist only as connection labels (but not yet in cables[])
    are registered without collision.
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    # Pre-compute the full used-labels set so we can detect collisions
    used = _all_used_labels(project)

    results = []
    for item in body.cables:
        prefix = _type_to_prefix(project, item.connectionType, item.prefix).upper()

        if item.label:
            label_upper = item.label.upper()
            # Skip if this label already exists as a cable record (idempotent)
            existing_cable = next(
                (c for c in project["state"].get("cables", [])
                 if c["label"] == label_upper),
                None,
            )
            if existing_cable:
                results.append(CableRecord(**existing_cable))
                continue

            # Label exists as a connection label but NOT yet as a cable record
            # -> we register it (the connection already has this label, we just
            #    need the cable record to track it).
            pfx, num = _parse_manual_label(label_upper)
            _bump_counter_for_label(project, pfx, num)
            label, number = label_upper, num
            prefix = pfx
            # Add to the local used set so subsequent items in this batch
            # won't collide.
            used.add(label_upper)
        else:
            # Auto-generate, skipping any already used labels
            label, number = _next_label(project, prefix)
            used.add(label)

        record = {
            "label": label,
            "prefix": prefix,
            "number": number,
            "connectionType": (item.connectionType or "").upper(),
            "a": item.a.model_dump(),
            "b": item.b.model_dump(),
            "notes": item.notes,
            "createdAt": _now_iso(),
        }
        project["state"].setdefault("cables", []).append(record)
        results.append(CableRecord(**record))

    if results:
        _commit_project_change(project, bump_version=True, snapshot=True)
        # Sync to SoT DB
        _sync_cables_to_sotdb(project_id, results)
    return results


@router.get("/{project_id}/history")
def get_project_history(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    history = PROJECT_HISTORY.get(project_id)
    if not history:
        _ensure_history_initialized(project)
        history = PROJECT_HISTORY.get(project_id, {"entries": [], "index": -1})

    entries = history.get("entries", [])
    current_index = history.get("index", len(entries) - 1)
    response: List[Dict[str, Any]] = []
    for idx, entry in enumerate(entries):
        response.append(
            {
                "version": entry.get("version"),
                "timestamp": entry.get("timestamp"),
                "name": entry.get("name"),
                "isCurrent": idx == current_index,
            }
        )
    return response


@router.post("/{project_id}/history/undo", response_model=ProjectDTO)
def undo_project_history(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    history = PROJECT_HISTORY.get(project_id)
    if not history:
        _ensure_history_initialized(project)
        history = PROJECT_HISTORY.get(project_id)

    entries = (history or {}).get("entries", [])
    if not entries:
        raise HTTPException(400, "No undo history available")

    index = history.get("index", len(entries) - 1) if history else -1
    if index <= 0:
        raise HTTPException(400, "No undo history available")

    target_index = index - 1
    entry = entries[target_index]
    _apply_history_entry(project, entry)
    history["index"] = target_index
    _commit_project_change(project, bump_version=False, snapshot=False)
    return project


@router.post("/{project_id}/history/redo", response_model=ProjectDTO)
def redo_project_history(project_id: str, user: User = Depends(get_current_user)):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    history = PROJECT_HISTORY.get(project_id)
    if not history:
        _ensure_history_initialized(project)
        history = PROJECT_HISTORY.get(project_id)

    entries = (history or {}).get("entries", [])
    if not entries:
        raise HTTPException(400, "No redo history available")

    index = history.get("index", len(entries) - 1) if history else -1
    if index >= len(entries) - 1:
        raise HTTPException(400, "No redo history available")

    target_index = index + 1
    entry = entries[target_index]
    _apply_history_entry(project, entry)
    history["index"] = target_index
    _commit_project_change(project, bump_version=False, snapshot=False)
    return project


# ---- Network Config endpoints ----

class NetworkConfigState(BaseModel):
    """Network Switch configurator state - persisted per project."""
    version: str = "1.0.0"
    lastSaved: Optional[int] = None
    vlans: List[Dict[str, Any]] = Field(default_factory=list)
    switches: Dict[str, Any] = Field(default_factory=dict)
    networkSwitchIds: List[str] = Field(default_factory=list)
    deviceNetworkConfigs: Dict[str, Any] = Field(default_factory=dict)
    ipAddresses: List[Dict[str, Any]] = Field(default_factory=list)
    prefixes: List[Dict[str, Any]] = Field(default_factory=list)
    aggregates: List[Dict[str, Any]] = Field(default_factory=list)
    asns: List[Dict[str, Any]] = Field(default_factory=list)
    vrfs: List[Dict[str, Any]] = Field(default_factory=list)


# In-memory cache for network configs (backed by project state)
NETWORK_CONFIGS: Dict[str, Dict[str, Any]] = {}


def _network_config_file(project_id: str) -> Path:
    return PROJECTS_DIR / f"{project_id}.network-config.json"


def _load_network_config(project_id: str) -> Optional[Dict[str, Any]]:
    """Load network config from cache or disk."""
    if project_id in NETWORK_CONFIGS:
        return NETWORK_CONFIGS[project_id]

    path = _network_config_file(project_id)
    if not path.exists():
        return None

    try:
        with path.open("r", encoding="utf-8") as fh:
            config = json.load(fh)
        NETWORK_CONFIGS[project_id] = config
        return config
    except Exception as exc:
        logger.error("Failed to read network config for %s: %s", project_id, exc)
        return None


def _save_network_config(project_id: str, config: Dict[str, Any]) -> None:
    """Save network config to disk and cache."""
    _ensure_storage_dirs()
    path = _network_config_file(project_id)
    lock = _get_project_lock(f"netconfig:{project_id}")

    with lock:
        try:
            with path.open("w", encoding="utf-8") as fh:
                json.dump(config, fh, indent=2)
        except Exception as exc:
            logger.error("Failed to write network config for %s: %s", project_id, exc)
            raise HTTPException(status_code=500, detail="Unable to save network config")

    NETWORK_CONFIGS[project_id] = config


@router.get("/{project_id}/network-config")
def get_network_config(project_id: str, user: User = Depends(get_current_user)):
    """Get the network config for a project."""
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    config = _load_network_config(project_id)
    if not config:
        # Return empty default config
        return {
            "version": "1.0.0",
            "lastSaved": None,
            "vlans": [],
            "switches": {},
            "networkSwitchIds": [],
            "deviceNetworkConfigs": {},
            "ipAddresses": [],
            "prefixes": [],
            "aggregates": [],
            "asns": [],
            "vrfs": [],
        }
    return config


@router.put("/{project_id}/network-config")
def save_network_config(
    project_id: str,
    body: NetworkConfigState,
    user: User = Depends(get_current_user),
):
    """Save/update the network config for a project."""
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    config = body.model_dump()
    config["lastSaved"] = int(datetime.now(timezone.utc).timestamp() * 1000)
    _save_network_config(project_id, config)

    logger.info(
        "Saved network config for project %s: %d VLANs, %d switches",
        project_id,
        len(config.get("vlans", [])),
        len(config.get("switches", {})),
    )

    return config


# ---- Phase 2: Operational Transform Endpoints ----


@router.post("/{project_id}/operations", response_model=OperationResult)
async def apply_operations(
    project_id: str,
    batch: OperationBatch,
    user: User = Depends(get_current_user),
):
    """
    Apply a batch of operations to the project using Operational Transform (OT).

    This endpoint enables true concurrent editing by:
    1. Accepting discrete operations (device.move, device.add, etc.)
    2. Transforming client operations against concurrent server operations
    3. Applying valid operations and reporting conflicts
    4. Broadcasting applied operations to WebSocket clients (Phase 3)
    5. Returning the new project version

    Unlike full-state PATCH which uses last-write-wins, this preserves
    independent concurrent edits from multiple users.
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    current_version = int(project.get("version", 1))
    applied: List[AppliedOperation] = []
    conflicts: List[OperationConflict] = []
    last_server_seq = 0
    # Track operations for WebSocket broadcast
    broadcast_ops: List[tuple[Dict[str, Any], int]] = []

    # Get operations that were applied after client's base version
    server_ops: List[Dict[str, Any]] = []
    if USE_DB and SessionLocal:
        with SessionLocal() as session:
            if batch.baseVersion < current_version:
                server_ops = get_operations_since_version(
                    session, project_id, batch.baseVersion
                )

    # Transform client operations if needed
    if server_ops:
        try:
            transformed_ops = transform_operations(batch.operations, server_ops)
        except OperationConflictError as e:
            # If entire batch conflicts, report it
            logger.warning(
                "Operation batch conflict for project %s: %s", project_id, str(e)
            )
            for op in batch.operations:
                conflicts.append(
                    OperationConflict(
                        clientSeq=op.clientSeq,
                        reason=str(e),
                        opType=op.opType,
                        targetId=op.targetId,
                    )
                )
            return OperationResult(
                serverSeq=get_last_server_seq(session, project_id) if USE_DB and SessionLocal else 0,
                appliedOps=applied,
                conflicts=conflicts,
                newVersion=current_version,
            )
    else:
        transformed_ops = batch.operations

    # Apply each operation
    state = deepcopy(project.get("state", {}))

    for op in transformed_ops:
        try:
            # Apply to state
            apply_operation_to_state(state, op)

            # Persist to database if enabled
            server_seq = 0
            if USE_DB and SessionLocal:
                with SessionLocal() as session:
                    server_seq = persist_operation(
                        session, project_id, user.id, op, batch.baseVersion
                    )
                    session.commit()
                    last_server_seq = max(last_server_seq, server_seq)

            applied.append(
                AppliedOperation(
                    clientSeq=op.clientSeq,
                    serverSeq=server_seq,
                    opType=op.opType,
                    targetId=op.targetId,
                )
            )

            # Track for WebSocket broadcast
            broadcast_ops.append((
                {
                    "opType": op.opType,
                    "targetId": op.targetId,
                    "payload": op.payload,
                    "canvas": op.canvas,
                },
                server_seq
            ))

            logger.debug(
                "Applied operation %s on %s for project %s",
                op.opType,
                op.targetId,
                project_id,
            )

        except OperationConflictError as e:
            conflicts.append(
                OperationConflict(
                    clientSeq=op.clientSeq,
                    reason=str(e),
                    opType=op.opType,
                    targetId=op.targetId,
                )
            )
            logger.warning(
                "Operation conflict for project %s: %s %s - %s",
                project_id,
                op.opType,
                op.targetId,
                str(e),
            )
        except Exception as e:
            conflicts.append(
                OperationConflict(
                    clientSeq=op.clientSeq,
                    reason=f"Internal error: {str(e)}",
                    opType=op.opType,
                    targetId=op.targetId,
                )
            )
            logger.error(
                "Error applying operation for project %s: %s", project_id, str(e)
            )

    # Only update project if we applied at least one operation
    if applied:
        project["state"] = state
        new_version = current_version + 1
        project["version"] = new_version
        _commit_project_change(project, bump_version=False, snapshot=True)

        # Phase 3: Broadcast applied operations to WebSocket clients
        for op_data, server_seq in broadcast_ops:
            try:
                await ws_manager.broadcast_operation(
                    project_id=project_id,
                    operation=op_data,
                    new_version=new_version,
                    user_id=user.id,
                    server_seq=server_seq,
                )
            except Exception as e:
                logger.warning(f"Failed to broadcast operation via WebSocket: {e}")
    else:
        new_version = current_version

    logger.info(
        "Operations batch for project %s: %d applied, %d conflicts (v%d -> v%d)",
        project_id,
        len(applied),
        len(conflicts),
        batch.baseVersion,
        new_version,
    )

    return OperationResult(
        serverSeq=last_server_seq,
        appliedOps=applied,
        conflicts=conflicts,
        newVersion=new_version,
    )


@router.get("/{project_id}/operations")
def get_project_operations(
    project_id: str,
    since_version: int = Query(0, ge=0, description="Get operations since this version"),
    user: User = Depends(get_current_user),
):
    """
    Get operations applied to a project since a specific version.

    Useful for clients that need to catch up on missed operations.
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    if not USE_DB or not SessionLocal:
        return {"operations": [], "currentVersion": project.get("version", 1)}

    with SessionLocal() as session:
        ops = get_operations_since_version(session, project_id, since_version)

    return {
        "operations": ops,
        "currentVersion": project.get("version", 1),
    }


# ---- Phase 3: WebSocket Real-Time Sync Endpoint ----


@router.websocket("/{project_id}/ws")
async def project_websocket(
    websocket: WebSocket,
    project_id: str,
    user_id: str = Query(None, description="User ID for authentication"),
):
    """
    WebSocket endpoint for real-time project updates.

    Expected flow:
    1. Client connects with user_id query parameter
    2. Server accepts connection, then validates user
    3. If validation fails, sends error message and closes properly
    4. Client receives real-time updates:
       - operations from other users
       - presence changes (user_joined, user_left)
       - cursor positions
    5. Client can send:
       - ping (for heartbeat)
       - cursor (to broadcast cursor position)

    Message types from server:
    - connected: Initial connection confirmation
    - error: Validation or other error (followed by close)
    - operation: Remote operation applied to project
    - user_joined: Another user connected
    - user_left: Another user disconnected
    - cursor: Remote cursor position update
    - pong: Response to ping

    Message types from client:
    - ping: Heartbeat check
    - cursor: Local cursor position to broadcast
    """
    # IMPORTANT: Accept the WebSocket connection FIRST before any validation.
    # This ensures proper WebSocket protocol handling. Closing without accepting
    # causes abnormal closure (code 1006) instead of a proper close frame.
    await websocket.accept()

    # Validate user_id
    if not user_id:
        await websocket.send_json({
            "type": "error",
            "code": 4001,
            "message": "Missing user_id parameter",
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        await websocket.close(code=4001, reason="Missing user_id parameter")
        return

    user = get_user(user_id)
    if not user:
        await websocket.send_json({
            "type": "error",
            "code": 4001,
            "message": "Invalid user",
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        await websocket.close(code=4001, reason="Invalid user")
        return

    # Check project exists and user has access
    project = load_project(project_id)
    if not project:
        await websocket.send_json({
            "type": "error",
            "code": 4004,
            "message": "Project not found",
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        await websocket.close(code=4004, reason="Project not found")
        return

    if not _has_project_access(user, project, "read"):
        await websocket.send_json({
            "type": "error",
            "code": 4003,
            "message": "Access denied",
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        await websocket.close(code=4003, reason="Access denied")
        return

    # Register connection (note: websocket is already accepted, so ws_manager.connect
    # should skip the accept() call - we need to update the manager too)
    await ws_manager.connect_accepted(websocket, project_id, user.id)

    # Server mode: register project as having active clients (prevents eviction)
    from .mode import is_server_mode
    if is_server_mode():
        from .server_mode.state_cache import state_cache
        state_cache.register_project(project_id)

    try:
        while True:
            # Receive messages from client (heartbeat, cursor, etc.)
            try:
                message = await websocket.receive_json()
            except json.JSONDecodeError:
                logger.warning(f"Invalid JSON from WebSocket client {user.id}")
                continue

            msg_type = message.get("type")

            if msg_type == "ping":
                await websocket.send_json({
                    "type": "pong",
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })

            elif msg_type == "cursor":
                # Rate limit cursor updates (handled on client side, but enforce here)
                position = message.get("position")
                if position and isinstance(position, dict):
                    await ws_manager.broadcast_to_project(
                        project_id,
                        {
                            "type": "cursor",
                            "userId": user.id,
                            "position": position,
                            "timestamp": datetime.now(timezone.utc).isoformat()
                        },
                        exclude=websocket
                    )

            elif msg_type == "operation":
                # Transient operation relay: broadcast to other clients for
                # immediate visual feedback (not persisted, auto-save handles
                # persistence).  Used when OT queue is disabled.
                operation = message.get("operation")
                if isinstance(operation, dict):
                    await ws_manager.broadcast_to_project(
                        project_id,
                        {
                            "type": "operation",
                            "operation": {
                                **operation,
                                "serverSeq": 0,
                                "userId": user.id,
                                "timestamp": datetime.now(timezone.utc).isoformat(),
                            },
                            "newVersion": int(project.get("version", 1) or 1),
                        },
                        exclude=websocket,
                    )

            elif msg_type == "subscribe_cursors":
                # Client wants to receive cursor updates (opt-in for performance)
                logger.debug(f"User {user.id} subscribed to cursors in project {project_id}")

            elif msg_type == "command":
                # Server-authoritative mode: process commands through CommandRouter
                from .mode import is_server_mode
                if not is_server_mode():
                    await websocket.send_json({
                        "type": "command_result",
                        "status": "rejected",
                        "reason": "Commands only available in server mode",
                        "timestamp": datetime.now(timezone.utc).isoformat()
                    })
                else:
                    from .command_router import command_router
                    cmd_result = await command_router.handle_command(
                        command=message,
                        user_id=user.id,
                        project_id=project_id
                    )
                    # Send result back to the commanding client
                    await websocket.send_json({
                        "type": "command_result",
                        **cmd_result,
                        "timestamp": datetime.now(timezone.utc).isoformat()
                    })
                    # If command was accepted, push authoritative state to OTHER clients.
                    # The sender already has the correct state via optimistic local
                    # updates.  Echoing the push back to the sender caused canvas
                    # flickering: intermediate pushes from rapid sequential commands
                    # (e.g. multi-device drag) carried partially-updated state that
                    # briefly overwrote the sender's newer local positions.
                    if cmd_result.get("status") == "accepted":
                        from .server_mode.state_cache import state_cache as _push_sc
                        full_state = await _push_sc.get_state(project_id)
                        current_version = await _push_sc.get_version(project_id)
                        # Send version update to the sender (lightweight, no state)
                        await websocket.send_json({
                            "type": "server_state_push_ack",
                            "version": current_version,
                            "action": cmd_result.get("action"),
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
                        # Broadcast full state to other clients for collaboration
                        await ws_manager.broadcast_to_project(
                            project_id,
                            {
                                "type": "server_state_push",
                                "state": full_state,
                                "version": current_version,
                                "triggeredBy": user.id,
                                "action": cmd_result.get("action"),
                                "timestamp": datetime.now(timezone.utc).isoformat(),
                            },
                            exclude=websocket,
                        )

            else:
                logger.debug(f"Unknown WebSocket message type: {msg_type}")

    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected for user {user.id} in project {project_id}")
    except Exception as e:
        logger.error(f"WebSocket error for user {user.id} in project {project_id}: {e}")
    finally:
        await ws_manager.disconnect(websocket)
        # Server mode: unregister project if no other clients remain
        if is_server_mode():
            from .server_mode.state_cache import state_cache as _sc
            remaining = ws_manager.get_connection_count(project_id)
            if remaining == 0:
                _sc.unregister_project(project_id)


@router.get("/{project_id}/ws/status")
def get_websocket_status(
    project_id: str,
    user: User = Depends(get_current_user),
):
    """
    Get the current WebSocket connection status for a project.

    Returns:
    - connectionCount: Number of active WebSocket connections
    - connectedUsers: List of user IDs currently connected
    """
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "read")

    return {
        "connectionCount": ws_manager.get_connection_count(project_id),
        "connectedUsers": list(ws_manager.get_project_users(project_id)),
    }
