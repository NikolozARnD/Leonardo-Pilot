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
APP_PATH = ROOT / "backend" / "app"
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


def _summarize_netbox_context(netbox_context: dict[str, Any] | None) -> str:
    if not isinstance(netbox_context, dict):
        return ""
    parts: list[str] = []
    if netbox_context.get("role"):
        parts.append(f"role={netbox_context.get('role')}")
    if netbox_context.get("manufacturer"):
        parts.append(f"manufacturer={netbox_context.get('manufacturer')}")
    if netbox_context.get("deviceType") or netbox_context.get("device_type"):
        parts.append(
            f"device_type={netbox_context.get('deviceType') or netbox_context.get('device_type')}"
        )
    if netbox_context.get("deviceName") or netbox_context.get("device_name"):
        parts.append(
            f"device={netbox_context.get('deviceName') or netbox_context.get('device_name')}"
        )
    ports = netbox_context.get("ports") or netbox_context.get("portHints")
    if ports:
        parts.append(f"ports={', '.join([str(p) for p in ports[:10]])}")
    return ", ".join(parts)


def _build_system_message(graph_summary: str | None, netbox_context: dict[str, Any] | None) -> str:
    schema_description = (
        "You are a broadcast video engineer generating Leonardo graph JSON. Return strictly valid JSON, no explanations, no markdown.\n"
        "You must output a Leonardo graph JSON object with the keys 'devices', 'connections', and 'policy'.\n"
        "- devices: array of device objects. Each device has id (string, unique), role (string), and ports (array).\n"
        "  - ports: each port has id (string), family ('SDI' | 'IP' | 'AUDIO' | 'CONTROL'), direction ('Input' | 'Output'), and optional index (integer).\n"
        "- connections: array. Each connection has fromDevice, fromPort, toDevice, toPort, and optional family (match the port family).\n"
        "- policy: one of 'mixed-allowed', 'video-only', or 'audio-only'."
    )

    persona_rules = (
        "Broadcast defaults and device behaviour:\n"
        "- Treat any 'router' as an SDI video router. Default sizes: add router => 16x16; '32x' => 32x32; '64x' => 64x64; templates also exist for 8x8, 16x16, 32x32, 64x64.\n"
        "- SDI router ports use short labels 'SDI 1..N' for inputs and outputs, family=SDI with proper direction.\n"
        "- Camera defaults: 6 SDI outputs Out 1..6, 2 SDI inputs In 1..2, and ETH 1/ETH 2 IP/control ports.\n"
        "- Device ids: cam-001, rtr-001, mv-001, mon-001, udx-001, etc. Display names: Camera 1, Router 1, Multiviewer 1, Monitor 1, etc. Keep existing ids stable.\n"
        "- Never delete or move existing devices/connections unless explicitly instructed. Add new devices to the right of existing layout.\n"
        "- Prefer device templates from the catalog (routers, cameras, mixers, CCUs, switches, servers, monitors, embedders)."
    )

    routing_rules = (
        "Routing grammar and safety:\n"
        "- Map numeric ranges inclusively: '1-4' maps 1→1, 2→2, 3→3, 4→4.\n"
        "- 'all cameras SDI outputs to router inputs' => iterate cameras in order, map each SDI output sequentially to router inputs.\n"
        "- 'connect router outputs 5 to 11 to MV' => create/select multiviewer with 6 inputs and map outputs 5..11 to inputs 1..6.\n"
        "- 'create 6 monitors and connect router 5-11 outs to them' => build 6 monitors (one SDI input each) and map router outputs 5..11 to monitors 1..6.\n"
        "- Skip out-of-range ports silently; never create extra ports. Respect port families/directions (Outputs -> Inputs).\n"
        "- Cap additions to a safe size (e.g., max 20 new devices, 200 new connections).\n"
    )

    netbox_rules = (
        "NetBox awareness: When netboxContext is provided, use its manufacturer, model/device_type, role, and port naming hints. "
        "Router SDI inputs/outputs should correspond to NetBox rear BNC ports named the same as the port id."
    )

    catalog_hint = _catalog_summary()
    netbox_summary = _summarize_netbox_context(netbox_context)

    sections = [
        schema_description,
        persona_rules,
        routing_rules,
        "Always return a COMPLETE graph (not a diff). Preserve existing devices and connections unless explicitly told otherwise.",
        "Return strictly valid JSON with double quotes, no trailing commas, and no explanatory text.",
        "Assign stable, unique ids to new devices without renaming existing ones.",
        netbox_rules,
    ]
    if catalog_hint:
        sections.append(catalog_hint)
    if graph_summary:
        sections.append(f"Current graph summary:\n{graph_summary}")
    if netbox_summary:
        sections.append(f"NetBox context:\n{netbox_summary}")

    return "\n\n".join([s for s in sections if s])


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
    nb_summary = _summarize_netbox_context(netbox_context)
    if nb_summary:
        lines.append("NetBox context:\n" + nb_summary)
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
    netbox_context: dict[str, Any] | None = None

    meta = context_data.get("_meta") if isinstance(context_data, dict) else None
    if meta:
        graph_summary = meta.get("graphSummary") or meta.get("summary")
        project_id = meta.get("projectId")
        netbox_context = meta.get("netboxContext")

    if not graph_summary and isinstance(context_data, dict):
        graph_summary = _summarize_graph(context_data)
    if isinstance(context_data, dict) and not netbox_context:
        netbox_context = context_data.get("netboxContext")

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
    if not choice or not choice.message or choice.finish_reason == "length":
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
