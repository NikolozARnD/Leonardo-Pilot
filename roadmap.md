# Leonardo Development Roadmap (Detailed Engineering Checklist)

This roadmap provides a deep, structured, developer-ready plan for building Leonardo into a production‑grade broadcast‑engineering design platform. Each section is a **checklist** with clear tasks.

---
# PHASE 0 — Stabilization & Hardening

### 0.1 Backend Reliability
- [ ] Implement structured logging (`logging` module with JSON formatter)
- [ ] Add request ID generation and propagation middleware
- [ ] Log MCP vs REST fallback decisions
- [ ] Add error wrappers for NetBox exceptions
- [ ] Add startup diagnostics (print enabled integrations and config)

### 0.2 Diagnostic Endpoints
- [ ] Extend `/api/health` with:
  - [ ] backend version
  - [ ] MCP connectivity status
  - [ ] NetBox connectivity status (if configured)
- [ ] Add `/api/debug/config` endpoint returning non‑sensitive configuration
- [ ] Add `/api/debug/netbox` endpoint summarizing cached site/location metadata

### 0.3 Test Harness
- [ ] Add `Makefile` with `test-smoke`
- [ ] Create smoke tests using `curl`:
  - [ ] `/api/health`
  - [ ] `/api/catalog`
  - [ ] `/api/generate` (dummy prompt)
  - [ ] `/api/netbox/*` (optional)
- [ ] Add simple GitHub workflow for smoke tests

---
# PHASE 1 — Graph Schema, Validation & Engine

## 1.1 Graph JSON Schema
- [ ] Create `schema/graph_schema_v1.json`
- [ ] Define structure:
  - [ ] `devices[]`
  - [ ] `connections[]`
  - [ ] `policy`
- [ ] Add required fields for devices
- [ ] Add required fields for ports
- [ ] Add required fields for connections
- [ ] Add enums: `family`, `direction`, `policy`
- [ ] Add uniqueness constraints (device IDs, ports per device)

## 1.2 Add `/api/validate-graph`
- [ ] POST endpoint accepting `{ graph: {...} }`
- [ ] Run JSON Schema validation
- [ ] Return list of schema errors
- [ ] Integrate with UI (optional)

## 1.3 Graph Engine Core
Create `graph_engine.py`:

### Parsing & Context Building
- [ ] Implement data classes/models:
  - [ ] Device
  - [ ] Port
  - [ ] Connection
  - [ ] Graph
- [ ] Implement builder: `build_context(graph_json)`
- [ ] Build lookup maps:
  - [ ] `devices_by_id`
  - [ ] `ports_by_device`
  - [ ] adjacency lists
- [ ] Validate referential integrity

### Graph Validation Rules
- [ ] Rule: No missing devices
- [ ] Rule: No missing ports
- [ ] Rule: No duplicated port IDs per device
- [ ] Rule: Port direction compatibility (Output→Input)
- [ ] Rule: Signal family compatibility (SDI↔SDI, etc.)
- [ ] Rule: Prevent fan-out where not allowed
- [ ] Rule: Detect unconnected mandatory ports (optional)

### Graph Engine Integration
- [ ] Call validator after generation
- [ ] Return structured errors if the graph is invalid
- [ ] Do not leak invalid graph to frontend

---
# PHASE 2 — Project Workspace System

## 2.1 Project Schema
- [ ] Create `schema/project_schema_v1.json`
- [ ] Define:
  - [ ] `id`
  - [ ] `name`
  - [ ] `ownerId`
  - [ ] timestamps
  - [ ] `state.graph`
  - [ ] `version`

## 2.2 Project Repository
- [ ] Expand `projects.py` with:
  - [ ] `get_project(id)`
  - [ ] `list_projects(ownerId)`
  - [ ] `save_project(data)`
- [ ] Implement local JSON file storage or SQLite
- [ ] Add locking to prevent concurrent writes

## 2.3 History & Versioning
- [ ] Create `/api/projects/{id}/history`
- [ ] Store snapshots or JSON patches
- [ ] Add undo / redo metadata
- [ ] Provide endpoints:
  - [ ] `undo`
  - [ ] `redo`

---
# PHASE 3 — Device Registry & BOM Engine

# 3.1 Device Registry
- [ ] Create `device_registry.py`
- [ ] Merge:
  - [ ] static catalog
  - [ ] NetBox device types
  - [ ] overrides
- [ ] DeviceRegistry API:
  - [ ] `get_device_type(code)`
  - [ ] `list_device_types(role)`
  - [ ] `validate_ports(device, ports)`
- [ ] Add caching for NetBox metadata

# 3.2 BOM Engine
- [ ] Create `bom.py`
- [ ] Define BOM model:
  - [ ] `devices[]`
  - [ ] `cables[]`
- [ ] Add logic:
  - [ ] Count devices by type
  - [ ] Count cables by family
  - [ ] Map families → cable types
  - [ ] (future) calculate lengths
- [ ] Add `/api/bom` endpoint
- [ ] Integrate with UI

---
# PHASE 4 — NetBox Export & Sync System

# 4.1 Export Planner
- [ ] Create `netbox_export.py`
- [ ] Inputs:
  - [ ] graph
  - [ ] site/location
  - [ ] naming templates
- [ ] Generate plan:
  - [ ] devices to create
  - [ ] ports/interfaces to create
  - [ ] cables to create
  - [ ] conflicts
- [ ] Produce a structured export-plan JSON

# 4.2 Diff & Dry‑Run
- [ ] Add `/api/netbox/export-plan`
- [ ] Compare plan with actual NetBox
- [ ] Identify mismatches:
  - [ ] device exists but inconsistent
  - [ ] missing interfaces
  - [ ] cable mismatches
- [ ] Return summary for UI rendering

# 4.3 Apply Export
- [ ] Add `/api/netbox/apply-export`
- [ ] Execute NetBox operations in deterministic order:
  - [ ] create sites/locations (if needed)
  - [ ] create manufacturers
  - [ ] create device types
  - [ ] create devices
  - [ ] create interfaces
  - [ ] create cables
- [ ] Stop on error, return detailed message
- [ ] (future) include rollback safe-points

---
# PHASE 5 — Layout, Analytics & UX Enhancements

## 5.1 Auto‑Layout Engine
- [ ] Create `layout_engine.py`
- [ ] Implement DAG layout:
  - [ ] Identify sources and sinks
  - [ ] Layer devices by signal flow
  - [ ] Position nodes with spacing rules
- [ ] Add `/api/layout` endpoint
- [ ] Integrate with React Flow frontend

## 5.2 Graph Analytics
- [ ] Add detector module:
  - [ ] Orphan devices
  - [ ] Overloaded inputs
  - [ ] Unused outputs
  - [ ] Potential cable family mismatches
- [ ] Add `/api/analytics` endpoint
- [ ] UI: Display warnings panel

## 5.3 Performance Optimizations
- [ ] Cache device registry lookups
- [ ] Cache NetBox metadata requests
- [ ] Add pagination for large device catalogs
- [ ] Add lazy loading for large graphs

---
# PHASE 6 — Generation Orchestrator (LLM Guardrails)

## 6.1 Orchestrator Framework
- [ ] Add module `generation_orchestrator.py`
- [ ] Steps:
  - [ ] Build system prompt
  - [ ] Call model or stub script
  - [ ] Attempt JSON parsing
  - [ ] Attempt JSON repair
  - [ ] Run JSON Schema
  - [ ] Run graph validation
  - [ ] Return structured response

## 6.2 Error‑First Generation
- [ ] On generation failure, return:
  ```json
  {
    "ok": false,
    "errors": [...],
    "partialGraph": {...}
  }
  ```
- [ ] Provide UI guidance messages

## 6.3 Contextual Generation
- [ ] Pass current project graph as context
- [ ] Enable incremental generation:
  - [ ] “Add 5 more cameras and connect them”

---
# PHASE 7 — User/Role System (Future)

- [ ] Add users table
- [ ] Add API keys or JWT authentication
- [ ] Add project-level permissions
- [ ] Add audit logs for NetBox sync operations

---
# PHASE 8 — Monitoring, Metrics & Observability

- [ ] Add `/metrics` endpoint (Prometheus format)
- [ ] Track:
  - [ ] Graph size distribution
  - [ ] Validation errors
  - [ ] Export attempts
  - [ ] NetBox failures
- [ ] Optional: integrate Sentry

---
# END OF ROADMAP

This list can now serve as a project plan or GitHub issue tracker. Each phase builds toward a fully production‑ready engineering design system.

