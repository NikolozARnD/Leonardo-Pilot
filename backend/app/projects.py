# backend/app/projects.py
from __future__ import annotations
from fastapi import APIRouter, HTTPException, Header
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from typing import Dict, Optional, Any, List
from uuid import uuid4
from datetime import datetime, timezone
import re

router = APIRouter(prefix="/api/projects", tags=["projects"])

# Simple in-memory store (ephemeral).
PROJECTS: Dict[str, Dict[str, Any]] = {}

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

    # Cable labeling storage
    cables: List[CableRecord] = Field(default_factory=list)
    labelCounters: Dict[str, int] = Field(default_factory=dict)  # {"DV": 12, "IP": 3}
    labelPrefixMap: Dict[str, str] = Field(default_factory=lambda: DEFAULT_PREFIX_MAP.copy())

class ProjectCreate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None

class ProjectDTO(BaseModel):
    id: str
    name: Optional[str] = None
    ownerId: Optional[str] = None
    createdAt: str
    updatedAt: str
    state: ProjectState

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    state: Optional[ProjectState] = None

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

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

def _get_owner_id(x_user_id: Optional[str]) -> Optional[str]:
    return x_user_id

def _require_owner(project: Dict[str, Any], x_user_id: Optional[str]):
    owner = project.get("ownerId")
    if owner and owner != x_user_id:
        raise HTTPException(status_code=403, detail="Not your project")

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

@router.post("", response_model=ProjectDTO)
def create_project(body: ProjectCreate, x_user_id: Optional[str] = Header(default=None)):
    pid = str(uuid4())
    ts = _now_iso()
    project = {
        "id": pid,
        "name": body.name or "Untitled Project",
        "ownerId": _get_owner_id(x_user_id),
        "createdAt": ts,
        "updatedAt": ts,
        "state": (body.state or ProjectState()).model_dump(),
    }
    PROJECTS[pid] = project
    return project

@router.get("/{project_id}", response_model=ProjectDTO)
def get_project(project_id: str, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)
    return project

@router.patch("/{project_id}", response_model=ProjectDTO)
def update_project(
    project_id: str,
    body: ProjectUpdate,
    x_user_id: Optional[str] = Header(default=None),
):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)

    changed = False
    if body.name is not None:
        project["name"] = body.name
        changed = True
    if body.state is not None:
        project["state"] = body.state.model_dump()
        changed = True

    if changed:
        project["updatedAt"] = _now_iso()

    return project

@router.delete("/{project_id}")
def delete_project(project_id: str, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)
    PROJECTS.pop(project_id, None)
    return {"ok": True}

# Export: return JSON (or downloadable response if you later add ?download=1)
@router.get("/{project_id}/export", response_model=ProjectDTO)
def export_project(
    project_id: str,
    download: bool = False,
    x_user_id: Optional[str] = Header(default=None),
):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)

    if download:
        safe = (project.get("name") or "Leonardo_Project").replace(" ", "_")
        return JSONResponse(
            content=project,
            headers={"Content-Disposition": f'attachment; filename="{safe}.json"'},
        )
    return project

# Import: accept either full Project JSON or a plain State JSON
@router.post("/import", response_model=ProjectDTO)
def import_project(payload: dict, x_user_id: Optional[str] = Header(default=None)):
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
            for k in ("devices", "connections", "policy", "cables", "labelCounters", "labelPrefixMap")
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
        "ownerId": _get_owner_id(x_user_id),
        "createdAt": ts,
        "updatedAt": ts,
        "state": state.model_dump(),
    }
    PROJECTS[new_id] = new_proj
    return new_proj

# ---- Labeling endpoints ----

@router.get("/{project_id}/labels/preview")
def preview_next_label(project_id: str, prefix: str, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)
    pfx = (prefix or "").upper()
    counters = project["state"].setdefault("labelCounters", {})
    nxt = int(counters.get(pfx, 0)) + 1
    return {"label": f"{pfx}{nxt:04d}", "number": nxt}

@router.get("/{project_id}/cables", response_model=List[CableRecord])
def list_cables(project_id: str, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)
    return [CableRecord(**c) for c in project["state"].get("cables", [])]

@router.post("/{project_id}/cables", response_model=CableRecord)
def create_cable(project_id: str, body: CableCreate, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)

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
    project["updatedAt"] = _now_iso()
    return CableRecord(**record)

@router.patch("/{project_id}/cables/{label}", response_model=CableRecord)
def rename_cable(project_id: str, label: str, body: CableRename, x_user_id: Optional[str] = Header(default=None)):
    project = PROJECTS.get(project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    _require_owner(project, x_user_id)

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
    project["updatedAt"] = _now_iso()
    return CableRecord(**rec)
