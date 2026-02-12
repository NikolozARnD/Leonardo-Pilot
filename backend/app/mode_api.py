"""REST endpoint exposing the current Leonardo operating mode."""

from __future__ import annotations

from fastapi import APIRouter

from .mode import get_mode

router = APIRouter()


@router.get("/api/mode")
def get_leonardo_mode():
    return {"mode": get_mode(), "version": "1.0"}
