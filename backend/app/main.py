"""FastAPI application entrypoint."""

from __future__ import annotations

import logging
from pathlib import Path

import json
import os

from . import projects, users_api
from .config.projects_store import ensure_projects_dir
from .config.config_store import ensure_config_dir
from .local_projects import router as local_projects_router

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse, Response
from jsonschema import Draft7Validator
from pydantic import BaseModel

from .auth import API_USER_HEADER, get_current_user, require_admin
from .audit import list_audit
from .bom import build_bom
from .device_registry import get_registry
from .generation_orchestrator import (
    GenerationRequest,
    GenerationResult,
    orchestrate_generation,
)
from .logging_utils import setup_logging
from .middleware import RequestIDMiddleware
from .model_runner import get_graph_model_runner, warmup_model
NETBOX_ENABLED = os.getenv("NETBOX_ENABLED", "true").lower() in ("1", "true", "yes", "on")

if NETBOX_ENABLED:
    try:
        from .netbox import NetBoxError, collect_netbox_diagnostics, router as netbox_router
    except Exception as _netbox_import_err:
        import logging as _log
        _log.getLogger("leonardo.main").warning(
            "NetBox module could not be imported; NetBox features disabled: %s", _netbox_import_err
        )
        NETBOX_ENABLED = False
        netbox_router = None  # type: ignore[assignment]
else:
    netbox_router = None  # type: ignore[assignment]

from .sotdb import router as sotdb_router
from .network_config import router as network_config_router
from .export_pdf import router as export_pdf_router
from .mode_api import router as mode_router
from .layout_engine import compute_layout
from .analytics import analyze_graph
from backend.app.graph_engine import validate_graph
from .metrics import CONTENT_TYPE_LATEST, VALIDATION_ERRORS, get_metrics, observe_graph
from .observability import init_sentry
from .users import User, get_user
from .websocket_manager import manager as ws_manager


setup_logging()
init_sentry()

app = FastAPI(title="Leonardo Backend")
app.add_middleware(RequestIDMiddleware)

logger = logging.getLogger("leonardo.main")


@app.on_event("startup")
async def seed_users_on_startup():
    from .user_seed import seed_default_users

    seed_default_users()


@app.on_event("startup")
async def ensure_projects_dir_on_startup():
    """Make sure the projects directory exists and is writable at boot."""

    ensure_projects_dir()


@app.on_event("startup")
async def ensure_config_dir_on_startup():
    """Make sure the config directory exists and is writable at boot."""

    ensure_config_dir()

GRAPH_SCHEMA_PATH = Path(__file__).parent / "schema" / "graph_schema_v1.json"
with GRAPH_SCHEMA_PATH.open("r", encoding="utf-8") as fp:
    GRAPH_SCHEMA = json.load(fp)

GRAPH_SCHEMA_VALIDATOR = Draft7Validator(GRAPH_SCHEMA)
_GRAPH_MODEL_RUNNER = get_graph_model_runner()
DEBUG_LLM_OUTPUT = os.getenv("LEONARDO_DEBUG_LLM_OUTPUT", "false").lower() in (
    "1",
    "true",
    "yes",
    "on",
)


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


def _get_request_user(request: Request) -> User | None:
    user_id = request.headers.get(API_USER_HEADER)
    if not user_id:
        return None
    return get_user(user_id)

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

@app.post("/api/generate", response_model=GenerationResult)
async def generate(body: GenerationRequest, request: Request) -> GenerationResult:
    result = await orchestrate_generation(body, _GRAPH_MODEL_RUNNER, GRAPH_SCHEMA)
    payload = result.model_dump(by_alias=True)
    if result.raw_output is None:
        payload.pop("rawModelOutput", None)
    return payload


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
app.include_router(local_projects_router)
app.include_router(users_api.router)
if NETBOX_ENABLED and netbox_router:
    app.include_router(netbox_router)  # exposes /api/netbox/*
app.include_router(sotdb_router)   # exposes /api/sotdb/*
app.include_router(network_config_router)  # exposes /api/generate-ansible, /api/validate-network-config
app.include_router(export_pdf_router)  # exposes /api/export/canvas-pdf
app.include_router(mode_router)  # exposes /api/mode


@app.get("/api/audit")
def get_audit_entries(
    limit: int = 100,
    user: User = Depends(get_current_user),
):
    require_admin(user)
    entries = list_audit(limit)
    return [entry.model_dump() for entry in entries]


if NETBOX_ENABLED:
    @app.exception_handler(NetBoxError)
    async def netbox_error_handler(request: Request, exc: NetBoxError):
        """Ensure NetBox errors are logged consistently before returning to caller."""

        context = {"event": "netbox_error", **exc.context, "status_code": exc.status_code}
        logging.getLogger("leonardo.netbox").error(exc.detail, extra=context)
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.on_event("startup")
async def startup_warmup_model() -> None:  # pragma: no cover - startup hook
    try:
        ensure_projects_dir()
        await warmup_model()
    except Exception:
        logger.exception(
            "Graph model warmup failed", extra={"event": "warmup_failed"}
        )


@app.on_event("startup")
async def startup_diagnostics():  # pragma: no cover - startup hook
    if NETBOX_ENABLED:
        diagnostics = collect_netbox_diagnostics()
        logger.info(
            "Startup diagnostics",
            extra={"event": "startup", **diagnostics},
        )
    else:
        logger.info(
            "Startup: NetBox disabled - running in standalone mode",
            extra={"event": "startup", "netbox_enabled": False},
        )


@app.on_event("startup")
async def startup_websocket_manager():  # pragma: no cover - startup hook
    """Initialize WebSocket manager for real-time collaboration (Phase 3)."""
    try:
        await ws_manager.initialize()
        logger.info("WebSocket manager initialized", extra={"event": "websocket_startup"})
    except Exception as e:
        logger.warning(
            f"WebSocket manager initialization failed (will run without real-time sync): {e}",
            extra={"event": "websocket_startup_failed"},
        )


@app.on_event("startup")
async def startup_state_cache():  # pragma: no cover - startup hook
    """Start server-mode state cache (Phase 3A)."""
    from .mode import is_server_mode
    if is_server_mode():
        from .server_mode.state_cache import state_cache
        await state_cache.start()


@app.on_event("shutdown")
async def shutdown_state_cache():  # pragma: no cover - shutdown hook
    """Flush and stop server-mode state cache (Phase 3A)."""
    from .mode import is_server_mode
    if is_server_mode():
        from .server_mode.state_cache import state_cache
        await state_cache.stop()


@app.on_event("shutdown")
async def shutdown_websocket_manager():  # pragma: no cover - shutdown hook
    """Shutdown WebSocket manager and close all connections."""
    try:
        await ws_manager.shutdown()
        logger.info("WebSocket manager shut down", extra={"event": "websocket_shutdown"})
    except Exception as e:
        logger.warning(
            f"Error during WebSocket manager shutdown: {e}",
            extra={"event": "websocket_shutdown_error"},
        )
