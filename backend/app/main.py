"""FastAPI application entrypoint."""

from __future__ import annotations

import logging
from typing import List

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import projects
from .logging_utils import setup_logging
from .middleware import RequestIDMiddleware
from .netbox import NetBoxError, collect_netbox_diagnostics, router as netbox_router


setup_logging()

app = FastAPI(title="Leonardo Backend")
app.add_middleware(RequestIDMiddleware)

logger = logging.getLogger("leonardo.main")

# --- Health ---
@app.get("/api/health")
def health():
    return {"ok": True}

# --- Minimal catalog the UI expects ---
# Feel free to expand this later
@app.get("/api/catalog")
def get_catalog():
    return {
        "devices": [
            {"type": "camera"},
            {"type": "router"},
            {"type": "vision mixer"},
            {"type": "server"},
            {"type": "camera control unit"},
            {"type": "embeder"},
            {"type": "encoder"},
            {"type": "replay system"},
            {"type": "monitors"},
        ]
    }

# --- Simple generate stub so the UI doesn't 404 ---
class GenerateIn(BaseModel):
    prompt: str | None = None
    instruction: str | None = None

@app.post("/api/generate")
def generate(body: GenerateIn):
    text = body.instruction or body.prompt or ""
    # For now just echo; you can hook this to GenAI later
    return {"ok": True, "message": f"Generated for: {text}"}

# --- NetBox router we added earlier ---
app.include_router(projects.router)
app.include_router(netbox_router)  # exposes /api/netbox/*


@app.exception_handler(NetBoxError)
async def netbox_error_handler(request: Request, exc: NetBoxError):
    """Ensure NetBox errors are logged consistently before returning to caller."""

    context = {"event": "netbox_error", **exc.context, "status_code": exc.status_code}
    logging.getLogger("leonardo.netbox").error(exc.detail, extra=context)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.on_event("startup")
async def startup_diagnostics():  # pragma: no cover - startup hook
    diagnostics = collect_netbox_diagnostics()
    logger.info(
        "Startup diagnostics",
        extra={"event": "startup", **diagnostics},
    )
