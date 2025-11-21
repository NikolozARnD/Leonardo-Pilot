from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .auth import get_current_user, require_admin
from .users import User, get_user, list_users, upsert_user

router = APIRouter(prefix="/api/users", tags=["users"])


class UserRegister(BaseModel):
    id: str
    email: str
    name: str | None = None
    role: str | None = None


def _normalize(field: str | None) -> str:
    return (field or "").strip()


@router.post("/register", response_model=User)
def register_user(body: UserRegister):
    user_id = _normalize(body.id)
    email = _normalize(body.email)
    name = _normalize(body.name) or None

    if not user_id or " " in user_id or "@" in user_id:
        raise HTTPException(status_code=400, detail="Invalid user id")
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Invalid email address")

    existing = get_user(user_id)
    if existing:
        if user_id == "admin":
            raise HTTPException(status_code=403, detail="Admin user already exists")
        raise HTTPException(status_code=409, detail="User already exists")

    existing_users = list_users()

    normalized_role = _normalize(body.role).lower()
    role = normalized_role if normalized_role in ("engineer", "guest") else "engineer"

    is_admin = False
    if user_id == "admin":
        if existing_users:
            raise HTTPException(status_code=403, detail="Admin already provisioned")
        is_admin = True
        role = "admin"

    user = User(id=user_id, email=email, name=name, is_admin=is_admin, role=role)
    return upsert_user(user)


@router.get("/me", response_model=User)
def get_me(user: User = Depends(get_current_user)):
    return user


@router.get("", response_model=list[User])
def list_all_users(user: User = Depends(get_current_user)):
    require_admin(user)
    return list_users()
