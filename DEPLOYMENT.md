# Leonardo Deployment Guide

This guide covers all deployment scenarios: local, Docker, production, and integration with NetBox.

---
## 1. Local Development Deployment

### Backend
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --port 10001
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```
Frontend automatically proxies to `http://localhost:10001`.

---
## 2. Environment Variables

| Variable | Required | Description |
|---------|----------|-------------|
| BACKEND_PORT | Optional | Defaults to 10001 |
| MCP_NETBOX_URL | Optional | URL of MCP tool server |
| NETBOX_DIRECT_BASE | Optional | NetBox REST API base URL |
| NETBOX_TOKEN | Optional | Token for REST fallback |
| NEXT_PUBLIC_BACKEND_URL | Yes (frontend) | Backend root URL |

If using NetBox integration, either MCP or REST fallback must be configured.

---
## 3. Docker Deployment

### Build + Run
```bash
docker-compose up --build -d
```

Projects are stored on the host under `/opt/Projects`, mounted into the backend
container at `/projects`. The FastAPI process runs as UID `1001`; ensure the
host directory is writable by that user before starting the stack.

### Exposed Ports
| Service | Port | Description |
|---------|------|-------------|
| Backend | 10001 | FastAPI API |
| Frontend | 10201 | HTTPS via NGINX |

### Docker Networks
`docker-compose.override.yml` attaches backend to NetBox’s docker network:
```yaml
networks:
  netbox_default:
    external: true
```
This enables direct API access to NetBox.

---
## 4. Production Deployment

### Backend
- Runs as a Python 3.11 slim container
- Starts via uvicorn
- `backend/Leonardo/` model folder included in build

### Frontend
- Built with Vite
- Served from NGINX container
- TLS certs stored in `frontend/certs/`

Ensure DNS directs your public domain to the frontend container.

---
## 5. NetBox Connectivity Testing
### MCP Mode
```bash
curl http://localhost:10001/api/netbox/mcp/health
```

### REST Fallback Mode
```bash
curl http://localhost:10001/api/netbox/sites
```
Expect JSON lists.

---
## 6. Troubleshooting

### Symptom: “NetBox direct not configured”
Cause: NETBOX_DIRECT_BASE or NETBOX_TOKEN missing.

### Symptom: Cables fail to create
Cause: Wrong v3/v4 schema. Backend will auto-transform—check logs.

### Symptom: MCP not reachable
Check:
- MCP_NETBOX_URL correctness
- MCP server logs

---
## 7. CI/CD Notes
- Run `npm run build` for frontend
- Build Docker images
- Push to registry
- Deploy via Compose, Swarm, or Kubernetes

