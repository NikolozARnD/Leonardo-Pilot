"""Generation orchestrator responsible for guarded graph generation."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, Iterable, Optional

from jsonschema import Draft7Validator
from pydantic import BaseModel, Field

from .graph_engine import validate_graph as engine_validate_graph
from .rule_based_generator import apply_rule_based_generation

logger = logging.getLogger("leonardo.generation_orchestrator")


class GenerationContext(BaseModel):
    """Optional context passed alongside a generation request."""

    projectId: Optional[str] = None
    currentGraph: Optional[dict] = None
    mode: Optional[str] = Field(default=None, description="initial | incremental")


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
        lines.append("Devices and ports summary (id: role -> ports):")
        for device in devices[:10]:
            device_id = device.get("id", "unknown")
            role = device.get("role", "unknown")
            ports = device.get("ports") or []
            port_summary = ", ".join(
                f"{port.get('id', '?')}:{port.get('family', '?')}/{port.get('direction', '?')}"
                for port in ports[:6]
            )
            if len(ports) > 6:
                port_summary += ", ..."
            lines.append(f"- {device_id} ({role}) -> [{port_summary}]" if port_summary else f"- {device_id} ({role})")
        if len(devices) > 10:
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


def build_system_prompt(req: GenerationRequest) -> str:
    """Construct the system prompt delivered to the model."""

    schema_description = (
        "You must output a JSON object with the keys 'devices', 'connections', and 'policy'.\n"
        "- devices: array of device objects. Each device has id (string), role (string), and ports (array).\n"
        "  - ports: each port has id (string), family ('SDI' | 'IP' | 'AUDIO' | 'CONTROL'), direction ('Input' | 'Output'), and optional index (integer).\n"
        "- connections: array. Each connection has fromDevice, fromPort, toDevice, toPort, and optional family.\n"
        "- policy: one of 'mixed-allowed', 'video-only', or 'audio-only'.\n"
        "Return strictly valid JSON with double quotes, no trailing commas, and no explanatory text."
    )

    lines = [
        "You are Leonardo's graph generation assistant.",
        "Follow the schema requirements below and respond with valid JSON only.",
        schema_description,
    ]

    context = req.context
    if context and context.currentGraph and context.mode == "incremental":
        lines.append(
            "You are modifying an existing graph. Apply the user instruction to the current graph and return the FULL updated graph."
        )
        lines.append(_summarize_current_graph(context.currentGraph))
        if context.projectId:
            lines.append(f"Project ID: {context.projectId}")
    else:
        lines.append("Create a new graph that satisfies the instruction. Return the full graph JSON.")
        if context and context.projectId:
            lines.append(f"Project ID: {context.projectId}")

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


async def orchestrate_generation(
    req: GenerationRequest,
    model_runner: GraphRunner,
    graph_schema: Optional[dict[str, Any]] = None,
) -> GenerationResult:
    """Run the full generation pipeline and return a structured response."""

    system_prompt = build_system_prompt(req)
    user_instruction = req.instruction.strip()
    prompt = f"{system_prompt}\n\nUser instruction:\n{user_instruction}"

    raw_output: str | None = None

    graph_json: dict[str, Any] | None = None

    try:
        graph_json = apply_rule_based_generation(req)
    except Exception:  # pragma: no cover - defensive
        logger.exception("Rule-based generation failed unexpectedly")
        graph_json = None

    if graph_json is None:
        try:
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

        if not isinstance(model_output, str):
            model_output = str(model_output)

        raw_output = model_output

        try:
            graph_json = extract_graph_json(model_output)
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

    schema = graph_schema or _load_graph_schema()
    schema_errors = _schema_errors(graph_json, schema)
    if schema_errors:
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
        raw_output=None,
    )
    return result
