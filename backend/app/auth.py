"""Authentication helpers for FastAPI endpoints."""

from __future__ import annotations

from fastapi import HTTPException, Request

from .users import User, get_user

API_USER_HEADER = "X-User-Id"


async def get_current_user(request: Request) -> User:
    """Retrieve the current user from request headers.

    The backend previously relied on the ``X-User-Id`` header being provided by the
    frontend. We now resolve that identifier to a known user object, returning a 401
    if the user cannot be resolved.
    """

    user_id = request.headers.get(API_USER_HEADER)
    if not user_id:
        raise HTTPException(status_code=401, detail="Missing authentication header")

    user = get_user(user_id)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid user or API key")

    return user


def require_admin(user: User) -> None:
    """Ensure the current user has administrative privileges."""

    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Admin required")
