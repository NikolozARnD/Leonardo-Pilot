# Leonardo System Architecture

This document provides diagrams and deep structural explanation of how Leonardo’s subsystems interact.

## 1. High‑Level Overview
```mermaid
graph TD
    UI[React Frontend]
    API[FastAPI Backend]
    GEN[Model Runner]
    NB[NetBox API]
    MCP[MCP Tool Server]

    UI -->|REST /api/*| API
    API --> GEN
    API -->|MCP-first| MCP
    API -->|REST fallback| NB
```

## 2. Frontend Architecture Diagram
```mermaid
graph TD
    App[App.tsx]
    Store[Zustand Store]
    Canvas[React Flow Canvas]
    Catalog[Device Catalog]
    Chat[Chat Generator]

    App --> Store
    Store --> Canvas
    Store --> Catalog
    Store --> Chat
    Chat -->|/api/generate| Backend
```

## 3. Backend Architecture Diagram
```mermaid
graph TD
    Main[main.py]
    Cat[Device Catalog]
    Gen[Generator Stub]
    Projects[Project Manager]
    Netbox[NetBox Module]
    MCP[MCP Tools]
    NB[NetBox REST]

    Main --> Cat
    Main --> Gen
    Main --> Projects
    Main --> Netbox

    Netbox -->|Primary| MCP
    Netbox -->|Fallback| NB
```

## 4. NetBox Flow: Creating a Device
```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as Backend
    participant MCP as MCP Tools
    participant NB as NetBox REST

    FE->>BE: POST /api/netbox/create-device
    BE->>BE: prepare_device() resolves IDs
    BE->>MCP: netbox_create_device
    alt MCP success
        MCP-->>BE: device JSON
    else MCP fails
        BE->>NB: POST /api/dcim/devices/
        NB-->>BE: device JSON
    end
    BE-->>FE: Created device
```

## 5. Docker Architecture
```mermaid
graph TD
    FE[Frontend Container]
    BE[Backend Container]
    NETBOX[NetBox Stack]

    FE -->|443->API proxy| BE
    BE -->|NetBox direct| NETBOX
    BE -->|MCP_NETBOX_URL| MCP[(MCP Server)]
```

## 6. Data Structures
### Device JSON
```
{
  id: string,
  role: string,
  ports: [ { id, family, direction, index } ]
}
```

### Connection JSON
```
{
  from: { device, port },
  to: { device, port }
}
```

