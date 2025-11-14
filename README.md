# Leonardo

Leonardo is a full‑stack platform for designing, validating, and exporting broadcast‑engineering signal‑flow diagrams. It integrates a React + TypeScript UI, a FastAPI backend, and optional deep NetBox integration (via MCP tools or REST fallback). This document is a public‑facing overview suitable for general users or engineering stakeholders.

## Key Features

### Visual Broadcast Designer
- Canvas-based editor for devices, ports, and signal paths.
- Drag‑and‑drop device catalog.
- Real‑time layout updates.

### Automated Structure Generation
- Prompt-driven JSON generation (LLM‑ready backend stub included).
- Mechanism for future fine‑tuned model integration.

### NetBox Integration (Optional)
- Create/read/update assets directly in NetBox.
- MCP-first approach with REST fallback.

### Frontend
- React + Vite + Tailwind.
- Lightweight, fast development workflow.

### Backend
- FastAPI service exposing catalog, generation, and NetBox export routes.
- Extensible model runner.

## Getting Started

### Requirements
- Python 3.11+
- Node.js 18+
- Optional: Docker & NetBox instance

### Installation
```bash
# Backend
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Frontend
cd frontend
npm install
npm run dev
```

### Running Backend
```bash
uvicorn backend.app.main:app --host 0.0.0.0 --port 10001
```

## Docker Deployment
```
docker-compose up --build
```
- Frontend on port 10201
- Backend on port 10001

## License
MIT

