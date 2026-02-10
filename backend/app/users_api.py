from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .auth import get_current_user, require_admin
from .users import (
    User,
    get_user,
    hash_password,
    list_users,
    upsert_user,
    verify_password,
)

router = APIRouter(prefix="/api/users", tags=["users"])


class UserRegister(BaseModel):
    id: str
    email: str
    name: str | None = None
    role: str | None = None
    password: str


class UserLogin(BaseModel):
    id_or_email: str
    password: str


def _normalize(field: str | None) -> str:
    return (field or "").strip()


@router.post("/register", response_model=User)
def register_user(body: UserRegister):
    user_id = _normalize(body.id)
    email = _normalize(body.email)
    name = _normalize(body.name) or None
    password = _normalize(body.password)

    if not user_id or " " in user_id or "@" in user_id:
        raise HTTPException(status_code=400, detail="Invalid user id")
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Invalid email address")
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    existing = get_user(user_id)
    if existing:
        if user_id == "admin":
            raise HTTPException(status_code=403, detail="Admin user already exists")
        raise HTTPException(status_code=409, detail="User already exists")

    normalized_role = _normalize(body.role).lower()
    role = normalized_role if normalized_role in ("admin", "engineer", "guest") else "engineer"

    # Set is_admin flag based on role
    is_admin = (role == "admin")

    user = User(
        id=user_id,
        email=email,
        name=name,
        is_admin=is_admin,
        role=role,
        password_hash=hash_password(password),
    )
    return upsert_user(user)


@router.post("/login", response_model=User)
def login(body: UserLogin):
    identifier = _normalize(body.id_or_email)
    password = _normalize(body.password)
    if not identifier or not password:
        raise HTTPException(status_code=400, detail="Missing credentials")

    user = get_user(identifier)
    if user is None:
        for u in list_users():
            if u.email.lower() == identifier.lower():
                user = u
                break

    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    if not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid password")

    return user


@router.get("/me", response_model=User)
def get_me(user: User = Depends(get_current_user)):
    return user


@router.get("", response_model=list[User])
def list_all_users(user: User = Depends(get_current_user)):
    require_admin(user)
    return list_users()


class PublicUserInfo(BaseModel):
    id: str
    name: str | None = None


@router.get("/directory", response_model=list[PublicUserInfo])
def list_user_directory(user: User = Depends(get_current_user)):
    """Return minimal user info (id + name) for project folder display. Any authenticated user can call this."""
    return [PublicUserInfo(id=u.id, name=u.name) for u in list_users()]
