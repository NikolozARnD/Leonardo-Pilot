"""FastAPI application entrypoint."""

from __future__ import annotations

import logging
import os
from pathlib import Path

import json

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse, Response
from jsonschema import Draft7Validator
from pydantic import BaseModel

from . import projects, users_api
from .bom import build_bom
from .device_registry import get_registry
from .generation_orchestrator import (
    GenerationRequest,
    GenerationResult,
    orchestrate_generation,
)
from .auth import get_current_user, require_admin
from .audit import list_audit
from .logging_utils import setup_logging
from .middleware import RequestIDMiddleware
from .netbox import NetBoxError, collect_netbox_diagnostics, router as netbox_router
from .layout_engine import compute_layout
from .analytics import analyze_graph
from backend.app.graph_engine import validate_graph
from .metrics import CONTENT_TYPE_LATEST, VALIDATION_ERRORS, get_metrics, observe_graph
from .observability import init_sentry
from .users import User
from .model_runner import hf_model_runner


setup_logging()
init_sentry()

app = FastAPI(title="Leonardo Backend")
app.add_middleware(RequestIDMiddleware)

logger = logging.getLogger("leonardo.main")

GRAPH_SCHEMA_PATH = Path(__file__).parent / "schema" / "graph_schema_v1.json"
with GRAPH_SCHEMA_PATH.open("r", encoding="utf-8") as fp:
    GRAPH_SCHEMA = json.load(fp)

GRAPH_SCHEMA_VALIDATOR = Draft7Validator(GRAPH_SCHEMA)

USE_HF_MODEL = os.getenv("USE_HF_MODEL", "1") != "0"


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
    observe_graph(graph_json)
    schema_errors = _validate_against_schema(graph_json)
    if schema_errors:
        VALIDATION_ERRORS.labels(type="schema").inc(len(schema_errors))
        return False, schema_errors

    ok, graph_errors = validate_graph(graph_json)
    if not ok:
        count = len(graph_errors or [])
        if count:
            VALIDATION_ERRORS.labels(type="graph").inc(count)
        return False, _wrap_graph_errors(graph_errors)

    return True, []

# --- Health ---
@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    data = get_metrics()
    return Response(content=data, media_type=CONTENT_TYPE_LATEST)

# --- Minimal catalog the UI expects ---
# Feel free to expand this later
@app.get("/api/catalog")
def get_catalog(limit: int = 100, offset: int = 0, role: str | None = None, include_ports: bool = True):
    registry = get_registry()
    device_types = registry.list_device_types(role=role)
    total = len(device_types)

    safe_offset = max(offset, 0)
    if limit is None or limit < 0:
        window = device_types[safe_offset:]
    else:
        window = device_types[safe_offset : safe_offset + limit]

    devices_payload = []
    for device in window:
        payload = device.model_dump()
        if not include_ports:
            payload["portCount"] = len(payload.get("ports", []) or [])
            payload["ports"] = []
        devices_payload.append(payload)

    return {
        "devices": devices_payload,
        "total": total,
        "limit": limit,
        "offset": safe_offset,
        "role": role,
    }

# --- Simple generate stub so the UI doesn't 404 ---
async def _default_model_runner(prompt: str) -> str:
    """Fallback model runner returning a minimal valid graph."""

    logger.debug("Default model runner invoked with prompt length %s", len(prompt))
    graph_json = {
        "devices": [],
        "connections": [],
        "policy": "mixed-allowed",
    }
    return json.dumps(graph_json)


@app.post("/api/generate", response_model=GenerationResult)
async def generate(body: GenerationRequest) -> GenerationResult:
    runner = hf_model_runner if USE_HF_MODEL else _default_model_runner
    result = await orchestrate_generation(body, runner, GRAPH_SCHEMA)
    return result


class GraphValidateIn(BaseModel):
    graph: dict


@app.post("/api/validate-graph")
def validate_graph_endpoint(body: GraphValidateIn):
    ok, errors = _validate_graph(body.graph)
    return {"ok": ok, "errors": errors}


class LayoutIn(BaseModel):
    graph: dict
    options: dict | None = None


@app.post("/api/layout")
def layout(body: LayoutIn):
    ok, errors = _validate_graph(body.graph)
    if not ok:
        return {"ok": False, "errors": errors}

    layout_result = compute_layout(body.graph, body.options)
    return {"ok": True, "layout": layout_result}


class AnalyticsIn(BaseModel):
    graph: dict


@app.post("/api/analytics")
def analytics(body: AnalyticsIn):
    ok, errors = _validate_graph(body.graph)
    if not ok:
        return {"ok": False, "errors": errors}

    analytics_result = analyze_graph(body.graph)
    return {"ok": True, "analytics": analytics_result.model_dump()}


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
app.include_router(users_api.router)
app.include_router(netbox_router)  # exposes /api/netbox/*


@app.get("/api/audit")
def get_audit_entries(
    limit: int = 100,
    user: User = Depends(get_current_user),
):
    require_admin(user)
    entries = list_audit(limit)
    return [entry.model_dump() for entry in entries]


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
