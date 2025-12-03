"""Simple user storage and models for Leonardo backend."""

from __future__ import annotations

from pathlib import Path
from threading import Lock
from typing import Dict, Iterable, List, Optional

import json
from passlib.hash import bcrypt
from pydantic import BaseModel

DATA_DIR = Path(__file__).resolve().parent / "data"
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
    password = (password or "").strip()
    if not password:
        raise ValueError("Password cannot be empty")

    encoded_password = password.encode("utf-8")
    if len(encoded_password) > 72:
        password = encoded_password[:72].decode("utf-8", errors="ignore")

    return bcrypt.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        return bcrypt.verify(password or "", password_hash)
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
        return user.copy() if user else None


def upsert_user(user: User) -> User:
    _ensure_cache()
    with _LOCK:
        _USERS[user.id] = user
        _write_users_to_disk(_USERS)
        return user.copy()


# Prime cache on import for availability during startup hooks.
_ensure_cache()
