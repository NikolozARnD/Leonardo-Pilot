"""Simple user storage and models for Leonardo backend."""

from __future__ import annotations

import os
from pathlib import Path
from threading import Lock
from typing import Dict, Iterable, List, Optional

import bcrypt
import json
from pydantic import BaseModel

# Use persistent storage directory (PROJECTS_DIR or configurable DATA_DIR)
# This ensures users persist across container restarts
_DATA_DIR_ENV = os.getenv("LEONARDO_DATA_DIR") or os.getenv("PROJECTS_DIR") or "/projects"
DATA_DIR = Path(_DATA_DIR_ENV).resolve()
USERS_FILE = DATA_DIR / "users.json"


class User(BaseModel):
    """Representation of an authenticated user."""

    id: str
    email: str
    name: str | None = None
    is_admin: bool = False
    role: str | None = None
    password_hash: str | None = None


_LOCK = Lock()
_USERS: Dict[str, User] = {}


def _ensure_data_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_users_from_disk() -> Dict[str, User]:
    _ensure_data_dir()
    if not USERS_FILE.exists():
        return {}
    try:
        with USERS_FILE.open("r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except Exception:
        return {}

    users: Dict[str, User] = {}
    records: Iterable[dict] = []
    if isinstance(payload, list):
        records = payload
    elif isinstance(payload, dict):
        records = payload.get("users") if isinstance(payload.get("users"), list) else []

    for raw in records:
        if not isinstance(raw, dict):
            continue

        # Backwards-compatibility: infer role when missing on disk
        if "role" not in raw:
            raw["role"] = "admin" if raw.get("is_admin") else "engineer"

        try:
            user = User(**raw)
        except Exception:
            continue
        users[user.id] = user
    return users


def _write_users_to_disk(users: Dict[str, User]) -> None:
    _ensure_data_dir()
    with USERS_FILE.open("w", encoding="utf-8") as handle:
        json.dump([user.model_dump() for user in users.values()], handle, indent=2)


def _ensure_cache() -> None:
    global _USERS
    if _USERS:
        return
    with _LOCK:
        if _USERS:
            return
        _USERS = _load_users_from_disk()


def hash_password(password: str) -> str:
    """Hash a password using the native bcrypt library."""
    password = (password or "").strip()
    if not password:
        raise ValueError("Password cannot be empty")

    pw_bytes = password.encode("utf-8")

    # bcrypt has a strict 72-byte limit
    if len(pw_bytes) > 72:
        pw_bytes = pw_bytes[:72]

    hashed = bcrypt.hashpw(pw_bytes, bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        pw_bytes = (password or "").encode("utf-8")
        if len(pw_bytes) > 72:
            pw_bytes = pw_bytes[:72]
        return bcrypt.checkpw(pw_bytes, password_hash.encode("utf-8"))
    except Exception:
        return False


def list_users() -> List[User]:
    _ensure_cache()
    with _LOCK:
        return [user.copy() for user in _USERS.values()]


def get_user(user_id: str) -> Optional[User]:
    if not user_id:
        return None
    _ensure_cache()
    with _LOCK:
        user = _USERS.get(user_id)
        if user:
            return user.copy()
        # User not in cache - try reloading from disk (handles multi-worker scenarios)
        fresh_users = _load_users_from_disk()
        if user_id in fresh_users:
            _USERS[user_id] = fresh_users[user_id]
            return fresh_users[user_id].copy()
        return None


def upsert_user(user: User) -> User:
    _ensure_cache()
    with _LOCK:
        _USERS[user.id] = user
        _write_users_to_disk(_USERS)
        return user.copy()


# Prime cache on import for availability during startup hooks.
_ensure_cache()
