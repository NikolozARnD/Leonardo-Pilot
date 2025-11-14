"""FastAPI application entrypoint."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from jsonschema import Draft7Validator
from pydantic import BaseModel

from . import projects
from .bom import build_bom
from .device_registry import get_registry
from .logging_utils import setup_logging
from .middleware import RequestIDMiddleware
from .netbox import NetBoxError, collect_netbox_diagnostics, router as netbox_router
from backend.app.graph_engine import validate_graph


setup_logging()

app = FastAPI(title="Leonardo Backend")
app.add_middleware(RequestIDMiddleware)

logger = logging.getLogger("leonardo.main")

GRAPH_SCHEMA_PATH = Path(__file__).parent / "schema" / "graph_schema_v1.json"
with GRAPH_SCHEMA_PATH.open("r", encoding="utf-8") as fp:
    GRAPH_SCHEMA = json.load(fp)

GRAPH_SCHEMA_VALIDATOR = Draft7Validator(GRAPH_SCHEMA)


def _format_error_path(path) -> str:
    segments = []
    for part in path:
        if isinstance(part, int):
            if segments:
                segments[-1] = f"{segments[-1]}[{part}]"
            else:
                segments.append(f"[{part}]")
        else:
            segments.append(str(part))

    result = ""
    for segment in segments:
        if segment.startswith("["):
            result += segment
        else:
            if result:
                result += "."
            result += segment
    return result


def _validate_against_schema(graph_json):
    schema_errors = []
    for error in sorted(
        GRAPH_SCHEMA_VALIDATOR.iter_errors(graph_json),
        key=lambda err: list(err.absolute_path),
    ):
        path = _format_error_path(error.absolute_path)
        path = f"graph.{path}" if path else "graph"
        schema_errors.append(
            {"code": "SCHEMA_ERROR", "message": error.message, "path": path}
        )
    return schema_errors


def _wrap_graph_errors(graph_errors):
    wrapped_errors = []
    for err in graph_errors:
        path = err.get("path", "graph")
        if path and not path.startswith("graph"):
            if path.startswith("["):
                path = f"graph{path}"
            else:
                path = f"graph.{path}"
        wrapped_errors.append(
            {
                "code": "GRAPH_ERROR",
                "message": f"{err['code']}: {err['message']}",
                "path": path,
            }
        )
    return wrapped_errors


def _validate_graph(graph_json):
    schema_errors = _validate_against_schema(graph_json)
    if schema_errors:
        return False, schema_errors

    ok, graph_errors = validate_graph(graph_json)
    if not ok:
        return False, _wrap_graph_errors(graph_errors)

    return True, []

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
    graph_json = {
        "devices": [],
        "connections": [],
        "policy": "mixed-allowed",
    }

    ok, errors = _validate_graph(graph_json)
    if not ok:
        return {"ok": False, "errors": errors}

    return {"ok": True, "message": f"Generated for: {text}", "graph": graph_json}


class GraphValidateIn(BaseModel):
    graph: dict


@app.post("/api/validate-graph")
def validate_graph_endpoint(body: GraphValidateIn):
    ok, errors = _validate_graph(body.graph)
    return {"ok": ok, "errors": errors}


@app.post("/api/bom")
async def bom_endpoint(body: GraphValidateIn):
    ok, errors = _validate_graph(body.graph)
    if not ok:
        return {"ok": False, "errors": errors}

    registry = get_registry()
    await registry.ensure_fresh()
    bom = build_bom(body.graph, registry)
    return {"ok": True, "bom": bom}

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
