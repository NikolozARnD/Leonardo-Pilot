"""Generation orchestrator responsible for guarded graph generation."""

from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, Iterable, Optional

from jsonschema import Draft7Validator
from pydantic import BaseModel, Field

from .graph_engine import validate_graph as engine_validate_graph
from .rule_based_generator import apply_rule_based_generation

try:  # Optional dependency during tests where NetBox is not configured
    from . import netbox
except Exception:  # pragma: no cover - defensive
    netbox = None  # type: ignore

logger = logging.getLogger("leonardo.generation_orchestrator")

USE_OPENAI_RUNNER = os.getenv("LEONARDO_USE_OPENAI_RUNNER", "true").lower() in (
    "1",
    "true",
    "yes",
    "on",
)
ROOT_PATH = Path(__file__).resolve().parents[1]
_OPENAI_RUNNER_PATH = ROOT_PATH / "openai_runner.py"
_LEGACY_RUNNER_PATH = ROOT_PATH / "Test.py"


class NetboxContext(BaseModel):
    """Optional NetBox metadata forwarded to the model."""

    useNetbox: bool = Field(default=False, alias="useNetbox")
    role: Optional[str] = None
    manufacturer: Optional[str] = None
    deviceType: Optional[str] = Field(default=None, alias="deviceType")
    deviceName: Optional[str] = Field(default=None, alias="deviceName")
    deviceId: Optional[int] = Field(default=None, alias="deviceId")
    ports: Optional[list[str]] = None

    model_config = {"populate_by_name": True}


class GenerationContext(BaseModel):
    """Optional context passed alongside a generation request."""

    projectId: Optional[str] = None
    currentGraph: Optional[dict] = None
    mode: Optional[str] = Field(default=None, description="initial | incremental")
    netboxContext: Optional[NetboxContext] = Field(default=None, alias="netboxContext")


class GenerationRequest(BaseModel):
    """High level request payload for graph generation."""

    instruction: str
    context: Optional[GenerationContext] = None


class GenerationError(BaseModel):
    """Structured error returned when generation fails."""

    code: str
    message: str
    path: Optional[str] = None


class GenerationResult(BaseModel):
    """Canonical response emitted by the orchestrator."""

    ok: bool
    graph: Optional[dict] = None
    partialGraph: Optional[dict] = None
    errors: list[GenerationError] = Field(default_factory=list)
    uiMessage: Optional[str] = None
    raw_output: Optional[str] = Field(default=None, alias="rawModelOutput", serialization_alias="rawModelOutput")

    model_config = {
        "populate_by_name": True,
    }


GraphRunner = Callable[[str], Awaitable[str]] | Callable[[str], str]

_GRAPH_SCHEMA_PATH = Path(__file__).parent / "schema" / "graph_schema_v1.json"
_GRAPH_SCHEMA: dict[str, Any] | None = None
_GRAPH_SCHEMA_VALIDATOR: Draft7Validator | None = None


def _load_graph_schema() -> dict[str, Any]:
    global _GRAPH_SCHEMA
    if _GRAPH_SCHEMA is None:
        with _GRAPH_SCHEMA_PATH.open("r", encoding="utf-8") as fp:
            _GRAPH_SCHEMA = json.load(fp)
    return _GRAPH_SCHEMA


def _get_schema_validator(schema: dict[str, Any]) -> Draft7Validator:
    global _GRAPH_SCHEMA_VALIDATOR
    if _GRAPH_SCHEMA_VALIDATOR is None:
        _GRAPH_SCHEMA_VALIDATOR = Draft7Validator(schema)
    return _GRAPH_SCHEMA_VALIDATOR


def _format_error_path(path: Iterable[Any]) -> str:
    parts: list[str] = []
    for item in path:
        if isinstance(item, int):
            if parts:
                parts[-1] = f"{parts[-1]}[{item}]"
            else:
                parts.append(f"[{item}]")
        else:
            parts.append(str(item))
    result = ""
    for part in parts:
        if part.startswith("["):
            result += part
        else:
            if result:
                result += "."
            result += part
    return result


def _summarize_current_graph(graph: dict[str, Any]) -> str:
    devices = graph.get("devices") or []
    connections = graph.get("connections") or []
    lines: list[str] = []
    lines.append(f"Existing graph has {len(devices)} devices and {len(connections)} connections.")
    if devices:
        lines.append("Devices and ports summary (id/name: role -> ports):")
        for device in devices[:15]:
            device_id = device.get("id", "unknown")
            name = device.get("name") or device.get("customName") or device_id
            role = device.get("role", "unknown")
            ports = device.get("ports") or []
            port_summary_parts: list[str] = []
            for port in ports[:8]:
                port_summary_parts.append(
                    f"{port.get('id', '?')}:{port.get('family', '?')}/{port.get('direction', '?')}#{port.get('index', '?')}"
                )
            port_summary = ", ".join(port_summary_parts)
            if len(ports) > 8:
                port_summary += ", ..."
            lines.append(
                f"- {device_id} / {name} ({role}) -> [{port_summary}]"
                if port_summary
                else f"- {device_id} / {name} ({role})"
            )
        if len(devices) > 15:
            lines.append("- ... (additional devices omitted for brevity)")
    if connections:
        sample = connections[:5]
        lines.append("Sample connections (fromDevice:fromPort -> toDevice:toPort):")
        for conn in sample:
            lines.append(
                f"- {conn.get('fromDevice')}:{conn.get('fromPort')} -> {conn.get('toDevice')}:{conn.get('toPort')}"
            )
        if len(connections) > 5:
            lines.append("- ... (additional connections omitted)")
    return "\n".join(lines)


def _summarize_netbox_context(context: dict[str, Any] | None) -> str | None:
    if not context:
        return None
    parts: list[str] = []
    for key in ("role", "manufacturer", "deviceType", "device_type", "deviceName", "device_name"):
        value = context.get(key)
        if value:
            parts.append(f"{key}={value}")
    ports = context.get("ports") or context.get("portHints")
    if ports:
        parts.append(f"ports={', '.join([str(p) for p in ports[:8]])}")
    return ", ".join(parts) if parts else None


async def _build_netbox_context(raw: NetboxContext | None) -> dict[str, Any] | None:
    if not raw or not raw.useNetbox:
        return None

    context: dict[str, Any] = {"useNetbox": True}
    for attr in ("role", "manufacturer", "deviceType", "deviceName", "deviceId"):
        value = getattr(raw, attr, None)
        if value:
            context[attr] = value

    if netbox is None:
        return context

    # Try to enrich from NetBox when a device or device type is specified
    try:
        device_key = raw.deviceName or (raw.deviceId and str(raw.deviceId))
        if device_key:
            detail = await netbox.device_with_ports(str(device_key))
            if isinstance(detail, dict):
                device_summary = detail.get("device") or {}
                context.setdefault("role", device_summary.get("role"))
                context.setdefault("deviceType", device_summary.get("device_type"))
                ports: list[str] = []
                for collection_key in ("rear_ports", "front_ports", "interfaces"):
                    for port in detail.get(collection_key) or []:
                        name = port.get("name") or port.get("label")
                        if name:
                            ports.append(name)
                if ports:
                    context.setdefault("ports", ports)
        elif raw.deviceType:
            device_types = await netbox.fetch_device_types(limit=20, model_ic=raw.deviceType)
            if device_types:
                dt = device_types[0]
                context.setdefault("deviceType", dt.get("model") or dt.get("slug"))
                manufacturer = (dt.get("manufacturer") or {}).get("name") if isinstance(dt, dict) else None
                if manufacturer:
                    context.setdefault("manufacturer", manufacturer)
    except Exception:  # pragma: no cover - defensive
        logger.debug("Failed to enrich NetBox context", exc_info=True)

    return context


def _command_grammar_text() -> str:
    return (
        "Interpret free-form broadcast design requests into concrete graph changes.\n"
        "Example intents and how to apply them:\n"
        "- 'add 3 cameras' => clone camera templates, give them unique ids, and keep existing devices untouched.\n"
        "- 'add router with 32 SDI inputs and 32 outputs' => pick the closest router template (e.g., sdi_router_32x32).\n"
        "- 'connect camera 1 SDI 3 to router input 5' => map the third SDI OUTPUT of the first camera-like device to router input 5.\n"
        "- 'connect all camera SDI outputs to router inputs' => connect each camera output in order to router inputs.\n"
        "Selecting devices: 'camera 1' means the first camera device in the graph (or one whose id/name matches). 'all cameras' applies to every device whose role is 'camera'.\n"
        "Selecting ports: 'SDI 3' refers to the SDI port with index 3 (e.g., 'SDI Out 3' or 'SDI In 3'). Use Input/Output directions correctly.\n"
        "Connections: create fromDevice/fromPort -> toDevice/toPort with family matching the ports (SDI, AUDIO, IP, CONTROL).\n"
        "Never delete existing devices or connections unless explicitly told to remove or clear them. When ambiguous, prefer fewer additions and keep the graph valid.\n"
    )


def build_system_prompt(
    req: GenerationRequest, graph_summary: str | None = None, netbox_summary: str | None = None
) -> str:
    """Construct the system prompt delivered to the model."""

    schema_description = (
        "You must output a JSON object with the keys 'devices', 'connections', and 'policy'.\n"
        "- devices: array of device objects. Each device has id (string, unique), role (string), and ports (array).\n"
        "  - ports: each port has id (string), family ('SDI' | 'IP' | 'AUDIO' | 'CONTROL'), direction ('Input' | 'Output'), and optional index (integer).\n"
        "- connections: array. Each connection has fromDevice, fromPort, toDevice, toPort, and optional family.\n"
        "- policy: one of 'mixed-allowed', 'video-only', or 'audio-only'.\n"
        "Return strictly valid JSON with double quotes, no trailing commas, and no explanatory text."
    )

    rules = (
        "Return the FULL updated graph, not a diff.\n"
        "Preserve existing devices and connections unless the instruction explicitly calls for removal.\n"
        "Use device templates from the device catalog when adding new gear (cameras, routers, switchers, UDX, gateways, etc.).\n"
        "Respect port families and directions: connect Outputs to Inputs with matching families (SDI/IP/AUDIO/CONTROL).\n"
        "Assign unique ids to newly created devices and leave existing ids/names unchanged.\n"
        "Broadcast defaults: routers are SDI (templates 8x8/16x16/32x32/64x64, default add router=16x16). Camera defaults: 6 SDI outputs (Out 1..6), 2 SDI inputs (In 1..2), ETH 1/ETH 2 IP ports.\n"
        "Device ids and labels: cam-001, rtr-001, mv-001, mon-001, etc.; display names Camera 1, Router 1, Multiviewer 1, Monitor 1. Keep existing ids stable.\n"
        "Routing grammar: map numeric ranges inclusively (1-4), handle 'all cameras' by iterating camera devices in order, skip out-of-range requests silently.\n"
        "Router SDI ports use short labels 'SDI 1..N' for inputs and outputs; do not delete or move existing devices; place new devices to the right of the layout."
    )

    lines = [
        "You are Leonardo's graph generation assistant with a broadcast engineering focus.",
        "Follow the schema requirements below and respond with valid JSON only.",
        schema_description,
        rules,
        _command_grammar_text(),
    ]

    context = req.context
    if context and context.currentGraph and context.mode == "incremental":
        lines.append(
            "You are modifying an existing graph. Apply the user instruction to the current graph and return the FULL updated graph."
        )
        lines.append(graph_summary or _summarize_current_graph(context.currentGraph))
        if context.projectId:
            lines.append(f"Project ID: {context.projectId}")
    else:
        lines.append("Create a new graph that satisfies the instruction. Return the full graph JSON.")
        if context and context.projectId:
            lines.append(f"Project ID: {context.projectId}")

    if graph_summary and (not context or not context.currentGraph):
        lines.append(graph_summary)

    if netbox_summary:
        lines.append(
            "NetBox context is available. Use provided role/manufacturer/model/device/ports when generating devices and port naming: "
            + netbox_summary
        )

    return "\n".join(lines)


_TRAILING_COMMA_PATTERN = re.compile(r",(\s*[}\]])")
_JSON_FENCE_PATTERN = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)


def _remove_trailing_commas(text: str) -> str:
    return _TRAILING_COMMA_PATTERN.sub(r"\1", text)


def extract_graph_json(raw: str) -> Dict[str, Any]:
    """
    Try to extract a JSON object from the raw model text and return it as a Python dict.
    Raises json.JSONDecodeError if we cannot get a valid JSON object after several attempts.
    """

    text = raw.strip()
    last_error: json.JSONDecodeError | None = None

    def _attempt_load(candidate: str) -> Optional[Dict[str, Any]]:
        nonlocal last_error
        try:
            return json.loads(candidate)
        except json.JSONDecodeError as exc:  # pragma: no cover - defensive
            last_error = exc
            return None

    candidates: list[str] = []

    fence_match = _JSON_FENCE_PATTERN.search(text)
    if fence_match:
        candidates.append(fence_match.group(1).strip())
    else:
        first_brace = text.find("{")
        last_brace = text.rfind("}")
        if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
            candidates.append(text[first_brace : last_brace + 1])
        elif text:
            candidates.append(text)

    for candidate in candidates:
        base_candidate = candidate.strip()
        parsed = _attempt_load(base_candidate)
        if parsed is not None:
            return parsed

        stripped_candidate = base_candidate.strip("`").strip()
        if stripped_candidate != base_candidate:
            parsed = _attempt_load(stripped_candidate)
            if parsed is not None:
                return parsed

        looks_jsonish = stripped_candidate.lstrip().startswith(("{", "["))
        has_double_quotes = bool(re.search(r'"[^"\\]*(?:\\.[^"\\]*)*"', stripped_candidate))
        if "'" in stripped_candidate and looks_jsonish and not has_double_quotes:
            single_to_double = stripped_candidate.replace("'", '"')
            parsed = _attempt_load(single_to_double)
            if parsed is not None:
                return parsed

            repaired_commas = _remove_trailing_commas(single_to_double)
            if repaired_commas != single_to_double:
                parsed = _attempt_load(repaired_commas)
                if parsed is not None:
                    return parsed

        repaired_commas = _remove_trailing_commas(stripped_candidate)
        if repaired_commas != stripped_candidate:
            parsed = _attempt_load(repaired_commas)
            if parsed is not None:
                return parsed

    if last_error is not None:
        raise last_error
    raise json.JSONDecodeError("No JSON object could be decoded", text, 0)


def _normalize_model_graph(raw: Any) -> Dict[str, Any]:
    """
    Take the raw JSON object returned by the model and coerce it into
    a Leonardo graph-like dict, filling in missing top-level keys
    when possible.

    This is deliberately conservative: it never deletes or mutates
    nested structures, only fills defaults for missing keys.
    """

    # If the model wrapped the graph in a top-level "graph" key, unwrap it.
    if isinstance(raw, dict) and "graph" in raw and not any(
        k in raw for k in ("devices", "connections", "policy")
    ):
        raw = raw["graph"]

    # If it's not a dict at this point, give up and let the caller handle the error.
    if not isinstance(raw, dict):
        return raw  # type: ignore[return-value]

    graph = dict(raw)  # shallow copy

    # Ensure required keys exist with safe defaults.
    graph.setdefault("devices", [])
    graph.setdefault("connections", [])
    graph.setdefault("policy", "mixed-allowed")

    # If the model accidentally used other names, try to map them.
    # For example, "nodes" -> "devices", "edges" -> "connections".
    if not graph.get("devices") and isinstance(raw.get("nodes"), list):
        graph["devices"] = raw["nodes"]
    if not graph.get("connections") and isinstance(raw.get("edges"), list):
        graph["connections"] = raw["edges"]

    return graph


def _infer_router_size_from_instruction(instruction: str) -> int | None:
    """Extract a router size (NxN) hint from the instruction text."""

    size_match = re.search(r"(\d+)\s*[x×]\s*(\d+)", instruction)
    if size_match:
        try:
            return int(size_match.group(1))
        except Exception:
            return None

    simple_match = re.search(r"router\s*(\d+)x", instruction)
    if simple_match:
        try:
            return int(simple_match.group(1))
        except Exception:
            return None

    return None


def _router_ports(size: int = 16) -> list[dict[str, Any]]:
    """Generate a symmetric SDI router with unique input/output port IDs.

    We must not reuse the same id for an input and an output, otherwise
    the graph validator will fail on the "no duplicated port IDs per device" rule.
    """
    ports: list[dict[str, Any]] = []
    for idx in range(1, size + 1):
        ports.append(
            {
                "id": f"SDI In {idx}",
                "family": "SDI",
                "direction": "Input",
                "index": idx,
            }
        )
    for idx in range(1, size + 1):
        ports.append(
            {
                "id": f"SDI Out {idx}",
                "family": "SDI",
                "direction": "Output",
                "index": size + idx,
            }
        )
    return ports


def _camera_ports() -> list[dict[str, Any]]:
    ports: list[dict[str, Any]] = []
    for idx in range(1, 7):
        ports.append({"id": f"Out {idx}", "family": "SDI", "direction": "Output", "index": idx})
    for idx in range(1, 3):
        ports.append({"id": f"In {idx}", "family": "SDI", "direction": "Input", "index": idx})
    for idx in range(1, 3):
        ports.append({"id": f"ETH {idx}", "family": "IP", "direction": "Input", "index": idx})
    return ports


def ensure_broadcast_ports(
    graph: dict[str, Any] | None, instruction: str, netbox_context: dict[str, Any] | None
) -> None:
    """Guarantee baseline broadcast ports for routers/cameras when missing."""

    if not graph or not isinstance(graph, dict):
        return

    devices = graph.get("devices")
    if not isinstance(devices, list):
        return

    instruction_text = instruction.lower()
    router_size_hint = _infer_router_size_from_instruction(instruction_text)

    if router_size_hint is None and netbox_context:
        nb_ports = netbox_context.get("ports") if isinstance(netbox_context, dict) else None
        if isinstance(nb_ports, list) and nb_ports:
            router_size_hint = len(nb_ports) or None

    if router_size_hint is None:
        router_size_hint = 16

    for device in devices:
        if not isinstance(device, dict):
            continue

        role = str(device.get("role") or "").lower()
        ports = device.get("ports") or []

        if "router" in role:
            # Always normalize router ports to a valid symmetric SDI matrix for now.
            # This guarantees unique port IDs and passes graph validation.
            size = 16
            if isinstance(device.get("ports"), list) and device["ports"]:
                # Try to infer size from existing ports if model already gave us something.
                sdi_inputs = [
                    p for p in device["ports"] if p.get("family") == "SDI" and p.get("direction") == "Input"
                ]
                sdi_outputs = [
                    p for p in device["ports"] if p.get("family") == "SDI" and p.get("direction") == "Output"
                ]
                size = max(len(sdi_inputs), len(sdi_outputs), size)
            device["ports"] = _router_ports(size)
            continue

        if "camera" in role:
            if not ports:
                device["ports"] = _camera_ports()


def _schema_errors(graph_json: dict[str, Any], schema: dict[str, Any]) -> list[GenerationError]:
    validator = _get_schema_validator(schema)
    errors: list[GenerationError] = []
    for err in sorted(validator.iter_errors(graph_json), key=lambda e: list(e.absolute_path)):
        path = _format_error_path(err.absolute_path)
        if path:
            path = f"graph.{path}"
        else:
            path = "graph"
        errors.append(
            GenerationError(code="SCHEMA_ERROR", message=err.message, path=path)
        )
    return errors


def _graph_errors(graph_json: dict[str, Any]) -> list[GenerationError]:
    ok, errors = engine_validate_graph(graph_json)
    if ok:
        return []

    wrapped: list[GenerationError] = []
    for err in errors:
        path = err.get("path") or "graph"
        if path and not path.startswith("graph"):
            if path.startswith("["):
                path = f"graph{path}"
            else:
                path = f"graph.{path}"
        wrapped.append(
            GenerationError(
                code="GRAPH_ERROR",
                message=f"{err.get('code', 'GRAPH_ERROR')}: {err.get('message', '')}",
                path=path,
            )
        )
    return wrapped


def _summarize_ui_message(result_ok: bool, errors: list[GenerationError]) -> str:
    if result_ok:
        return "Generation completed successfully."

    codes = {error.code for error in errors}
    if "PARSING_ERROR" in codes:
        return "We could not understand the model output. Please refine your instruction and try again."
    if "SCHEMA_ERROR" in codes and "GRAPH_ERROR" in codes:
        return "The generated graph has structural and logical issues. Please review the highlighted errors."
    if "SCHEMA_ERROR" in codes:
        return "The generated graph is missing required fields or has incorrect structure."
    if "GRAPH_ERROR" in codes:
        return "Some connections are invalid. Please review the highlighted issues."
    if "MODEL_ERROR" in codes:
        return "The model failed to generate a response. Please try again."
    return "Generation failed due to unexpected issues. Please review the errors and try again."


def _write_runner_context(context_payload: dict[str, Any] | None) -> str | None:
    if not context_payload:
        return None
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".json")
    try:
        tmp.write(json.dumps(context_payload).encode("utf-8"))
        tmp.flush()
        return tmp.name
    finally:
        tmp.close()


def _build_context_payload(
    req: GenerationRequest,
    system_prompt: str,
    graph_summary: str | None,
    netbox_context: dict[str, Any] | None,
) -> dict[str, Any] | None:
    context = req.context
    if not context:
        return None

    if not (
        context.currentGraph
        or context.projectId
        or context.mode
        or graph_summary
    ):
        return None

    graph = context.currentGraph or {}
    payload: dict[str, Any] = {}
    if isinstance(graph, dict):
        payload.update(graph)

    meta = {
        "projectId": context.projectId,
        "mode": context.mode,
        "graphSummary": graph_summary,
        "systemPrompt": system_prompt,
        "instruction": req.instruction,
        "netboxContext": netbox_context,
    }
    payload["_meta"] = {k: v for k, v in meta.items() if v is not None}
    if netbox_context:
        payload["netboxContext"] = netbox_context
    return payload


def _run_subprocess_model(
    instruction: str, context_path: str | None, use_openai_runner: bool
) -> str:
    runner_path = _OPENAI_RUNNER_PATH if use_openai_runner else _LEGACY_RUNNER_PATH
    if not runner_path.exists():
        raise RuntimeError(f"Runner not found at {runner_path}")

    cmd = [
        "python3",
        str(runner_path),
        "--instruction",
        instruction,
    ]
    if context_path:
        cmd.extend(["--context" if use_openai_runner else "--adapter-path", context_path])

    completed = subprocess.run(cmd, capture_output=True, text=True)
    if completed.returncode != 0 and not completed.stdout:
        raise RuntimeError(completed.stderr.strip() or "Runner failed")

    stdout = completed.stdout or completed.stderr
    return stdout


async def orchestrate_generation(
    req: GenerationRequest,
    model_runner: GraphRunner,
    graph_schema: Optional[dict[str, Any]] = None,
) -> GenerationResult:
    """Run the full generation pipeline and return a structured response."""

    graph_summary: str | None = None
    context_graph = req.context.currentGraph if req.context else None
    if context_graph:
        graph_summary = _summarize_current_graph(context_graph)

    netbox_context: dict[str, Any] | None = None
    if req.context and req.context.netboxContext:
        netbox_context = await _build_netbox_context(req.context.netboxContext)
    netbox_summary = _summarize_netbox_context(netbox_context)

    system_prompt = build_system_prompt(req, graph_summary, netbox_summary)
    user_instruction = req.instruction.strip()
    prompt = f"{system_prompt}\n\nUser instruction:\n{user_instruction}"

    context_payload = _build_context_payload(
        req, system_prompt, graph_summary, netbox_context
    )
    context_path = _write_runner_context(context_payload)

    raw_output: str | None = None

    graph_json: dict[str, Any] | None = None

    try:
        graph_json = apply_rule_based_generation(req)
    except Exception:  # pragma: no cover - defensive
        logger.exception("Rule-based generation failed unexpectedly")
        graph_json = None

    if graph_json is not None and context_path:
        try:
            Path(context_path).unlink(missing_ok=True)
        except Exception:
            logger.debug("Failed to clean up context file", exc_info=True)

    if graph_json is None:
        try:
            if USE_OPENAI_RUNNER or context_payload:
                model_output = _run_subprocess_model(
                    user_instruction, context_path, USE_OPENAI_RUNNER
                )
            else:
                model_output = model_runner(prompt)
                if hasattr(model_output, "__await__"):
                    model_output = await model_output  # type: ignore[assignment]
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception("Model runner raised an exception.")
            errors = [GenerationError(code="MODEL_ERROR", message=str(exc), path=None)]
            return GenerationResult(
                ok=False,
                graph=None,
                partialGraph=None,
                errors=errors,
                uiMessage=_summarize_ui_message(False, errors),
            )
        finally:
            if context_path:
                try:
                    Path(context_path).unlink(missing_ok=True)
                except Exception:
                    logger.debug("Failed to clean up context file", exc_info=True)

        if not isinstance(model_output, str):
            model_output = str(model_output)

        raw_output = model_output

        try:
            model_json = extract_graph_json(model_output)
        except json.JSONDecodeError:
            snippet = model_output[:512]
            logger.warning(
                "Model output could not be parsed as JSON",
                extra={"snippet": snippet, "raw_length": len(model_output)},
            )
            logger.debug(
                "Model raw output (truncated)", extra={"raw": model_output[:2048]}
            )
            parse_errors = [
                GenerationError(
                    code="PARSING_ERROR",
                    message="Model output could not be parsed as valid JSON graph.",
                    path=None,
                )
            ]
            return GenerationResult(
                ok=False,
                graph=None,
                partialGraph=None,
                errors=parse_errors,
                uiMessage=_summarize_ui_message(False, parse_errors),
                raw_output=raw_output,
            )

        graph_json = _normalize_model_graph(model_json)
        if not isinstance(graph_json, dict):
            logger.error(
                "Model output JSON is not a graph object",
                extra={
                    "model_output": model_output[:2048],
                    "model_json": graph_json,
                },
            )
            parse_errors = [
                GenerationError(
                    code="PARSING_ERROR",
                    message="Model output could not be parsed as valid JSON graph.",
                    path=None,
                )
            ]
            return GenerationResult(
                ok=False,
                graph=None,
                partialGraph=None,
                errors=parse_errors,
                uiMessage=_summarize_ui_message(False, parse_errors),
                raw_output=raw_output,
            )

    ensure_broadcast_ports(graph_json, user_instruction, netbox_context)

    schema = graph_schema or _load_graph_schema()
    schema_errors = _schema_errors(graph_json, schema)
    if schema_errors:
        logger.error(
            "Model output failed schema validation",
            extra={"model_json": graph_json, "raw_output": (raw_output or "")[:1024]},
        )
        return GenerationResult(
            ok=False,
            graph=None,
            partialGraph=graph_json,
            errors=schema_errors,
            uiMessage=_summarize_ui_message(False, schema_errors),
            raw_output=raw_output,
        )

    graph_errors = _graph_errors(graph_json)
    if graph_errors:
        logger.error(
            "Model output failed graph validation",
            extra={"model_json": graph_json, "raw_output": (raw_output or "")[:1024]},
        )
        return GenerationResult(
            ok=False,
            graph=None,
            partialGraph=graph_json,
            errors=graph_errors,
            uiMessage=_summarize_ui_message(False, graph_errors),
            raw_output=raw_output,
        )

    result = GenerationResult(
        ok=True,
        graph=graph_json,
        partialGraph=None,
        errors=[],
        uiMessage=_summarize_ui_message(True, []),
        raw_output=raw_output,
    )
    return result
