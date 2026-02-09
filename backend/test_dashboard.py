"""Leonardo Test Dashboard — standalone FastAPI app on port 10099."""

from __future__ import annotations

import os
import signal
import subprocess
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import uvicorn
from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel

BACKEND_DIR = str(Path(__file__).resolve().parent)
FRONTEND_DIR = str(Path(__file__).resolve().parent.parent / "frontend")
LEONARDO_BACKEND_URL = os.environ.get("LEONARDO_TEST_URL", "http://localhost:10001")

app = FastAPI(title="Leonardo Test Dashboard")

SUITE_COMMANDS = {
    "unit-all": ["python", "-m", "pytest", "app/", "-v", "--tb=short", "-m", "not integration and not netbox", "--no-header"],
    "unit-graph-engine": ["python", "-m", "pytest", "app/test_graph_engine.py", "-v", "--tb=short", "--no-header"],
    "unit-layout-engine": ["python", "-m", "pytest", "app/test_layout_engine.py", "-v", "--tb=short", "--no-header"],
    "unit-bom": ["python", "-m", "pytest", "app/test_bom.py", "-v", "--tb=short", "--no-header"],
    "unit-analytics": ["python", "-m", "pytest", "app/test_analytics.py", "-v", "--tb=short", "--no-header"],
    "unit-api": ["python", "-m", "pytest", "app/test_api.py", "-v", "--tb=short", "--no-header"],
    "unit-netbox-utils": ["python", "-m", "pytest", "app/test_netbox_utils.py", "-v", "--tb=short", "--no-header"],
    "unit-netbox-export": ["python", "-m", "pytest", "app/test_netbox_export.py", "-v", "--tb=short", "--no-header"],
    "unit-generation": ["python", "-m", "pytest", "app/test_generation_orchestrator.py", "-v", "--tb=short", "--no-header"],
    "integration-all": ["python", "-m", "pytest", "tests_integration/", "-v", "--tb=short", "-m", "integration"],
    "integration-projects": ["python", "-m", "pytest", "tests_integration/test_project_lifecycle.py", "-v", "--tb=short"],
    "integration-pipeline": ["python", "-m", "pytest", "tests_integration/test_pipeline_e2e.py", "-v", "--tb=short"],
    "integration-sotdb": ["python", "-m", "pytest", "tests_integration/test_sotdb_crud.py", "-v", "--tb=short"],
    # Frontend tests (Vitest)
    "frontend-all": ["npx", "vitest", "run", "--reporter=verbose"],
    "frontend-undo-redo": ["npx", "vitest", "run", "src/__tests__/undoRedo.test.ts", "--reporter=verbose"],
    "frontend-collab-sync": ["npx", "vitest", "run", "src/__tests__/collaborationSync.test.ts", "--reporter=verbose"],
    "frontend-sot-db-sync": ["npx", "vitest", "run", "src/__tests__/syncWithSotDb.test.ts", "--reporter=verbose"],
    "frontend-cursor": ["npx", "vitest", "run", "src/__tests__/cursorDuplication.test.ts", "--reporter=verbose"],
    "frontend-excel-import": ["npx", "vitest", "run", "src/__tests__/excelImport.test.ts", "--reporter=verbose"],
    "frontend-port-visibility": ["npx", "vitest", "run", "src/__tests__/portLayerVisibility.test.ts", "--reporter=verbose"],
}

# Suites that must run from the frontend directory instead of the backend directory
FRONTEND_SUITES = {k for k in SUITE_COMMANDS if k.startswith("frontend-")}


@dataclass
class RunState:
    running: bool = False
    suite: str = ""
    output_lines: List[str] = field(default_factory=list)
    summary: str = ""
    passed: int = 0
    failed: int = 0
    skipped: int = 0
    timestamp: str = ""
    process: Optional[subprocess.Popen] = None
    lock: threading.Lock = field(default_factory=threading.Lock)


state = RunState()


class RunRequest(BaseModel):
    suite: str


def _parse_summary(lines: List[str]) -> tuple[int, int, int, str]:
    passed = failed = skipped = 0
    summary = ""
    import re
    for line in reversed(lines):
        if "passed" in line or "failed" in line or "skipped" in line or "error" in line:
            # pytest format: "3 passed, 1 failed"
            p = re.search(r"(\d+)\s+passed", line)
            f = re.search(r"(\d+)\s+failed", line)
            s = re.search(r"(\d+)\s+skipped", line)
            if p:
                passed = int(p.group(1))
            if f:
                failed = int(f.group(1))
            if s:
                skipped = int(s.group(1))
            if p or f or s:
                summary = line.strip()
                break
    return passed, failed, skipped, summary


def _run_tests(suite: str) -> None:
    cmd = SUITE_COMMANDS.get(suite)
    if not cmd:
        with state.lock:
            state.output_lines = [f"Unknown suite: {suite}"]
            state.running = False
        return

    with state.lock:
        state.running = True
        state.suite = suite
        state.output_lines = [f"Running {suite}..."]
        state.timestamp = time.strftime("%Y-%m-%d %H:%M:%S")

    try:
        cwd = FRONTEND_DIR if suite in FRONTEND_SUITES else BACKEND_DIR
        proc = subprocess.Popen(
            cmd,
            cwd=cwd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            preexec_fn=os.setsid,
        )
        with state.lock:
            state.process = proc

        for line in proc.stdout:
            with state.lock:
                state.output_lines.append(line.rstrip())

        proc.wait()

        with state.lock:
            state.passed, state.failed, state.skipped, state.summary = _parse_summary(state.output_lines)
            state.running = False
            state.process = None

    except Exception as exc:
        with state.lock:
            state.output_lines.append(f"ERROR: {exc}")
            state.running = False
            state.process = None


@app.post("/run")
def run_tests(body: RunRequest):
    with state.lock:
        if state.running:
            return JSONResponse(
                status_code=409,
                content={"error": "A test suite is already running"},
            )

    thread = threading.Thread(target=_run_tests, args=(body.suite,), daemon=True)
    thread.start()
    return {"ok": True, "suite": body.suite}


@app.post("/stop")
def stop_tests():
    with state.lock:
        proc = state.process
        if proc and state.running:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except Exception:
                proc.kill()
            state.output_lines.append("--- Test run stopped by user ---")
            state.running = False
            state.process = None
            return {"ok": True, "message": "Stopped"}
    return {"ok": False, "message": "No running tests"}


@app.get("/status")
def get_status():
    with state.lock:
        return {
            "running": state.running,
            "suite": state.suite,
            "output": state.output_lines[-500:],
            "summary": state.summary,
            "passed": state.passed,
            "failed": state.failed,
            "skipped": state.skipped,
            "timestamp": state.timestamp,
        }


@app.get("/results")
def get_results():
    with state.lock:
        return {
            "suite": state.suite,
            "output": state.output_lines,
            "summary": state.summary,
            "passed": state.passed,
            "failed": state.failed,
            "skipped": state.skipped,
            "timestamp": state.timestamp,
        }


DASHBOARD_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Leonardo Test Dashboard</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { background: #0f172a; color: #e2e8f0; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
.header { background: #1e293b; padding: 16px 24px; border-bottom: 1px solid #334155; display: flex; justify-content: space-between; align-items: center; }
.header h1 { font-size: 20px; font-weight: 600; }
.summary-bar { padding: 8px 24px; background: #1e293b; border-bottom: 1px solid #334155; font-size: 14px; display: flex; gap: 16px; align-items: center; }
.summary-bar .passed { color: #4ade80; }
.summary-bar .failed { color: #f87171; }
.summary-bar .skipped { color: #fbbf24; }
.summary-bar .timestamp { color: #94a3b8; margin-left: auto; }
.container { display: flex; height: calc(100vh - 110px); }
.sidebar { width: 280px; min-width: 280px; background: #1e293b; padding: 16px; overflow-y: auto; border-right: 1px solid #334155; }
.sidebar h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; margin: 16px 0 8px; }
.sidebar h2:first-child { margin-top: 0; }
.btn { display: block; width: 100%; padding: 8px 12px; margin-bottom: 6px; background: #334155; color: #e2e8f0; border: 1px solid #475569; border-radius: 6px; cursor: pointer; font-size: 13px; text-align: left; transition: background 0.15s; }
.btn:hover:not(:disabled) { background: #475569; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn.run-all { background: #1d4ed8; border-color: #2563eb; }
.btn.run-all:hover:not(:disabled) { background: #2563eb; }
.btn.stop { background: #991b1b; border-color: #b91c1c; }
.btn.stop:hover:not(:disabled) { background: #b91c1c; }
.output-panel { flex: 1; display: flex; flex-direction: column; }
.output { flex: 1; padding: 16px; overflow-y: auto; font-family: 'Fira Code', 'Cascadia Code', 'Consolas', monospace; font-size: 13px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; background: #0f172a; }
.line-passed { color: #4ade80; }
.line-failed { color: #f87171; }
.line-skipped { color: #fbbf24; }
.line-error { color: #f87171; font-weight: bold; }
.line-info { color: #94a3b8; }
.spinner { display: inline-block; width: 14px; height: 14px; border: 2px solid #475569; border-top-color: #60a5fa; border-radius: 50%; animation: spin 0.8s linear infinite; margin-right: 8px; vertical-align: middle; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
<div class="header">
  <h1>Leonardo Test Dashboard</h1>
  <span id="status-indicator"></span>
</div>
<div class="summary-bar">
  <span>Last run: <span id="summary-text">-</span></span>
  <span class="passed" id="sum-passed">0 passed</span>
  <span class="failed" id="sum-failed">0 failed</span>
  <span class="skipped" id="sum-skipped">0 skipped</span>
  <span class="timestamp" id="sum-timestamp"></span>
</div>
<div class="container">
  <div class="sidebar">
    <h2>Unit Tests</h2>
    <button class="btn run-all" onclick="run('unit-all')">Run All Unit Tests</button>
    <button class="btn" onclick="run('unit-graph-engine')">Graph Engine</button>
    <button class="btn" onclick="run('unit-layout-engine')">Layout Engine</button>
    <button class="btn" onclick="run('unit-bom')">BOM</button>
    <button class="btn" onclick="run('unit-analytics')">Analytics</button>
    <button class="btn" onclick="run('unit-api')">API Contract</button>
    <button class="btn" onclick="run('unit-netbox-utils')">NetBox Utils</button>
    <button class="btn" onclick="run('unit-netbox-export')">NetBox Export</button>
    <button class="btn" onclick="run('unit-generation')">Generation</button>

    <h2>Integration Tests</h2>
    <button class="btn run-all" onclick="run('integration-all')">Run All Integration</button>
    <button class="btn" onclick="run('integration-projects')">Project Lifecycle</button>
    <button class="btn" onclick="run('integration-pipeline')">Pipeline E2E</button>
    <button class="btn" onclick="run('integration-sotdb')">SoT-DB CRUD</button>

    <h2>Frontend Tests (Vitest)</h2>
    <button class="btn run-all" onclick="run('frontend-all')">Run All Frontend</button>
    <button class="btn" onclick="run('frontend-undo-redo')">Undo/Redo</button>
    <button class="btn" onclick="run('frontend-collab-sync')">Collaboration Sync</button>
    <button class="btn" onclick="run('frontend-sot-db-sync')">SoT-DB Sync</button>
    <button class="btn" onclick="run('frontend-cursor')">Cursor Duplication</button>
    <button class="btn" onclick="run('frontend-excel-import')">Excel Import</button>
    <button class="btn" onclick="run('frontend-port-visibility')">Port Visibility</button>

    <h2>Controls</h2>
    <button class="btn stop" onclick="stopTests()">Stop</button>
  </div>
  <div class="output-panel">
    <div class="output" id="output"></div>
  </div>
</div>
<script>
let polling = null;
const btns = () => document.querySelectorAll('.btn:not(.stop)');
const output = document.getElementById('output');

function setButtonsDisabled(disabled) {
  btns().forEach(b => b.disabled = disabled);
}

function colorLine(line) {
  if (/PASSED|\\u2713|✓/.test(line)) return 'line-passed';
  if (/FAILED|ERROR|\\u00d7|×/.test(line)) return 'line-failed';
  if (/SKIPPED|skipped/.test(line)) return 'line-skipped';
  if (/^E /.test(line) || /Error:/.test(line)) return 'line-error';
  if (/^={2,}|^-{2,}|collecting/.test(line)) return 'line-info';
  return '';
}

function renderOutput(lines) {
  output.innerHTML = lines.map(l => {
    const cls = colorLine(l);
    const escaped = l.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return cls ? `<span class="${cls}">${escaped}</span>` : escaped;
  }).join('\\n');
  output.scrollTop = output.scrollHeight;
}

async function run(suite) {
  setButtonsDisabled(true);
  output.textContent = 'Starting ' + suite + '...\\n';
  document.getElementById('status-indicator').innerHTML = '<span class="spinner"></span> Running';

  const resp = await fetch('/run', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({suite})
  });

  if (!resp.ok) {
    const err = await resp.json();
    output.textContent += 'Error: ' + (err.error || 'unknown') + '\\n';
    setButtonsDisabled(false);
    document.getElementById('status-indicator').textContent = '';
    return;
  }

  if (polling) clearInterval(polling);
  polling = setInterval(pollStatus, 500);
}

async function pollStatus() {
  try {
    const resp = await fetch('/status');
    const data = await resp.json();
    renderOutput(data.output || []);
    document.getElementById('sum-passed').textContent = data.passed + ' passed';
    document.getElementById('sum-failed').textContent = data.failed + ' failed';
    document.getElementById('sum-skipped').textContent = data.skipped + ' skipped';
    document.getElementById('sum-timestamp').textContent = data.timestamp || '';
    document.getElementById('summary-text').textContent = data.summary || data.suite || '-';

    if (!data.running) {
      clearInterval(polling);
      polling = null;
      setButtonsDisabled(false);
      document.getElementById('status-indicator').textContent = 'Done';
    }
  } catch(e) { /* ignore transient fetch errors */ }
}

async function stopTests() {
  await fetch('/stop', {method: 'POST'});
  if (polling) { clearInterval(polling); polling = null; }
  setButtonsDisabled(false);
  document.getElementById('status-indicator').textContent = 'Stopped';
}
</script>
</body>
</html>"""


@app.get("/", response_class=HTMLResponse)
def dashboard():
    return DASHBOARD_HTML


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=10099)
