# backend/app/projects.py
from __future__ import annotations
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

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .auth import get_current_user
from .config.projects_store import PROJECTS_DIR, ensure_projects_dir
from .users import User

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

LABEL_RE = re.compile(r"^[A-Z]{2,4}\d{4}$")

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

class ProjectCreate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None
    sourceOfTruth: Optional[str] = "netbox"  # "netbox" or "sotdb"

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


class ProjectSummary(BaseModel):
    id: str
    name: str | None = None
    ownerId: str | None = None
    sharedWith: List[str] = Field(default_factory=list)
    createdAt: str
    updatedAt: str
    stateSummary: dict | None = None
    sourceOfTruth: str | None = "netbox"  # "netbox" or "sotdb"

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None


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


def save_project(project: Dict[str, Any]) -> None:
    if USE_DB and PROJECT_REPO and SessionLocal:
        project = _normalize_project(project)
        try:
            with SessionLocal() as session:
                saved = PROJECT_REPO.upsert_project(session, project)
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
    history["index"] = len(entries) - 1
    _save_history_entries(project_id, entries)


def _commit_project_change(
    project: Dict[str, Any], *, bump_version: bool = True, snapshot: bool = True
) -> None:
    timestamp = _now_iso()
    if bump_version:
        project["version"] = int(project.get("version", 1)) + 1
    project["updatedAt"] = timestamp
    save_project(project)
    if snapshot:
        _append_history_snapshot(project, timestamp=timestamp)


def _apply_history_entry(project: Dict[str, Any], entry: Dict[str, Any]) -> None:
    project["name"] = entry.get("name")
    project["state"] = deepcopy(entry.get("state", {}))
    project["version"] = int(entry.get("version", project.get("version", 1)))


# Prime the in-memory caches from disk on import.
PROJECTS = load_all_projects()
for _project in list(PROJECTS.values()):
    _ensure_history_initialized(_project)


def _ensure_unique_label(project: Dict[str, Any], label: str):
    for c in project["state"].get("cables", []):
        if c["label"] == label:
            raise HTTPException(409, f"Label {label} already exists in this project")

def _bump_counter_for_label(project: Dict[str, Any], prefix: str, number: int):
    counters = project["state"].setdefault("labelCounters", {})
    current = int(counters.get(prefix, 0))
    if number > current:
        counters[prefix] = number

def _next_label(project: Dict[str, Any], prefix: str) -> tuple[str, int]:
    counters = project["state"].setdefault("labelCounters", {})
    nxt = int(counters.get(prefix, 0)) + 1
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
        raise HTTPException(400, "Invalid label format. Expect PREFIX + 4 digits, e.g. DV0001")
    i = 0
    while i < len(up) and up[i].isalpha():
        i += 1
    prefix, num = up[:i], int(up[i:])
    return prefix, num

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

@router.patch("/{project_id}", response_model=ProjectDTO)
def update_project(
    project_id: str,
    body: ProjectUpdate,
    user: User = Depends(get_current_user),
):
    project = load_project(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_project_access(user, project, "write")

    changed = False
    if body.name is not None:
        project["name"] = body.name
        changed = True
    if body.state is not None:
        project["state"] = body.state.model_dump()
        changed = True

    if changed:
        _commit_project_change(project, bump_version=True, snapshot=True)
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
    counters = project["state"].setdefault("labelCounters", {})
    nxt = int(counters.get(pfx, 0)) + 1
    return {"label": f"{pfx}{nxt:04d}", "number": nxt}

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
    return CableRecord(**record)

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
