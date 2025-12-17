# Leonardo

Leonardo is a full‑stack platform for designing, validating, and exporting broadcast‑engineering signal‑flow diagrams. It combines a TypeScript/React frontend with a FastAPI backend so teams can model devices, ports, and cabling, generate topologies from prompts, and export results to NetBox when available.

## What problems it solves
- **Visual authoring for broadcast signal chains**: Canvas tools to place devices, define ports, and describe signal paths.
- **Generation and validation**: Backend services check diagram structure and can stub in model‑generated JSON for rapid iteration.
- **NetBox connectivity (optional)**: Synchronize devices, ports, and cables with an existing NetBox instance using MCP tools first, then REST as a fallback.

## Architecture (high level)
Leonardo is a two‑service system (React frontend + FastAPI backend) with an optional model runner and NetBox adapter. The frontend communicates with the backend over REST (`/api/*`). The backend orchestrates catalog data, project storage, model execution, and NetBox operations. See [ARCHITECTURE.md](./ARCHITECTURE.md) for diagrams and deeper component relationships.

## Project structure
- `frontend/`: Vite + React + TypeScript UI (React Flow canvas, catalog, chat/generator, BOM editors) with Zustand for state.
- `backend/`: FastAPI application exposing catalog, generation, project, and NetBox routes.
- `backend/Leonardo/` and `Test.py`: Model runner stub used by the backend to execute Leonardo model logic or future fine‑tuned replacements.
- `docker-compose.yml`: Multi‑service stack for frontend, backend, and supporting services.

## Running locally (non‑Docker)
Requirements: Python 3.11+, Node.js 18+, and optionally a NetBox instance if you want integration testing.

1) **Backend**
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --host 0.0.0.0 --port 10001
```

2) **Frontend** (in a new shell)
```bash
cd frontend
npm install
npm run dev
```
The dev server proxies API calls to the backend.

## Running locally (Docker)
Docker Compose brings up the frontend and backend together (plus any configured NetBox dependencies).

```bash
docker compose down -v  # use this if you change database credentials to reset volumes
docker compose up --build
```
- Frontend: http://localhost:10201
- Backend: http://localhost:10001
- PostgreSQL: http://localhost:12345 (exposed for local tools)

The backend now defaults to PostgreSQL when `USE_DB=1` (set in `docker-compose.yml`).
You can point at any Postgres 14+ instance by overriding `DATABASE_URL`.
To keep credentials in sync, set `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` in `.env`
—`docker-compose.yml` now expands those values for both the database container and the backend
connection string.
To migrate existing on-disk projects into the database, run:

```bash
USE_DB=1 DATABASE_URL=postgresql+psycopg2://leonardo:leonardo@localhost:5432/leonardo \\
  python -m backend.app.scripts.migrate_json_to_db
```

To upgrade an existing PostgreSQL volume to the latest schema, apply the
Alembic migrations:

```bash
USE_DB=1 DATABASE_URL=postgresql+psycopg2://leonardo:leonardo@localhost:5432/leonardo \\
  python -m backend.app.scripts.migrate_db
```

When running under Docker Compose, target the in-cluster database directly:

```bash
docker compose exec backend bash -c "USE_DB=1 DATABASE_URL=postgresql+psycopg2://${POSTGRES_USER:-leonardo}:${POSTGRES_PASSWORD:-leonardo}@leonardo-postgres:5432/${POSTGRES_DB:-leonardo} python -m backend.app.scripts.migrate_db"
```

## How the pieces fit together
- **Frontend**: React application that renders the canvas editor, catalog browser, and chat/generator UI. State is centralized in a Zustand store and synced with backend responses.
- **Backend**: FastAPI service that serves catalog data, manages project JSON, validates/generates diagrams, and exposes `/api/netbox/*` endpoints for external sync.
- **NetBox**: Optional destination/source of truth. The backend prefers invoking MCP NetBox tools and falls back to direct NetBox REST calls when configured.
- **Leonardo (model)**: The backend’s model runner stub (`Test.py` and `backend/Leonardo/`) executes or proxies generation logic. Teams can swap in a fine‑tuned model as long as it returns the expected JSON schema consumed by the backend and frontend.

## Licensing
MIT
