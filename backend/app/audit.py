"""Audit log utilities."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import List

from pydantic import BaseModel, Field

DATA_DIR = Path(__file__).resolve().parent / "data"
AUDIT_FILE = DATA_DIR / "audit.log"


class AuditEntry(BaseModel):
    id: str
    timestamp: str
    userId: str | None = None
    action: str
    projectId: str | None = None
    details: dict = Field(default_factory=dict)


_LOCK = Lock()


def _ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def write_audit(entry: AuditEntry) -> None:
    """Append an audit entry as JSONL."""

    _ensure_dirs()
    payload = json.dumps(entry.model_dump(), separators=(",", ":"))
    with _LOCK:
        with AUDIT_FILE.open("a", encoding="utf-8") as handle:
            handle.write(payload)
            handle.write("\n")


def list_audit(limit: int = 100) -> List[AuditEntry]:
    """Return the most recent ``limit`` audit entries (newest first)."""

    _ensure_dirs()
    if limit <= 0:
        return []

    with _LOCK:
        if not AUDIT_FILE.exists():
            return []
        lines = AUDIT_FILE.read_text(encoding="utf-8").splitlines()

    recent = lines[-limit:]
    entries: List[AuditEntry] = []
    for raw in reversed(recent):
        try:
            data = json.loads(raw)
            entries.append(AuditEntry(**data))
        except Exception:
            continue
    return entries


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
