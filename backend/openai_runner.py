"""CLI runner that uses OpenAI Chat Completions to generate Leonardo graphs."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Iterable

try:
    from openai import OpenAI
except Exception as exc:  # pragma: no cover - import guard
    sys.stderr.write(f"Failed to import openai client: {exc}\n")
    sys.exit(1)

ROOT = Path(__file__).resolve().parent
APP_PATH = ROOT / "app"
CATALOG_PATH = APP_PATH / "device_catalog.json"
OPENAI_MODEL_NAME = os.getenv("LEONARDO_OPENAI_MODEL", "gpt-4o-mini")


def _load_json(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text())
    except Exception:
        return None


def _load_context(path: str | None) -> dict[str, Any] | None:
    if path:
        candidate = Path(path)
        if candidate.exists():
            ctx = _load_json(candidate)
            if ctx is not None:
                return ctx

    try:
        if not sys.stdin.isatty():
            data = sys.stdin.read()
            if data.strip():
                return json.loads(data)
    except Exception:
        return None
    return None


def _summarize_ports(ports: Iterable[dict[str, Any]]) -> str:
    details: list[str] = []
    for port in ports:
        pid = port.get("id") or port.get("name") or "?"
        fam = port.get("family") or port.get("type") or "?"
        direction = port.get("direction") or port.get("dir")
        direction = str(direction or "?").capitalize()
        idx = port.get("index")
        suffix = f"#{idx}" if idx is not None else ""
        details.append(f"{pid} ({fam}/{direction}{suffix})")
    return ", ".join(details)


def _summarize_graph(graph: dict[str, Any]) -> str:
    devices = graph.get("devices") or []
    connections = graph.get("connections") or []
    lines: list[str] = []
    lines.append(f"Existing graph has {len(devices)} devices and {len(connections)} connections.")

    if devices:
        lines.append("Devices (id/name: role -> ports):")
        for device in devices[:12]:
            did = device.get("id", "?")
            name = device.get("name") or device.get("customName") or did
            role = device.get("role", "?")
            ports = device.get("ports") or []
            port_summary = _summarize_ports(ports[:8])
            if len(ports) > 8:
                port_summary = f"{port_summary}, ..."
            lines.append(f"- {did} / {name} ({role}) -> {port_summary if port_summary else 'no ports listed'}")
        if len(devices) > 12:
            lines.append("- ... (additional devices omitted for brevity)")

    if connections:
        lines.append("Sample connections (from:port -> to:port):")
        for conn in connections[:8]:
            lines.append(
                f"- {conn.get('fromDevice')}:{conn.get('fromPort')} -> {conn.get('toDevice')}:{conn.get('toPort')}"
            )
        if len(connections) > 8:
            lines.append("- ... (additional connections omitted)")

    return "\n".join(lines)


def _catalog_summary() -> str:
    if not CATALOG_PATH.exists():
        return ""
    catalog = _load_json(CATALOG_PATH) or []
    snippets: list[str] = []
    for device in catalog[:20]:
        code = device.get("code") or "template"
        role = device.get("role") or "device"
        name = device.get("name") or code
        ports = device.get("ports") or []
        port_hint = _summarize_ports(ports[:4])
        snippets.append(f"- {code} ({name}) role={role}; ports: {port_hint}")
        if len(snippets) >= 20:
            break
    if not snippets:
        return ""
    return "Known device templates you can clone:\n" + "\n".join(snippets)


def _build_system_message(
    graph_summary: str | None, netbox_context: dict[str, Any] | None
) -> str:
    schema_description = (
        "You must output a Leonardo graph JSON object with the keys 'devices', 'connections', and 'policy'.\n"
        "- devices: array of device objects. Each device has id (string, unique), role (string), and ports (array).\n"
        "  - ports: each port has id (string), family ('SDI' | 'IP' | 'AUDIO' | 'CONTROL'), direction ('Input' | 'Output'), and optional index (integer).\n"
        "  - Routers: default to SDI routers (16x16 if size not specified). If the instruction requests 32x32/64x64/etc., create that many SDI inputs and outputs with ids 'SDI 1..N', direction Input for inputs and Output for outputs, and index starting at 1.\n"
        "    Each router SDI port should map to a NetBox rear port of type BNC named the same as the port id.\n"
        "  - Cameras: default ports are SDI outputs Out 1..6 (family SDI, Output, index 1..6), SDI inputs In 1..2 (family SDI, Input, index 1..2), and ETH 1/ETH 2 ports (family IP, direction based on catalog/control).\n"
        "- connections: array. Each connection has fromDevice, fromPort, toDevice, toPort, and optional family (match the port family).\n"
        "- policy: one of 'mixed-allowed', 'video-only', or 'audio-only'.\n"
        "Return strictly valid JSON with double quotes, no trailing commas, and no explanatory text."
    )

    grammar = (
        "Interpret free-form requests as structured graph edits. Examples of intent:\n"
        "- 'add 3 cameras' -> clone camera templates, assign unique ids, keep existing devices untouched.\n"
        "- 'add router with 32 SDI inputs and 32 outputs' -> pick the closest router template.\n"
        "- 'connect camera 1 SDI 3 to router input 5' -> map the third SDI output of the first camera to router input 5.\n"
        "- 'connect all camera SDI outputs to router inputs' -> connect each camera output port to router inputs in order.\n"
        "Selecting devices: 'camera 1' refers to the first camera-like device, 'router 2' to the second router, 'all cameras' applies to every camera role.\n"
        "Ports: 'SDI 3' refers to the SDI port with index 3, commonly named 'SDI Out 3' or 'SDI In 3'. Inputs/outputs are determined by the direction field.\n"
        "Connections: create fromDevice/fromPort -> toDevice/toPort with matching family (SDI/IP/AUDIO/CONTROL).\n"
        "Do not delete existing items unless explicitly told. When ambiguous, prefer fewer additions and keep the graph valid."
    )

    catalog_hint = _catalog_summary()

    rules = (
        "Persona: You are a broadcast video engineer generating Leonardo graphs.\n"
        "Always return a COMPLETE graph (not a diff). Preserve existing devices and connections unless the instruction clearly requests removals.\n"
        "Use correct port directions (Output to Input) and matching families.\n"
        "Prefer cloning known device templates from the catalog for requested equipment.\n"
        "Assign stable, unique ids to new devices without renaming existing ones.\n"
        "Device ids: rtr-001/002..., cam-001/002..., mon-001..., etc. Display/custom names should use provided device names (e.g., RTR.01, CAM 01) or default to 'Router 1', 'Camera 1', etc.\n"
        "When you create a router device, you MUST create SDI input and output ports according to the requested size (default 16x16 when unspecified). Port ids are 'SDI 1', 'SDI 2', ... with matching NetBox rear ports named identically.\n"
        "When you create a camera, you MUST create SDI outputs 'Out 1..N' and SDI inputs 'In 1..M' plus ETH ports following the rules above (default 6 outs, 2 ins, ETH 1/2).\n"
        "If NetBox context provides manufacturer, deviceType, or deviceName, you MUST copy those into the device metadata and set the display/custom name to the deviceName.\n"
    )

    sections = [
        "You are Leonardo's graph generation assistant.",
        schema_description,
        rules,
        grammar,
    ]

    if netbox_context:
        nb_lines = ["NetBox context (if provided):"]
        for key, label in (
            ("role", "role"),
            ("manufacturer", "manufacturer"),
            ("deviceType", "device_type"),
            ("deviceName", "device_name"),
        ):
            value = netbox_context.get(key)
            if value:
                nb_lines.append(f"- {label}: {value}")
        nb_lines.append(
            "When NetBox context is present, set device manufacturer/model from these values and set the display/custom name to device_name."
        )
        sections.append("\n".join(nb_lines))

    if catalog_hint:
        sections.append(catalog_hint)
    if graph_summary:
        sections.append(f"Current graph summary:\n{graph_summary}")

    return "\n\n".join(sections)


def _build_user_message(
    instruction: str,
    context_summary: str | None,
    project_id: str | None,
    netbox_context: dict[str, Any] | None,
) -> str:
    lines = [instruction.strip()]
    if project_id:
        lines.append(f"Project ID: {project_id}")
    if context_summary:
        lines.append("Context:\n" + context_summary)
    if netbox_context:
        netbox_lines = ["NetBox context:"]
        for key in ("role", "manufacturer", "deviceType", "deviceName"):
            value = netbox_context.get(key)
            if value:
                netbox_lines.append(f"- {key}: {value}")
        lines.append("\n".join(netbox_lines))
    return "\n\n".join(lines)


def _clean_model_text(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:]
    return cleaned.strip()


def main() -> None:
    parser = argparse.ArgumentParser(description="Leonardo OpenAI runner")
    parser.add_argument("--instruction", required=True, help="User instruction to satisfy")
    parser.add_argument("--context", help="Optional path to JSON context containing current graph and metadata")
    args = parser.parse_args()

    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        sys.stderr.write("OPENAI_API_KEY is not set; cannot call OpenAI API.\n")
        sys.exit(1)

    client = OpenAI(api_key=api_key)

    context_data = _load_context(args.context) or {}
    graph_summary = None
    project_id = None

    meta = context_data.get("_meta") if isinstance(context_data, dict) else None
    netbox_context = (
        context_data.get("netboxContext") if isinstance(context_data, dict) else None
    )
    if meta:
        graph_summary = meta.get("graphSummary") or meta.get("summary")
        project_id = meta.get("projectId")

    if not graph_summary and isinstance(context_data, dict):
        graph_summary = _summarize_graph(context_data)

    system_message = _build_system_message(graph_summary, netbox_context)
    user_message = _build_user_message(
        args.instruction or "", graph_summary, project_id, netbox_context
    )

    try:
        response = client.chat.completions.create(
            model=OPENAI_MODEL_NAME,
            temperature=0,
            max_tokens=2048,
            messages=[
                {"role": "system", "content": system_message},
                {"role": "user", "content": user_message},
            ],
        )
    except Exception as exc:  # pragma: no cover - network
        sys.stderr.write(f"OpenAI API call failed: {exc}\n")
        sys.exit(1)

    choice = response.choices[0] if response.choices else None
    if not choice or not getattr(choice, "message", None) or not choice.message.content:
        sys.stderr.write("OpenAI returned no usable completion.\n")
        sys.exit(1)

    text = choice.message.content or ""
    cleaned = _clean_model_text(text)

    try:
        parsed = json.loads(cleaned)
    except Exception:
        fallback = {
            "devices": [],
            "connections": [],
            "policy": "mixed-allowed",
            "_error": "Model returned invalid JSON",
        }
        print(json.dumps(fallback))
        return

    print(json.dumps(parsed))


if __name__ == "__main__":
    main()
