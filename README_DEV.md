# Leonardo Developer Documentation

This document provides a deep technical explanation of Leonardo’s architecture, backend subsystems, frontend design patterns, and NetBox integration logic.

## 1. System Architecture
Leonardo is structured as a two‑service system:
- **Frontend**: Vite + React + TS, served by NGINX in production.
- **Backend**: FastAPI application, providing generation, catalog, project storage, and NetBox integration.

### Backend Layers
1. **API Layer** (`main.py`)
   - /api/catalog
   - /api/generate
   - /api/netbox/* subtree
2. **NetBox Adapter Layer** (`netbox.py`)
   - MCP tool invocations
   - REST fallback
   - High‑reliability semantics for sites, roles, device types, devices, interfaces and cables
3. **Project Manager Layer** (`projects.py`)
   - Manage persistent JSON documents
4. **Model Runner**
   - Generic executor calling `Test.py` (stub) or future LLM wrapper.

## 2. Frontend Architecture
- **Canvas**: React Flow instance
- **Zustand store**: central state
- **Components**:
  - Catalog
  - DeviceNode
  - Chat + generator
  - BOM editors

### Data Flow
1. UI prompts backend
2. Backend validates and returns JSON
3. JSON converted to graph model
4. React Flow updates nodes + edges

## 3. NetBox Subsystem (Deep Dive)
The NetBox module supports:
- Reading: sites, roles, manufacturers, device types, devices, ports
- Creating: sites, locations, manufacturers, device types, device roles, devices, ports, cables
- Resolving ambiguous identifiers across v3/v4
- Normalizing error propagation to frontend

### Call Priority
1. **MCP tool** (e.g., netbox_get_sites)
2. **REST direct GET/POST** if configured
3. **Fallback heuristics** (searching slug/name combinations)

### Cable Handling
Supports both:
- v3 `termination_a_type/id` format
- v4 `a_terminations[]` format

Automatically retries with v4 JSON if v3 is rejected.

## 4. Development Workflow
### Frontend
```bash
npm run dev
```
Hot reload + API proxy.

### Backend
```bash
uvicorn backend.app.main:app --reload
```

### Tests (manual)
- Validate NetBox connectivity
- Validate schema against /schema endpoints
- NetBox registry smoke test:
  - `curl -X POST http://localhost:8000/api/netbox/sync`
  - `curl http://localhost:8000/api/netbox/roles | jq '.results | length'` should report the synced role count

### Local HTTPS (mkcert)
To avoid browser warnings (`net::ERR_CERT_AUTHORITY_INVALID`) when using the HTTPS dev endpoint, generate a locally trusted certificate with mkcert:

1. Install mkcert on your machine (for example, `brew install mkcert nss` on macOS).
2. Run the helper script:
   ```bash
   ./frontend/scripts/mkcert-dev.sh
   ```
3. Restart containers (e.g. `docker compose up -d --build frontend`).
4. Visit https://10.49.10.200:10201

Browser trust depends on running `mkcert -install` (the script does this) so the local mkcert CA is trusted by your OS/browser. The repository includes `frontend/certs/leonardo.crt` and `frontend/certs/leonardo.key`; developers can overwrite them locally as needed.

## 5. Folder Structure
```
backend/
  app/
    main.py
    netbox.py
    projects.py
    schema/
  Leonardo/   # model adapter
frontend/
  src/
    components/
    store/
    App.tsx
```

## 6. Model Integration
Replace `Test.py` and `backend/Leonardo/` with a fine‑tuned model. Ensure runner outputs minimal valid JSON: `{ devices:[], connections:[] }`.

## 7. Coding Standards
- Backend: Pydantic v1, async httpx, strict error bubbling
- Frontend: Functional React, Zustand, TypeScript strict
- Naming: snake_case backend, camelCase frontend
