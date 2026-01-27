# Leonardo Developer Guide

This comprehensive guide explains how Leonardo is architected, how all components interconnect, and provides detailed technical documentation for developers working on the platform.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Technology Stack](#technology-stack)
3. [Project Structure](#project-structure)
4. [Frontend Architecture](#frontend-architecture)
5. [Backend Architecture](#backend-architecture)
6. [Database Models](#database-models)
7. [API Reference](#api-reference)
8. [NetBox Integration](#netbox-integration)
9. [Modal System](#modal-system)
10. [State Management](#state-management)
11. [Canvas System](#canvas-system)
12. [Authentication System](#authentication-system)
13. [Generation Pipeline](#generation-pipeline)
14. [Configuration](#configuration)
15. [Development Setup](#development-setup)
16. [Testing](#testing)
17. [Deployment](#deployment)

---

## Architecture Overview

Leonardo is a full-stack broadcast engineering platform following a client-server architecture:

```
┌─────────────────────────────────────────────────────────────────┐
│                         FRONTEND                                 │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────────────┐    │
│  │  React Flow │  │   Zustand    │  │    React Components │    │
│  │   Canvas    │  │    Store     │  │    (Modals, Panels) │    │
│  └─────────────┘  └──────────────┘  └─────────────────────┘    │
└────────────────────────────┬────────────────────────────────────┘
                             │ REST API (/api/*)
┌────────────────────────────┴────────────────────────────────────┐
│                         BACKEND                                  │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────────────┐    │
│  │   FastAPI   │  │  SQLAlchemy  │  │   Graph Engine      │    │
│  │   Routes    │  │     ORM      │  │   (Validation)      │    │
│  └─────────────┘  └──────────────┘  └─────────────────────┘    │
│                             │                                    │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────────────┐    │
│  │   NetBox    │  │  Generation  │  │   Network Config    │    │
│  │  Connector  │  │ Orchestrator │  │   (Ansible Gen)     │    │
│  └─────────────┘  └──────────────┘  └─────────────────────┘    │
└────────────────────────────┬────────────────────────────────────┘
                             │
          ┌──────────────────┼──────────────────┐
          │                  │                  │
   ┌──────▼──────┐   ┌───────▼──────┐   ┌──────▼──────┐
   │  PostgreSQL │   │    NetBox    │   │  MCP Server │
   │  (Projects) │   │  (Inventory) │   │  (Optional) │
   └─────────────┘   └──────────────┘   └─────────────┘
```

### High-Level Data Flow

1. **User Interaction** → React components capture user actions
2. **State Update** → Zustand store updates local state
3. **API Request** → Frontend calls backend REST endpoints
4. **Business Logic** → Backend processes request (validation, generation, sync)
5. **Persistence** → Data saved to PostgreSQL or synced to NetBox
6. **Response** → Backend returns result to frontend
7. **UI Update** → React re-renders with new state

---

## Technology Stack

### Frontend
| Technology | Version | Purpose |
|------------|---------|---------|
| React | 18.2.x | UI framework |
| TypeScript | 5.x | Type safety |
| Vite | 5.x | Build tool and dev server |
| React Flow | 11.x | Canvas rendering |
| Zustand | 4.x | State management |
| Tailwind CSS | 3.3.x | Styling |
| React Icons | 4.12.x | Icon library |

### Backend
| Technology | Version | Purpose |
|------------|---------|---------|
| Python | 3.11+ | Runtime |
| FastAPI | 0.100+ | Web framework |
| SQLAlchemy | 2.x | ORM |
| PostgreSQL | 14+ | Primary database |
| Alembic | 1.x | Migrations |
| Pydantic | 2.x | Data validation |
| bcrypt | - | Password hashing |

### Infrastructure
| Technology | Purpose |
|------------|---------|
| Docker | Containerization |
| Docker Compose | Multi-service orchestration |
| Prometheus | Metrics collection |
| Sentry | Error tracking |

---

## Project Structure

```
Leonardo/
├── frontend/                    # React application
│   ├── src/
│   │   ├── App.tsx             # Main application component
│   │   ├── main.tsx            # Entry point
│   │   ├── components/
│   │   │   ├── Canvas.tsx      # Signal editor canvas (178KB)
│   │   │   ├── MasterCanvas.tsx # Physical rack canvas (170KB)
│   │   │   ├── Chat.tsx        # AI generation UI
│   │   │   ├── PropertiesTab.tsx # Device properties
│   │   │   ├── SotDbPanel.tsx  # SoT-DB management (106KB)
│   │   │   ├── modals/         # 27 modal components
│   │   │   ├── common/         # Reusable UI components
│   │   │   └── layout/         # Layout wrappers
│   │   ├── lib/                # Utility functions
│   │   ├── hooks/              # Custom React hooks
│   │   ├── store/              # Zustand store definitions
│   │   └── docs/               # Documentation files
│   ├── package.json
│   └── vite.config.ts
│
├── backend/
│   ├── app/
│   │   ├── main.py             # FastAPI application entry
│   │   ├── projects.py         # Project routes (1,087 lines)
│   │   ├── netbox.py           # NetBox integration (8,777 lines)
│   │   ├── netbox_export.py    # Export planning (47,767 lines)
│   │   ├── network_config.py   # Ansible generation (647 lines)
│   │   ├── generation_orchestrator.py  # LLM pipeline (31,178 lines)
│   │   ├── users_api.py        # User routes
│   │   ├── users.py            # User model
│   │   ├── device_registry.py  # Catalog resolver
│   │   ├── graph_engine.py     # Graph validation
│   │   ├── analytics.py        # Graph analysis
│   │   ├── bom.py              # BOM generation
│   │   ├── db/
│   │   │   ├── models.py       # SQLAlchemy models
│   │   │   ├── engine.py       # Database connection
│   │   │   └── repositories/   # Data access layer
│   │   ├── sotdb/
│   │   │   ├── router.py       # SoT-DB API (1,320 lines)
│   │   │   ├── models.py       # SoT-DB schemas
│   │   │   └── repository.py   # SoT-DB queries
│   │   ├── schema/
│   │   │   └── graph_schema_v1.json
│   │   └── migrations/         # Alembic migrations
│   ├── requirements.txt
│   └── openai_runner.py        # LLM runner
│
├── docker-compose.yml          # Service definitions
├── docker-compose.override.yml # Local overrides
├── .env                        # Environment variables
├── alembic.ini                 # Migration config
├── README.md
└── ARCHITECTURE.md
```

---

## Frontend Architecture

### Application Entry Point

**main.tsx** bootstraps the React application:
```typescript
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

### App.tsx Structure

The main `App.tsx` (4000+ lines) orchestrates:

1. **State Initialization**
   - Canvas mode state
   - Project state
   - User authentication state
   - UI persistence (viewport, selections)

2. **Layout Composition**
   - Header bar (user info, help, logout)
   - Collapsible left panel (tools, equipment)
   - Central canvas area
   - Collapsible right panel (properties)
   - Bottom chat panel

3. **Event Handlers**
   - Canvas interactions
   - Device operations
   - Connection management
   - Modal triggers

### Component Hierarchy

```
App.tsx
├── Header
│   ├── ToolbarComponent
│   ├── UserInfo
│   ├── HelpButton
│   └── LogoutButton
├── CollapsiblePanel (left)
│   ├── ModeToolbar
│   ├── EquipmentCatalog
│   └── LayerControls
├── CanvasArea
│   ├── MasterCanvas
│   └── Canvas (per layer)
├── CollapsiblePanel (right)
│   └── PropertiesTab
├── ChatPanel
│   └── Chat
└── Modals (27 modal components)
```

### Key Components

#### Canvas.tsx (Signal Editor)
The primary canvas component using React Flow:

```typescript
// Key features:
- Node rendering (devices)
- Edge rendering (connections)
- Custom node types
- Custom edge types
- Interaction handlers
- Viewport controls
```

**Node Data Structure:**
```typescript
interface DeviceNode {
  id: string;
  type: "device";
  data: {
    device: Device;
    selected: boolean;
    onSelect: () => void;
  };
  position: { x: number; y: number };
}
```

#### MasterCanvas.tsx (Rack Layout)
Physical infrastructure view:

```typescript
// Key features:
- Rack visualization
- Device positioning
- U-position calculation
- NetBox metadata sync
- Drag-and-drop placement
```

#### PropertiesTab.tsx
Device property inspector and editor:

```typescript
// Displays and edits:
- Device metadata
- Port configurations
- Connection details
- NetBox sync status
```

---

## Backend Architecture

### FastAPI Application Structure

**main.py** initializes the FastAPI app:

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Leonardo Backend")

# Middleware
app.add_middleware(CORSMiddleware, ...)

# Route registration
app.include_router(projects_router)
app.include_router(users_router)
app.include_router(netbox_router)
app.include_router(sotdb_router)
```

### Route Modules

| Module | File | Purpose |
|--------|------|---------|
| Projects | `projects.py` | Project CRUD, sharing, history |
| Users | `users_api.py` | Authentication, user management |
| NetBox | `netbox.py` | NetBox integration endpoints |
| SoT-DB | `sotdb/router.py` | Internal registry API |
| Network | `network_config.py` | Ansible generation |

### Request Flow

```
Request → Middleware → Route Handler → Service Layer → Repository → Database
                                              ↓
                                        Business Logic
                                        (Validation, Generation)
                                              ↓
Response ← Serialization ← Service Layer ←─────┘
```

### Dependency Injection

FastAPI dependencies provide:
- Database sessions
- Current user context
- Request validation
- Authentication checks

```python
@router.get("/projects")
async def list_projects(
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ...
```

---

## Database Models

### Core Models (backend/app/db/models.py)

#### Project Model
```python
class Project(Base):
    __tablename__ = "projects"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    name: Mapped[str]
    owner_id: Mapped[str]
    shared_with: Mapped[list] = mapped_column(JSONB, default=[])
    created_at: Mapped[datetime]
    updated_at: Mapped[datetime]
    revision: Mapped[int] = mapped_column(default=1)

    # Relationships
    state: Mapped["ProjectState"] = relationship(back_populates="project")
    devices: Mapped[list["Device"]] = relationship(back_populates="project")
```

#### ProjectState Model
```python
class ProjectState(Base):
    __tablename__ = "project_states"

    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    state_json: Mapped[dict] = mapped_column(JSONB)  # Full canvas state
    updated_at: Mapped[datetime]
```

#### Device Model
```python
class Device(Base):
    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(primary_key=True)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id"))
    type: Mapped[str]
    role: Mapped[str]
    manufacturer: Mapped[str]
    model: Mapped[str]
    device_type_slug: Mapped[str]
    color: Mapped[str]
    x: Mapped[float]
    y: Mapped[float]
    w: Mapped[float]
    h: Mapped[float]
    netbox_device_id: Mapped[int | None]
    last_netbox_sync_at: Mapped[datetime | None]

    # Relationships
    project: Mapped["Project"] = relationship(back_populates="devices")
    ports: Mapped[list["Port"]] = relationship(back_populates="device")
```

#### Port Model
```python
class Port(Base):
    __tablename__ = "ports"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id"))
    name: Mapped[str]
    type: Mapped[str]  # interface, rear_port, front_port, power_port
    direction: Mapped[str]  # Input, Output
    comment_in: Mapped[str | None]
    comment_out: Mapped[str | None]
    source: Mapped[str]  # "leonardo" | "netbox"
    netbox_object_type: Mapped[str | None]
    netbox_object_id: Mapped[int | None]
```

### SoT-DB Models (backend/app/sotdb/models.py)

Leonardo's internal registry mirrors NetBox schema:

```python
class SotSite(Base):
    __tablename__ = "sot_sites"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    slug: Mapped[str]
    description: Mapped[str | None]
    physical_address: Mapped[str | None]
    latitude: Mapped[float | None]
    longitude: Mapped[float | None]
    status: Mapped[str]

    # Relationships
    locations: Mapped[list["SotLocation"]] = relationship()
    racks: Mapped[list["SotRack"]] = relationship()
    devices: Mapped[list["SotDevice"]] = relationship()

class SotLocation(Base):
    __tablename__ = "sot_locations"
    id: Mapped[int]
    name: Mapped[str]
    slug: Mapped[str]
    site_id: Mapped[int]
    parent_id: Mapped[int | None]  # Hierarchical
    status: Mapped[str]

class SotRack(Base):
    __tablename__ = "sot_racks"
    id: Mapped[int]
    name: Mapped[str]
    slug: Mapped[str]
    site_id: Mapped[int]
    location_id: Mapped[int | None]
    u_height: Mapped[int] = 42
    width: Mapped[str | None]
    status: Mapped[str]

class SotDevice(Base):
    __tablename__ = "sot_devices"
    id: Mapped[int]
    name: Mapped[str]
    device_type_id: Mapped[int]
    role_id: Mapped[int]
    site_id: Mapped[int]
    location_id: Mapped[int | None]
    rack_id: Mapped[int | None]
    position: Mapped[int | None]  # Rack U position
    face: Mapped[str | None]  # front, rear
    status: Mapped[str]
    serial: Mapped[str | None]
    asset_tag: Mapped[str | None]

class SotCable(Base):
    __tablename__ = "sot_cables"
    id: Mapped[int]
    label: Mapped[str]
    type: Mapped[str]
    status: Mapped[str]
    color: Mapped[str | None]
    length: Mapped[float | None]
    termination_a_type: Mapped[str]  # Polymorphic
    termination_a_id: Mapped[int]
    termination_b_type: Mapped[str]
    termination_b_id: Mapped[int]
```

### Database Migrations

Using Alembic for schema migrations:

```bash
# Create migration
alembic revision --autogenerate -m "description"

# Apply migrations
alembic upgrade head

# Rollback
alembic downgrade -1
```

---

## API Reference

### Main Endpoints (main.py)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/metrics` | Prometheus metrics |
| GET | `/api/catalog` | Device catalog with filters |
| POST | `/api/generate` | Generate graph from prompt |
| POST | `/api/validate-graph` | Validate graph structure |
| POST | `/api/layout` | Compute visual layout |
| POST | `/api/analytics` | Analyze graph topology |
| POST | `/api/bom` | Generate bill of materials |
| GET | `/api/audit` | Audit log (admin only) |

### Project Endpoints (projects.py)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/projects` | List user's projects |
| POST | `/api/projects` | Create project |
| GET | `/api/projects/{id}` | Get project details |
| PATCH | `/api/projects/{id}` | Update project |
| DELETE | `/api/projects/{id}` | Delete project |
| POST | `/api/projects/{id}/share` | Share project |
| GET | `/api/projects/{id}/presence` | Get active users |
| POST | `/api/projects/{id}/presence` | Update presence |
| POST | `/api/projects/{id}/history/undo` | Undo change |
| POST | `/api/projects/{id}/history/redo` | Redo change |
| GET | `/api/projects/{id}/cables` | List cables |
| POST | `/api/projects/{id}/cables` | Create cable |
| PATCH | `/api/projects/{id}/cables/{label}` | Rename cable |
| GET | `/api/projects/{id}/export` | Export project JSON |
| POST | `/api/projects/import` | Import project JSON |

### User Endpoints (users_api.py)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/users/register` | Register user |
| POST | `/api/users/login` | Authenticate |
| GET | `/api/users/me` | Current user info |
| GET | `/api/users` | List users (admin) |

### NetBox Endpoints (netbox.py)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/netbox/mcp/tools` | List MCP tools |
| GET | `/api/netbox/mcp/health` | MCP health |
| GET | `/api/netbox/sites` | List sites |
| POST | `/api/netbox/sites` | Create site |
| GET | `/api/netbox/locations` | List locations |
| POST | `/api/netbox/locations` | Create location |
| GET | `/api/netbox/racks` | List racks |
| POST | `/api/netbox/racks` | Create rack |
| PATCH | `/api/netbox/racks/{id}` | Update rack |
| GET | `/api/netbox/roles` | List device roles |
| GET | `/api/netbox/manufacturers` | List manufacturers |
| POST | `/api/netbox/manufacturers` | Create manufacturer |
| GET | `/api/netbox/device-types` | List device types |
| POST | `/api/netbox/device-types` | Create device type |
| PATCH | `/api/netbox/device-types/{id}` | Update device type |
| POST | `/api/netbox/device-types/{id}/bays` | Add module bays |
| GET | `/api/netbox/module-types` | List module types |
| GET | `/api/netbox/bays/parents` | Devices with bays |
| GET | `/api/netbox/bays/{device_id}` | Get device bays |
| POST | `/api/netbox/bays/install` | Install child device |
| POST | `/api/netbox/devices/import` | Import device |
| POST | `/api/netbox/sync` | Sync graph to NetBox |
| GET | `/api/netbox/preview-sync` | Preview sync plan |
| GET | `/api/netbox/devices-by-site` | Devices by site |
| GET | `/api/netbox/device/{id}/ports` | Get device ports |
| GET | `/api/netbox/device-type-components/{id}` | Device components |

### SoT-DB Endpoints (sotdb/router.py)

Full CRUD for all entities:

**Sites**: `/api/sotdb/sites`
**Locations**: `/api/sotdb/locations`
**Racks**: `/api/sotdb/racks`
**Manufacturers**: `/api/sotdb/manufacturers`
**Roles**: `/api/sotdb/roles`
**Device Types**: `/api/sotdb/device-types`
**Devices**: `/api/sotdb/devices`
**Interfaces**: `/api/sotdb/interfaces`
**Rear Ports**: `/api/sotdb/rear-ports`
**Front Ports**: `/api/sotdb/front-ports`
**Cables**: `/api/sotdb/cables`
**Network Switches**: `/api/sotdb/network-switches`

### Network Config Endpoints (network_config.py)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/generate-ansible` | Generate Ansible playbooks |
| POST | `/api/validate-network-config` | Validate configuration |

---

## NetBox Integration

### Integration Architecture

Leonardo uses a dual-mode approach for NetBox operations:

```
┌─────────────────────────────────────────────────────────────┐
│                    Leonardo Backend                          │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              NetBox Integration Layer                │   │
│  │  ┌─────────────┐         ┌────────────────────┐    │   │
│  │  │   MCP Mode  │  ───▶   │  MCP Server        │    │   │
│  │  │  (Primary)  │         │  (mcp-netbox:8090) │    │   │
│  │  └─────────────┘         └────────────────────┘    │   │
│  │         │                                           │   │
│  │         │ (fallback on error)                       │   │
│  │         ▼                                           │   │
│  │  ┌─────────────┐         ┌────────────────────┐    │   │
│  │  │  REST Mode  │  ───▶   │  NetBox REST API   │    │   │
│  │  │ (Fallback)  │         │  (netbox:10300)    │    │   │
│  │  └─────────────┘         └────────────────────┘    │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### MCP Tool Protocol

MCP (Model Context Protocol) tools provide structured NetBox operations:

```python
# MCP tool invocation
async def call_mcp_tool(tool_name: str, arguments: dict):
    response = await httpx.post(
        f"{MCP_NETBOX_URL}/tools/{tool_name}",
        json={"arguments": arguments},
        headers={"Authorization": f"Token {MCP_NETBOX_TOKEN}"}
    )
    return response.json()

# Available tools
AVAILABLE_MCP_TOOLS = [
    "netbox_list_sites",
    "netbox_list_locations",
    "netbox_list_racks",
    "netbox_list_devices",
    "netbox_create_device",
    "netbox_update_device",
    ...
]
```

### REST Fallback

When MCP fails or is unavailable:

```python
async def netbox_rest_call(endpoint: str, method: str = "GET", data: dict = None):
    url = f"{NETBOX_DIRECT_BASE}/api/{endpoint}"
    headers = {
        "Authorization": f"Token {NETBOX_TOKEN}",
        "Content-Type": "application/json"
    }

    async with httpx.AsyncClient() as client:
        if method == "GET":
            response = await client.get(url, headers=headers)
        elif method == "POST":
            response = await client.post(url, headers=headers, json=data)
        # ... etc

    return response.json()
```

### Export Workflow

The export pipeline (netbox_export.py - 47,767 lines):

```python
class NetBoxExportPlan:
    """Plans and executes NetBox exports."""

    def build_plan(self, graph: dict, options: ExportOptions) -> ExportPlan:
        """
        1. Analyze graph devices and connections
        2. Map to NetBox entities
        3. Detect conflicts with existing data
        4. Build ordered operation list
        """
        plan = ExportPlan()

        for device in graph["devices"]:
            if self.device_exists_in_netbox(device):
                plan.add_update(device)
            else:
                plan.add_create(device)

        for connection in graph["connections"]:
            plan.add_cable(connection)

        return plan

    def preview(self, plan: ExportPlan) -> PreviewResult:
        """Return preview without committing."""
        return PreviewResult(
            creates=plan.creates,
            updates=plan.updates,
            conflicts=plan.conflicts
        )

    async def execute(self, plan: ExportPlan) -> ExecuteResult:
        """Commit plan to NetBox with retries."""
        results = []
        for op in plan.operations:
            result = await self.execute_operation(op)
            results.append(result)
        return ExecuteResult(results)
```

### Port Type Mapping

Leonardo ports map to NetBox port types:

| Leonardo Type | NetBox Object | NetBox Type |
|---------------|---------------|-------------|
| interface | Interface | 1000base-t, virtual |
| rear_port | Rear Port | bnc, xlr-3, sdi |
| front_port | Front Port | bnc, xlr-3, sdi |
| power_port | Power Port | iec-60320-c13 |

### Registry Synchronization

Keep local registry in sync with NetBox:

```python
async def sync_registry_from_netbox():
    """Pull NetBox data into local registry cache."""

    sites = await netbox_list_sites()
    for site in sites:
        await upsert_registry_site(site)

    manufacturers = await netbox_list_manufacturers()
    for mfr in manufacturers:
        await upsert_registry_manufacturer(mfr)

    device_types = await netbox_list_device_types()
    for dt in device_types:
        await upsert_registry_device_type(dt)
```

---

## Modal System

### Modal Architecture

Leonardo uses 27 modal components for complex operations:

```typescript
// Modal pattern
interface ModalProps {
  open: boolean;
  onClose: () => void;
  // Additional props specific to modal
}

function ExampleModal({ open, onClose, ...props }: ModalProps) {
  if (!open) return null;

  return (
    <div className="modal-overlay">
      <div className="modal-content">
        <div className="modal-header">
          <h2>Title</h2>
          <button onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {/* Modal content */}
        </div>
        <div className="modal-footer">
          <button onClick={onClose}>Cancel</button>
          <button onClick={handleSubmit}>Submit</button>
        </div>
      </div>
    </div>
  );
}
```

### Modal Inventory

| Modal | File | Purpose |
|-------|------|---------|
| CreateDeviceModal | modals/CreateDeviceModal.tsx | Add devices with port configuration |
| CreateProjectModal | modals/CreateProjectModal.tsx | New project creation |
| NetboxExportCanvasModal | modals/NetboxExportCanvasModal.tsx | Full graph export (55KB) |
| NetboxExportPortsModal | modals/NetboxExportPortsModal.tsx | Port-level export |
| NetboxImportModal | modals/NetboxImportModal.tsx | Import from NetBox |
| NetworkConfigModal | modals/NetworkConfigModal.tsx | VLAN/Ansible config (106KB) |
| VertexConnectModal | modals/VertexConnectModal.tsx | Port mapping connections |
| RiverConnectionsModal | modals/RiverConnectionsModal.tsx | Flow visualization |
| CrossPointsModal | modals/CrossPointsModal.tsx | Matrix configuration |
| DeviceTypeManagerModal | modals/DeviceTypeManagerModal.tsx | Device type templates |
| BayManagerModal | modals/BayManagerModal.tsx | Module bay management |
| NetboxSyncModal | modals/NetboxSyncModal.tsx | Sync status monitoring |
| BulkAssignSiteLocationModal | modals/BulkAssignSiteLocationModal.tsx | Multi-device assignment |
| RegistrySiteModal | modals/RegistrySiteModal.tsx | Site management |
| RegistryLocationModal | modals/RegistryLocationModal.tsx | Location management |
| RegistryRackModal | modals/RegistryRackModal.tsx | Rack management (22KB) |
| RegistryManufacturerModal | modals/RegistryManufacturerModal.tsx | Manufacturer management |
| RegistryRoleModal | modals/RegistryRoleModal.tsx | Role management |
| RegistryDeviceTypeModal | modals/RegistryDeviceTypeModal.tsx | Device type management |
| DeviceTypeBaysModal | modals/DeviceTypeBaysModal.tsx | Bay template config |
| DeviceTypeModuleBaysModal | modals/DeviceTypeModuleBaysModal.tsx | Module bay templates |
| PatchPanelModal | modals/PatchPanelModal.tsx | Patch panel setup (24KB) |
| ProjectLibraryModal | modals/ProjectLibraryModal.tsx | Project browser |
| ProjectNameModal | modals/ProjectNameModal.tsx | Rename projects |
| LocalProjectsModal | modals/LocalProjectsModal.tsx | Local storage browser |
| NBPortModal | modals/NBPortModal.tsx | NetBox port details |
| HelpModal | modals/HelpModal.tsx | User/Developer documentation |

### Modal State Management

Modals are controlled via App.tsx state:

```typescript
// In App.tsx
const [showCreateDeviceModal, setShowCreateDeviceModal] = useState(false);
const [showNetboxExportModal, setShowNetboxExportModal] = useState(false);
// ... etc for all modals

// Usage
<button onClick={() => setShowCreateDeviceModal(true)}>
  Add Device
</button>

<CreateDeviceModal
  open={showCreateDeviceModal}
  onClose={() => setShowCreateDeviceModal(false)}
  onDeviceCreated={handleDeviceCreated}
/>
```

---

## State Management

### Zustand Store (useStore.ts)

Leonardo uses Zustand for centralized state:

```typescript
import { create } from 'zustand';

interface AppState {
  // Selection state
  selectedDevices: string[];
  selectedConnections: string[];

  // Modal visibility
  modals: {
    createDevice: boolean;
    netboxExport: boolean;
    // ... etc
  };

  // Canvas state
  canvasMode: CanvasMode;
  activeLayer: string;
  viewport: { x: number; y: number; zoom: number };

  // Actions
  selectDevice: (id: string) => void;
  setCanvasMode: (mode: CanvasMode) => void;
  openModal: (name: string) => void;
  closeModal: (name: string) => void;
}

export const useStore = create<AppState>((set) => ({
  selectedDevices: [],
  selectedConnections: [],
  modals: {
    createDevice: false,
    netboxExport: false,
  },
  canvasMode: 'selectAll',
  activeLayer: 'master',
  viewport: { x: 0, y: 0, zoom: 1 },

  selectDevice: (id) => set((state) => ({
    selectedDevices: [...state.selectedDevices, id]
  })),

  setCanvasMode: (mode) => set({ canvasMode: mode }),

  openModal: (name) => set((state) => ({
    modals: { ...state.modals, [name]: true }
  })),

  closeModal: (name) => set((state) => ({
    modals: { ...state.modals, [name]: false }
  })),
}));
```

### Project State Structure

Full project state saved to database:

```typescript
interface ProjectState {
  // Core graph
  devices: Device[];
  connections: Connection[];
  policy: "mixed-allowed" | "video-only" | "audio-only";

  // Visual routing
  routes: RouteShape[];
  routeStyle: { width: number; color: string };

  // Cable labeling
  cables: CableRecord[];
  labelCounters: Record<string, number>;  // { "DV": 12, "IP": 3 }
  labelPrefixMap: Record<string, string>; // { "SDI": "DV" }

  // Multi-canvas
  graphsByCanvas: Record<string, CanvasGraphState>;

  // Rack layout
  rackLayout: RackLayoutState;

  // UI state
  ui: {
    viewport: ViewportState;
    selections: SelectionState;
    panelStates: PanelStates;
  };
}
```

---

## Canvas System

### React Flow Integration

Leonardo extends React Flow for broadcast-specific needs:

```typescript
// Custom node type for devices
const DeviceNode = ({ data }: NodeProps<DeviceNodeData>) => {
  const { device, selected, onSelect } = data;

  return (
    <div
      className={`device-node ${selected ? 'selected' : ''}`}
      onClick={onSelect}
    >
      <div className="device-header">
        {device.name}
      </div>
      <div className="device-ports">
        {device.ports.map(port => (
          <Handle
            key={port.id}
            type={port.direction === 'Input' ? 'target' : 'source'}
            position={port.direction === 'Input' ? Position.Left : Position.Right}
            id={port.id}
          />
        ))}
      </div>
    </div>
  );
};

// Register custom nodes
const nodeTypes = {
  device: DeviceNode,
  rack: RackNode,
  crosspoint: CrosspointNode,
};
```

### Multi-Canvas Synchronization

Master Canvas syncs to Layer Canvases:

```typescript
function syncDeviceToLayers(device: Device, masterState: MasterState) {
  // Get device's layer assignments
  const assignments = device.layerAssignments || [];

  // Update each assigned layer
  for (const layerId of assignments) {
    const layerGraph = state.graphsByCanvas[layerId];

    // Sync device metadata (position, properties)
    layerGraph.devices = layerGraph.devices.map(d =>
      d.id === device.id
        ? { ...d, ...device, position: device.position }
        : d
    );
  }
}
```

### Connection Rendering

Custom edge rendering for signal paths:

```typescript
const SignalEdge = ({
  id,
  sourceX, sourceY,
  targetX, targetY,
  data
}: EdgeProps) => {
  const edgePath = getSmoothStepPath({
    sourceX, sourceY,
    targetX, targetY,
  });

  // Color by signal family
  const color = FAMILY_COLORS[data.family] || '#888';

  return (
    <>
      <path
        id={id}
        d={edgePath}
        stroke={color}
        strokeWidth={2}
        fill="none"
      />
      {data.label && (
        <EdgeLabelRenderer>
          <div className="edge-label">{data.label}</div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
```

---

## Authentication System

### Implementation Details

Header-based authentication with bcrypt:

```python
# backend/app/users.py

class User(BaseModel):
    id: str
    email: str
    name: str | None
    is_admin: bool = False
    role: str = "engineer"  # admin, engineer, guest
    password_hash: str

class UserStore:
    """JSON file-based user storage."""

    def __init__(self, path: str = "users.json"):
        self.path = Path(path)
        self._load()

    def create_user(self, id: str, email: str, password: str, **kwargs) -> User:
        if len(password) < 8:
            raise ValueError("Password must be at least 8 characters")

        password_hash = bcrypt.hashpw(
            password.encode()[:72],  # bcrypt 72-byte limit
            bcrypt.gensalt()
        ).decode()

        user = User(
            id=id,
            email=email,
            password_hash=password_hash,
            **kwargs
        )
        self._save(user)
        return user

    def verify_password(self, user: User, password: str) -> bool:
        return bcrypt.checkpw(
            password.encode()[:72],
            user.password_hash.encode()
        )
```

### Authentication Flow

```
1. Client sends login request with credentials
   POST /api/users/login { id/email, password }

2. Backend verifies credentials
   - Look up user by ID or email
   - Verify password hash with bcrypt

3. Backend returns user object (no JWT in current impl)
   { id, email, name, role }

4. Frontend stores user in session storage
   sessionStorage.setItem('currentUser', JSON.stringify(user))

5. Frontend includes user ID in all requests
   Header: X-User-Id: <user_id>

6. Backend extracts user from header on each request
   user = get_current_user(request.headers.get('X-User-Id'))
```

### Authorization

Role-based access control:

```python
def require_admin(user: User):
    """Raise 403 if user is not admin."""
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Admin required")

@router.get("/api/audit")
async def get_audit_log(user: User = Depends(get_current_user)):
    require_admin(user)
    return await fetch_audit_log()
```

---

## Generation Pipeline

### Overview

AI-powered graph generation (generation_orchestrator.py - 31,178 lines):

```
┌──────────────────────────────────────────────────────────┐
│                   Generation Pipeline                      │
│                                                            │
│  ┌─────────┐    ┌──────────┐    ┌─────────────────┐      │
│  │  Prompt │ -> │  Context │ -> │  LLM Generation │      │
│  │  Input  │    │  Builder │    │  (OpenAI/Local) │      │
│  └─────────┘    └──────────┘    └─────────────────┘      │
│                                          │                 │
│                                          ▼                 │
│  ┌─────────┐    ┌──────────┐    ┌─────────────────┐      │
│  │  Result │ <- │  Schema  │ <- │   Post-Process  │      │
│  │  Graph  │    │ Validate │    │   & Normalize   │      │
│  └─────────┘    └──────────┘    └─────────────────┘      │
└──────────────────────────────────────────────────────────┘
```

### Context Building

```python
async def build_generation_context(
    prompt: str,
    existing_graph: dict | None,
    use_netbox: bool = True
) -> GenerationContext:
    """Build context for LLM generation."""

    context = GenerationContext(prompt=prompt)

    # Include existing graph state
    if existing_graph:
        context.existing_devices = existing_graph.get("devices", [])
        context.existing_connections = existing_graph.get("connections", [])

    # Optionally enrich with NetBox data
    if use_netbox:
        context.available_device_types = await netbox_list_device_types()
        context.available_roles = await netbox_list_roles()
        context.available_manufacturers = await netbox_list_manufacturers()

    return context
```

### LLM Integration

```python
class GenerationOrchestrator:
    """Orchestrates LLM-based graph generation."""

    async def generate(self, context: GenerationContext) -> GeneratedGraph:
        # Build prompt for LLM
        system_prompt = self.build_system_prompt()
        user_prompt = self.build_user_prompt(context)

        # Call LLM
        if settings.LEONARDO_USE_OPENAI_RUNNER:
            response = await self.call_openai(system_prompt, user_prompt)
        else:
            response = await self.call_local_model(system_prompt, user_prompt)

        # Parse and validate response
        graph = self.parse_response(response)
        self.validate_graph(graph)

        return graph

    def build_system_prompt(self) -> str:
        return """You are a broadcast engineering assistant.
        Generate valid signal flow graphs in JSON format.
        Follow the graph schema for devices and connections.
        Use appropriate device roles and port families."""

    def build_user_prompt(self, context: GenerationContext) -> str:
        prompt = f"User request: {context.prompt}\n\n"

        if context.existing_devices:
            prompt += f"Existing devices: {json.dumps(context.existing_devices)}\n"

        if context.available_device_types:
            prompt += f"Available types: {context.available_device_types}\n"

        return prompt
```

### Rule-Based Fallback

When LLM unavailable:

```python
class RuleBasedGenerator:
    """Template-based generation without neural model."""

    TEMPLATES = {
        "camera_setup": {
            "devices": [
                {"role": "camera", "type": "Camera"},
                {"role": "router", "type": "Video Router"},
                {"role": "monitor", "type": "Monitor"}
            ],
            "connections": [
                {"from_role": "camera", "to_role": "router"},
                {"from_role": "router", "to_role": "monitor"}
            ]
        }
    }

    def generate(self, prompt: str) -> dict:
        # Match prompt to template
        template = self.match_template(prompt)

        # Expand template with counts
        devices = self.expand_devices(template, prompt)
        connections = self.expand_connections(template, devices)

        return {
            "devices": devices,
            "connections": connections
        }
```

---

## Configuration

### Environment Variables

**Backend Configuration:**
```bash
# Server
BACKEND_PORT=10001
BACKEND_HOST=0.0.0.0

# Database
USE_DB=1
DATABASE_URL=postgresql+psycopg2://user:pass@host:5432/leonardo
POSTGRES_USER=leonardo
POSTGRES_PASSWORD=leonardo
POSTGRES_DB=leonardo

# NetBox - MCP Mode
MCP_NETBOX_URL=http://mcp-netbox:8090/mcp
MCP_NETBOX_TOKEN=<token>
USE_MCP_FOR_NETBOX=true

# NetBox - Direct REST Mode
NETBOX_DIRECT_BASE=http://netbox:10300
NETBOX_TOKEN=<token>

# Generation
LEONARDO_USE_OPENAI_RUNNER=true
LEONARDO_DEBUG_LLM_OUTPUT=false
OPENAI_API_KEY=sk-...
GENAI_API_BASE=http://genai-backend:8000

# Optional
LEONARDO_DATA_DIR=/projects
```

**Frontend Configuration:**
```bash
FRONTEND_PORT=10201
NEXT_PUBLIC_BACKEND_URL=http://localhost:10001
```

### Feature Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `USE_DB` | 1 | Enable PostgreSQL (vs JSON files) |
| `USE_MCP_FOR_NETBOX` | true | Use MCP tool server |
| `LEONARDO_USE_OPENAI_RUNNER` | true | Enable LLM generation |
| `LEONARDO_DEBUG_LLM_OUTPUT` | false | Log LLM responses |

---

## Development Setup

### Prerequisites

- Python 3.11+
- Node.js 18+
- PostgreSQL 14+
- Docker & Docker Compose (optional)

### Local Development (Non-Docker)

**1. Backend:**
```bash
cd Leonardo
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Set environment variables
export USE_DB=1
export DATABASE_URL=postgresql+psycopg2://leonardo:leonardo@localhost:5432/leonardo

# Run migrations
python -m backend.app.scripts.migrate_db

# Start server
uvicorn backend.app.main:app --host 0.0.0.0 --port 10001 --reload
```

**2. Frontend:**
```bash
cd frontend
npm install
npm run dev
```

### Docker Development

```bash
# Build and start all services
docker compose up --build

# View logs
docker compose logs -f backend
docker compose logs -f frontend

# Run migrations in container
docker compose exec backend bash -c \
  "USE_DB=1 DATABASE_URL=postgresql+psycopg2://leonardo:leonardo@leonardo-postgres:5432/leonardo \
   python -m backend.app.scripts.migrate_db"
```

### IDE Setup

**VSCode Extensions:**
- Python
- Pylance
- ESLint
- Prettier
- Tailwind CSS IntelliSense

**settings.json:**
```json
{
  "python.defaultInterpreterPath": ".venv/bin/python",
  "editor.formatOnSave": true,
  "editor.defaultFormatter": "esbenp.prettier-vscode",
  "[python]": {
    "editor.defaultFormatter": "ms-python.black-formatter"
  }
}
```

---

## Testing

### Backend Tests

```bash
# Run all tests
pytest backend/tests/

# Run with coverage
pytest backend/tests/ --cov=backend/app

# Run specific test file
pytest backend/tests/test_projects.py

# Run specific test
pytest backend/tests/test_projects.py::test_create_project
```

### Frontend Tests

```bash
cd frontend

# Run tests
npm test

# Run with watch mode
npm test -- --watch

# Run coverage
npm test -- --coverage
```

### Integration Tests

```bash
# Start services
docker compose up -d

# Run integration tests
pytest backend/tests/integration/ --integration

# Test NetBox integration
pytest backend/tests/integration/test_netbox.py
```

---

## Deployment

### Docker Production

```bash
# Build production images
docker compose -f docker-compose.yml -f docker-compose.prod.yml build

# Deploy
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

### Kubernetes

See `DEPLOYMENT.md` for Kubernetes manifests.

### Environment Configuration

**Production checklist:**
- [ ] Set strong `POSTGRES_PASSWORD`
- [ ] Configure `NETBOX_TOKEN` with restricted permissions
- [ ] Set `OPENAI_API_KEY` if using generation
- [ ] Configure CORS origins
- [ ] Enable HTTPS/TLS
- [ ] Set up monitoring (Prometheus/Grafana)
- [ ] Configure log aggregation
- [ ] Set up database backups

---

## Contributing

### Code Style

**Python:**
- Follow PEP 8
- Use type hints
- Format with Black
- Lint with flake8/ruff

**TypeScript:**
- Use ESLint configuration
- Format with Prettier
- Strict TypeScript mode

### Pull Request Process

1. Create feature branch from `main`
2. Implement changes with tests
3. Ensure all tests pass
4. Update documentation if needed
5. Submit PR with clear description
6. Address review feedback

### Commit Messages

Follow conventional commits:
```
feat: add NetBox bulk export
fix: resolve connection validation bug
docs: update API reference
refactor: simplify project state management
test: add integration tests for sync
```

---

*Leonardo Developer Guide v1.0*
