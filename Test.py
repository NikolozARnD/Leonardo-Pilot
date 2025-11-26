import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP_PATH = ROOT / "backend" / "app"
if str(APP_PATH) not in sys.path:
    sys.path.insert(0, str(APP_PATH))

from rule_based_generator import run_rule_based_cli


def _load_graph_context(path: str | None) -> dict | None:
    if path:
        candidate = Path(path)
        if candidate.exists():
            try:
                return json.loads(candidate.read_text())
            except Exception:
                pass

    try:
        if not sys.stdin.isatty():
            data = sys.stdin.read()
            if data.strip():
                return json.loads(data)
    except Exception:
        return None
    return None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--instruction")
    parser.add_argument("--adapter-path")
    parser.add_argument("--compact", action="store_true")
    args = parser.parse_args()

    graph_ctx = _load_graph_context(args.adapter_path)
    instruction = args.instruction or ""
    output = run_rule_based_cli(instruction, graph_ctx)
    print(output)


if __name__ == "__main__":
    main()
