from __future__ import annotations

import json
import logging
import os
import re
import time
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException

from .config.projects_store import PROJECTS_DIR, ensure_projects_dir


logger = logging.getLogger("leonardo.local_projects")

router = APIRouter(prefix="/api/local-projects", tags=["local-projects"])

FILENAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sanitize_name(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", name.strip())
    cleaned = cleaned.strip("._") or "project"
    return cleaned


def _project_path(project_id: str) -> Path:
    if not FILENAME_RE.match(project_id):
        raise HTTPException(status_code=400, detail="Invalid project id")
    path = PROJECTS_DIR / f"{project_id}.leonardo.json"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Project not found")
    return path


def _atomic_write(path: Path, data: dict) -> None:
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    with tmp_path.open("w", encoding="utf-8") as fp:
        json.dump(data, fp, indent=2)
        fp.flush()
        os.fsync(fp.fileno())
    os.replace(tmp_path, path)


@contextmanager
def _project_lock(path: Path):
    lock_path = path.with_suffix(path.suffix + ".lock")
    for _ in range(50):
        try:
            fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.close(fd)
            break
        except FileExistsError:
            time.sleep(0.05)
    else:
        raise HTTPException(status_code=423, detail="Project is locked")

    try:
        yield
    finally:
        try:
            lock_path.unlink()
        except FileNotFoundError:
            pass


@dataclass
class LocalProjectSummary:
    id: str
    name: str
    filename: str
    updatedAt: str


def _project_skeleton(name: str, project_id: str) -> Dict[str, Any]:
    ts = _now_iso()
    return {
        "id": project_id,
        "name": name,
        "ownerId": None,
        "sharedWith": [],
        "createdAt": ts,
        "updatedAt": ts,
        "state": {
            "devices": [],
            "connections": [],
            "policy": "mixed-allowed",
            "routes": [],
            "routeStyle": {"width": 8, "color": "#94a3b8"},
            "deviceVertices": [],
            "cables": [],
            "labelCounters": {},
            "labelPrefixMap": {},
            "graphsByCanvas": None,
            "rackLayout": None,
            "ui": None,
        },
        "version": 1,
        "storage": "local",
    }


def _list_files() -> List[Path]:
    ensure_projects_dir()
    return sorted(PROJECTS_DIR.glob("*.leonardo.json"), key=lambda p: p.stat().st_mtime, reverse=True)


def _summaries() -> List[LocalProjectSummary]:
    rows: List[LocalProjectSummary] = []
    for path in _list_files():
        try:
            with path.open("r", encoding="utf-8") as fp:
                doc = json.load(fp)
            rows.append(
                LocalProjectSummary(
                    id=path.stem.replace(".leonardo", ""),
                    name=str(doc.get("name") or path.stem),
                    filename=path.name,
                    updatedAt=str(doc.get("updatedAt") or _now_iso()),
                )
            )
        except Exception as exc:  # pragma: no cover - defensive
            logger.error("Failed to read project %s: %s", path, exc)
    return rows


@router.get("")
def list_local_projects():
    return [s.__dict__ for s in _summaries()]


@router.get("/{project_id}")
def load_local_project(project_id: str):
    path = _project_path(project_id)
    with path.open("r", encoding="utf-8") as fp:
        doc = json.load(fp)
    doc["storage"] = "local"
    return doc


@router.post("")
def create_local_project(body: Dict[str, Any]):
    name = str(body.get("name") or "Untitled Project").strip() or "Untitled Project"
    base = _sanitize_name(name)
    candidate = base
    ensure_projects_dir()
    counter = 1
    while (PROJECTS_DIR / f"{candidate}.leonardo.json").exists():
        counter += 1
        candidate = f"{base}_{counter}"

    path = PROJECTS_DIR / f"{candidate}.leonardo.json"
    project = _project_skeleton(name, candidate)
    with _project_lock(path):
        _atomic_write(path, project)

    return {"id": candidate, "name": name, "filename": path.name, "updatedAt": project["updatedAt"], **project}


@router.put("/{project_id}")
def overwrite_local_project(project_id: str, body: Dict[str, Any]):
    path = _project_path(project_id)
    incoming_project: Optional[Dict[str, Any]] = body.get("project")
    name = body.get("name") or (incoming_project or {}).get("name")
    if incoming_project is None:
        raise HTTPException(status_code=400, detail="Missing project content")

    incoming_project["id"] = project_id
    incoming_project["name"] = name
    incoming_project["storage"] = "local"
    incoming_project["updatedAt"] = _now_iso()

    with _project_lock(path):
        _atomic_write(path, incoming_project)

    return {"id": project_id, "name": name, "filename": path.name, "updatedAt": incoming_project["updatedAt"], **incoming_project}


@router.post("/{project_id}/rename")
def rename_local_project(project_id: str, body: Dict[str, Any]):
    path = _project_path(project_id)
    new_name = str(body.get("name") or "").strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Name is required")

    new_id = _sanitize_name(new_name)
    target = PROJECTS_DIR / f"{new_id}.leonardo.json"
    if target.exists():
        raise HTTPException(status_code=409, detail="A project with that name already exists")

    with path.open("r", encoding="utf-8") as fp:
        doc = json.load(fp)

    doc["id"] = new_id
    doc["name"] = new_name
    doc["storage"] = "local"
    doc["updatedAt"] = _now_iso()

    with _project_lock(target):
        _atomic_write(target, doc)
        try:
            path.unlink()
        except FileNotFoundError:
            pass

    return {"id": new_id, "name": new_name, "filename": target.name, "updatedAt": doc["updatedAt"], **doc}

