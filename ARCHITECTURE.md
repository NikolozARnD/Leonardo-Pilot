# Leonardo System Architecture

This document describes the current implementation of Leonardo across the frontend, backend, model runner, and NetBox integration. It favors developer-facing details over roadmap or marketing language.

## Component Overview

- **Frontend (React + Vite + TypeScript)**
  - Primary entry in `frontend/src/App.tsx` orchestrates canvases, NetBox-driven rack layout, and API calls.
  - State is handled with React hooks and a small Zustand store (`frontend/src/store/useStore.ts`).
  - Visualization is split between a **Master Canvas** (physical/rack view) and multiple **Layer Canvases** (signal types such as video, audio, power).
- **Backend (FastAPI)**
  - Main entry is `backend/app/main.py`; exposes REST routes under `/api/*` for catalog, generation, layout, analytics, BOM, project management, users, and NetBox operations.
  - Graph validation/layout/analytics live in `backend/app/graph_engine.py`, `layout_engine.py`, and `analytics.py`.
  - NetBox bridge lives in `backend/app/netbox.py` with export planning in `netbox_export.py`.
- **Model Runner**
  - `backend/app/model_runner.py` loads a fine-tuned causal LLM (Mistral-7B base + adapter) with 4-bit quantization and exposes it as a callable graph generator.
  - `backend/app/generation_orchestrator.py` builds prompts, validates schema, optionally enriches with NetBox context, and calls either the in-process runner or an OpenAI-compatible runner (`backend/openai_runner.py` or `backend/Test.py`).
- **NetBox / MCP**
  - MCP tools are the preferred transport for NetBox CRUD. REST calls to a NetBox instance are used as a fallback when MCP is unavailable or errors.
  - Environment variables such as `MCP_NETBOX_URL`, `USE_MCP_FOR_NETBOX`, `NETBOX_DIRECT_BASE`, and `NETBOX_TOKEN` control which path is used at runtime.

## End-to-End Data Flow

```mermaid
flowchart LR
    FE[Frontend (App.tsx)] -->|REST /api/*| BE[FastAPI backend]
    BE -->|LLM prompt->graph| LLM[Model runner]
    BE -->|MCP tools
netbox_*| MCP[MCP NetBox bridge]
    BE -->|REST fallback
/api/dcim/*| NB[NetBox API]
    FE <-.-|Project + graph JSON| BE
```

1. The frontend issues REST calls for catalog (`/api/catalog`), generation (`/api/generate`), validation/layout/analytics (`/api/validate-graph`, `/api/layout`, `/api/analytics`), BOM (`/api/bom`), projects (`/api/projects/*`), and NetBox actions (`/api/netbox/*`).
2. The backend validates incoming graphs against `schema/graph_schema_v1.json` and the graph engine before processing.
3. Generation requests are orchestrated through the model runner; partial graphs and raw model output are returned when available.
4. NetBox-related routes first attempt an MCP tool call (logged via `netbox.py`), then fall back to direct NetBox REST calls with retries and structured error reporting.
5. Export planning (`/api/netbox/export-plan` etc.) maps the in-memory graph to NetBox devices/interfaces/cables and records conflicts before writes.

## Canvas Model

- **Master Canvas (Physical/Rack view)**
  - Maintains the authoritative list of devices and their NetBox placement snapshot (`netbox` metadata on each device). Racks and slots are stored in `RackLayoutState` (`frontend/src/lib/racks.ts`).
  - Rack layout can be edited directly in `MasterCanvas` and synchronized with NetBox metadata (site, location, rack, face, U positions).
- **Layer Canvases (Signal views)**
  - Each layer (video, audio, network, power, etc.) holds its own `GraphState` with device placements and connections specific to that signal domain.
  - Devices are copied from the Master Canvas when assigned to a layer; positioning defaults to a grid per layer for clarity.

### Rack Layout as Source of Truth

- The rack layout (`RackLayoutState` in App state) is treated as the canonical physical placement. A periodic sync updates every graph’s devices with a NetBox snapshot derived from the rack layout (`buildNetboxSnapshot` + `syncNetboxPlacementFromRackLayout` in `App.tsx`).
- When racks are cleared or rebuilt (e.g., loading a project), the rack layout is reconstructed from persisted state and re-applied to all canvases.

### Device Graph Synchronization

- **Master superset enforcement:** `ensureDeviceInMaster` and related helpers guarantee any device added on a layer also exists on the Master Canvas. Deleting from the Master removes the device and its connections across all layers (`removeDeviceEverywhere`).
- **Layer assignment:** Assigning a device to a layer clones the Master device (including NetBox metadata) into that layer’s graph without altering the Master record.
- **Validation hooks:** Before layout/analytics/BOM requests, graphs are validated against the shared schema to keep canvases consistent with backend expectations.

## NetBox Integration Paths

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as FastAPI /api/netbox/*
    participant MCP as MCP Tool Server
    participant NB as NetBox REST

    FE->>BE: NetBox action (e.g., list racks, create device, export plan)
    alt MCP enabled
        BE->>MCP: netbox_* tool call
        MCP-->>BE: Result JSON
        BE-->>FE: Response (logged as MCP served)
    else REST fallback or error
        BE->>NB: REST call with Token
        NB-->>BE: Result or error
        BE-->>FE: Response (fallback logged)
    end
```

- MCP responses are unwrapped and returned directly; REST fallback includes retry/backoff and propagates structured `NetBoxError` payloads.
- Export operations generate an `ExportPlan` (devices, interfaces, cables, conflicts) before any writes, allowing the UI to preview and reconcile differences.

## Model and Backend Processing

- The model runner stays warm via a FastAPI startup hook and is cached in-process for subsequent generations.
- Graph-level services (layout, analytics, BOM) operate on the submitted graph after validation and do not depend on the LLM.
- Observability hooks (Prometheus metrics under `/metrics`, logging, Sentry initialization) are wired in `main.py` to capture request IDs, validation errors, and NetBox events.
