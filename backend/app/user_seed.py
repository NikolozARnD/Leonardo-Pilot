"""Utilities for seeding default users into the local store."""

from __future__ import annotations

from typing import Dict, List

from .users import User, hash_password, list_users, upsert_user


DEFAULT_USERS: List[Dict[str, str | bool]] = [
    {
        "id": "admin",
        "email": "admin@example.com",
        "password": "Admin123!",  # Intentionally short (<72 chars)
        "role": "admin",
        "is_admin": True,
    },
    {
        "id": "engineer",
        "email": "eng@example.com",
        "password": "Engineer123!",  # Intentionally short (<72 chars)
        "role": "engineer",
        "is_admin": False,
    },
    {
        "id": "guest",
        "email": "guest@example.com",
        "password": "Guest123!",  # Intentionally short (<72 chars)
        "role": "guest",
        "is_admin": False,
    },
]


def _should_seed(existing_users: List[User]) -> bool:
    if not existing_users:
        return True

    non_admin_users = [user for user in existing_users if user.id != "admin"]
    return len(non_admin_users) == 0


def seed_default_users() -> None:
    """
    If users.json is empty (or only contains the admin user),
    insert a few default users with bcrypt password hashes.
    Users:
      - id: "admin",    email: "admin@example.com",   password: "Admin123!",    role: "admin",    is_admin: True
      - id: "engineer", email: "eng@example.com",     password: "Engineer123!", role: "engineer", is_admin: False
      - id: "guest",    email: "guest@example.com",    password: "Guest123!",    role: "guest",    is_admin: False
    """

    existing_users = list_users()
    if not _should_seed(existing_users):
        return

    existing_map: Dict[str, User] = {user.id: user for user in existing_users}

    for default in DEFAULT_USERS:
        current = existing_map.get(default["id"])

        password_hash = (
            current.password_hash
            if current and current.password_hash
            else hash_password(default["password"])
        )

        user = User(
            id=default["id"],
            email=current.email if current else default["email"],
            name=current.name if current else None,
            is_admin=(current.is_admin if current else False) or bool(default["is_admin"]),
            role=current.role if current else default["role"],
            password_hash=password_hash,
        )

        upsert_user(user)
