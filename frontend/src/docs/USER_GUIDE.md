# Leonardo User Guide

Welcome to Leonardo, the comprehensive broadcast engineering platform for designing, validating, and managing signal-flow diagrams. This guide will walk you through every feature and capability available in the system.

---

## Table of Contents

1. [Getting Started](#getting-started)
2. [Interface Overview](#interface-overview)
3. [Canvas System](#canvas-system)
4. [Device Management](#device-management)
5. [Connections and Cabling](#connections-and-cabling)
6. [Rack Layout Management](#rack-layout-management)
7. [Project Management](#project-management)
8. [NetBox Integration](#netbox-integration)
9. [Source of Truth Database (SoT-DB)](#source-of-truth-database-sot-db)
10. [Network Configuration](#network-configuration)
11. [AI-Powered Generation](#ai-powered-generation)
12. [Validation and Analytics](#validation-and-analytics)
13. [Bill of Materials (BOM)](#bill-of-materials-bom)
14. [Keyboard Shortcuts](#keyboard-shortcuts)
15. [Registry Management](#registry-management)
16. [Troubleshooting](#troubleshooting)

---

## Getting Started

### Logging In

1. Navigate to the Leonardo application URL
2. Enter your user ID or email address
3. Enter your password
4. Click "Login" to access the system

If you don't have an account, contact your administrator or use the registration form.

### Creating Your First Project

1. After logging in, click **"New Project"** in the toolbar
2. Enter a project name
3. Select your source of truth (NetBox or SoT-DB)
4. Click **"Create"** to initialize the project

### Loading an Existing Project

1. Click the **"Project Library"** button
2. Browse available projects (your own and shared projects)
3. Click on a project to load it
4. The canvas will populate with saved devices and connections

---

## Interface Overview

### Main Application Layout

Leonardo's interface is organized into several key areas:

```
+------------------------------------------+
|              Header Bar                   |
| [User Info] [Help] [Log out]              |
+------+---------------------------+--------+
| Left |                           | Right  |
| Panel|      Canvas Area          | Panel  |
| Tools|                           | Props  |
|      |                           |        |
+------+---------------------------+--------+
|              Bottom Panel                 |
|         [Chat / AI Generation]            |
+------------------------------------------+
```

### Left Panel - Tools and Equipment

The left panel contains:
- **Mode Selection Tools**: Switch between different interaction modes
- **Equipment Catalog**: Browse and add devices to canvas
- **Layer Controls**: Switch between Master Canvas and Layer Canvases

### Canvas Area

The central workspace where you:
- Place and arrange devices
- Create signal connections
- Visualize your broadcast system design

### Right Panel - Properties

The right panel displays:
- Selected device properties
- Port configuration details
- Connection information
- Edit capabilities for selected items

### Bottom Panel - Chat/AI

The expandable bottom panel provides:
- AI-powered generation interface
- Prompt-based system design
- Generation history

---

## Canvas System

Leonardo uses a multi-canvas architecture with a Master Canvas and multiple Layer Canvases.

### Master Canvas

The Master Canvas is the **authoritative source** for your physical infrastructure:

- **Purpose**: Represents the physical rack room and device placement
- **Content**: All devices with their actual physical positions
- **Sync**: Automatically syncs device metadata to all Layer Canvases
- **Rack View**: Directly feeds the rack layout visualization

**To access the Master Canvas:**
1. Click **"Master"** in the canvas selector tabs
2. Or use keyboard shortcut (if configured)

### Layer Canvases

Layer Canvases provide focused views of specific signal domains:

| Layer | Purpose | Signal Types |
|-------|---------|--------------|
| Video | Video signal routing | SDI, HDMI, DisplayPort |
| Audio | Audio signal paths | AES, Analog, MADI |
| Control | Control and data | RS-422, GPI/O, Network |
| Power | Power distribution | AC, DC power connections |
| Network | IP/Ethernet paths | Ethernet, Fiber |

**To switch layers:**
1. Click the layer tab at the top of the canvas
2. Or use the layer selector dropdown

### Canvas Modes

Use the vertical toolbar on the left to select interaction modes:

| Icon | Mode | Description | Shortcut |
|------|------|-------------|----------|
| Mouse | Select All | Default selection mode | V |
| Hand | Pan | Pan/drag the canvas view | Z |
| Box | Select Devices | Select devices only | D |
| Line | Select Cables | Select cables only | C |
| Plug | Connect | Create connections between ports | X |
| Route | Route Draw | Draw signal routes | R |
| Cross | Crosspoints | Configure crosspoint matrices | - |
| Vertex | Vertex Connect | Connect via vertex mapping | - |

### Canvas Navigation

- **Pan**: Hold Space + drag, or use Pan mode
- **Zoom**: Mouse scroll wheel
- **Fit View**: Double-click canvas background
- **Select Multiple**: Hold Shift + click devices

---

## Device Management

### Adding Devices

**Method 1: From Equipment Catalog**
1. Expand the left panel Equipment section
2. Browse or search for device types
3. Click a device to add it to the canvas
4. Position the device by dragging

**Method 2: Create Custom Device**
1. Click the **"+"** button or use "Create Device"
2. Fill in the device details:
   - **Name**: Unique device identifier
   - **Type**: Device category (Camera, Router, Monitor, etc.)
   - **Role**: Functional role (transmitter, receiver, router)
   - **Manufacturer**: Equipment manufacturer
   - **Model**: Specific model designation

3. Configure ports:
   - **Interfaces**: Network/Ethernet ports
   - **Rear Ports**: Backend connectors (BNC, XLR)
   - **Front Ports**: Front panel connectors
   - **Power Ports**: Power input/output

4. Click **"Create"** to add the device

### Device Properties

Select a device to view/edit its properties in the right panel:

| Property | Description |
|----------|-------------|
| ID | Unique identifier (auto-generated or custom) |
| Name | Display name shown on canvas |
| Type | Device category |
| Role | Functional classification |
| Manufacturer | Equipment maker |
| Model | Model number/name |
| Color | Visual color on canvas |
| Position | X, Y coordinates |
| Dimensions | Width, Height |
| NetBox ID | Linked NetBox device (if synced) |

### Editing Devices

1. Select the device on canvas
2. Modify properties in the right panel
3. Changes save automatically

### Cloning Devices

1. Select one or more devices
2. Right-click and choose "Clone" or use Ctrl+D
3. Cloned devices appear offset from originals

### Deleting Devices

1. Select devices to delete
2. Press Delete key or use right-click menu
3. Confirm deletion (connections will also be removed)

### Assigning Devices to Layers

1. Select devices on the Master Canvas
2. Open Layer Assignment dialog
3. Check which layers should include this device
4. Click Apply

---

## Connections and Cabling

### Creating Connections

**Standard Connection Mode:**
1. Select **Connect Mode** (X key)
2. Click on a source port (output)
3. Drag to destination port (input)
4. Release to create connection

**Vertex Connect Mode:**
1. Open Vertex Connect Modal
2. Select source device and port
3. Select destination device and port
4. Map the connection routing

### Connection Properties

| Property | Description |
|----------|-------------|
| Source Device | Origin device ID |
| Source Port | Origin port name |
| Target Device | Destination device ID |
| Target Port | Destination port name |
| Family | Signal family (SDI, IP, Audio, Control) |
| Cable Label | Auto-generated or custom label |

### Cable Labeling System

Leonardo automatically generates cable labels using a prefix + counter system:

| Signal Family | Prefix | Example |
|---------------|--------|---------|
| SDI | DV | DV0001, DV0002 |
| IP/Network | IP | IP0001, IP0002 |
| Audio | AA | AA0001, AA0002 |
| Control | CT | CT0001, CT0002 |
| Power | PW | PW0001, PW0002 |

**Custom Labels:**
1. Select the connection
2. Edit label in properties panel
3. Or use cable rename feature

### Route Drawing

For complex signal paths with visual routing:

1. Select **Route Draw Mode** (R key)
2. Click to add waypoints
3. Double-click to complete route
4. Routes provide visual clarity for complex paths

### Crosspoint/Matrix Configuration

For router and matrix devices:

1. Select the matrix device
2. Open **Crosspoints Modal**
3. Configure input-to-output mappings
4. View the crosspoint grid
5. Save configuration

### Patch Panel Configuration

1. Select a patch panel device
2. Open **Patch Panel Modal**
3. Map front ports to rear ports
4. Configure passthrough connections

---

## Rack Layout Management

### Understanding the Rack View

The rack layout represents your physical equipment racks:
- Displays devices in rack unit (U) positions
- Shows front and rear faces
- Synced from Master Canvas device positions

### Adding Devices to Racks

1. On Master Canvas, position devices vertically to represent rack position
2. Rack layout auto-calculates U positions
3. Or manually set rack position in device properties

### Rack Properties

| Property | Description |
|----------|-------------|
| Name | Rack identifier |
| Site | Physical site location |
| Location | Room or area within site |
| U-Height | Total rack units (typically 42U) |
| Width | Rack width (19", 23") |
| Status | Active, Planned, Offline |

### Creating Racks via Registry

1. Open **Registry > Racks** modal
2. Click **"Create Rack"**
3. Fill in rack details:
   - Name and slug
   - Site and location
   - U-height
   - Status
4. Click **"Save"**

---

## Project Management

### Project Operations

| Operation | Description |
|-----------|-------------|
| Create | Start a new project |
| Load | Open existing project |
| Save | Persist current state |
| Rename | Change project name |
| Delete | Remove project |
| Export | Download project JSON |
| Import | Upload project JSON |

### Project Library

Access via **"Project Library"** button:
- **My Projects**: Projects you own
- **Shared With Me**: Projects others shared with you
- **Recent**: Recently accessed projects

### Sharing Projects

1. Open Project settings
2. Click **"Share"**
3. Enter user IDs to share with
4. Set permission level (view/edit)
5. Click **"Share"**

### Project History (Undo/Redo)

Leonardo tracks changes for undo/redo:
- **Undo**: Ctrl+Z or Edit > Undo
- **Redo**: Ctrl+Shift+Z or Edit > Redo
- History persists across sessions

### Real-time Collaboration

When multiple users edit the same project:
- User presence shown in header
- Real-time cursor visibility
- Automatic conflict resolution

---

## NetBox Integration

### Overview

Leonardo integrates with NetBox for inventory management:
- **Import**: Pull devices from NetBox into Leonardo
- **Export**: Push Leonardo designs to NetBox
- **Sync**: Keep both systems in alignment

### Importing from NetBox

1. Click **"NetBox Import"** button
2. Select site and filters
3. Choose devices to import
4. Click **"Import"**
5. Devices appear on canvas with NetBox metadata

### Exporting to NetBox

**Full Canvas Export:**
1. Click **"NetBox Export"** button
2. Choose export mode:
   - **New Site**: Create new site in NetBox
   - **Existing Site**: Add to existing site
3. Configure location settings
4. Review export preview (conflicts shown)
5. Click **"Export"** to commit

**Individual Port Export:**
1. Select device
2. Open **"NetBox Ports"** modal
3. Select ports to export
4. Configure port settings
5. Export selected ports

### Export Preview

Before committing, review:
- **New Devices**: Devices to be created
- **Updated Devices**: Devices to be modified
- **Cables**: Cable connections to create
- **Conflicts**: Naming or type conflicts

### Sync Status

Monitor sync status via:
- NetBox ID in device properties
- Last sync timestamp
- Sync status indicators

---

## Source of Truth Database (SoT-DB)

### Overview

SoT-DB is Leonardo's internal registry, providing a local alternative to NetBox for:
- Sites and Locations
- Racks and Equipment
- Manufacturers and Device Types
- Device Roles
- Network Configuration

### Accessing SoT-DB

Open the **SoT-DB Panel** from the left toolbar:

### Managing Sites

1. Open SoT-DB Panel > Sites
2. View existing sites
3. Create new site:
   - Name and slug
   - Physical address
   - Coordinates (optional)
   - Status

### Managing Locations

1. Open SoT-DB Panel > Locations
2. Filter by site
3. Create location:
   - Name and slug
   - Parent site
   - Parent location (for hierarchy)
   - Status

### Managing Racks

1. Open SoT-DB Panel > Racks
2. Filter by site/location
3. Create rack:
   - Name and slug
   - Site and location
   - U-height (42U default)
   - Width and status

### Managing Devices

1. Open SoT-DB Panel > Devices
2. View/filter devices
3. Create device:
   - Name and type
   - Role and site
   - Rack position
   - Interfaces and ports

### Managing Cables

SoT-DB tracks physical cable connections:
1. Open SoT-DB Panel > Cables
2. Create cable:
   - Label and type
   - Source termination
   - Destination termination
   - Color and length

---

## Network Configuration

### Overview

Leonardo can generate Ansible playbooks for network switch configuration.

### Designating Network Switches

1. In SoT-DB, select a device
2. Click **"Designate as Network Switch"**
3. Device is now manageable for network config

### Configuring VLANs

1. Open **Network Config Modal**
2. Add VLANs:
   - VLAN ID (1-4094)
   - Name
   - Subnet (CIDR format)
   - Gateway IP
   - Description

### Configuring Switch Ports

For each designated switch:
1. Select the switch
2. Configure ports:
   - Port identifier
   - Description
   - VLAN mode (access/trunk/hybrid)
   - Access VLAN
   - Allowed VLANs (trunk mode)
   - Native VLAN
   - Speed and duplex
   - PoE settings
   - Port security

### Generating Ansible Playbooks

1. Complete VLAN and port configuration
2. Click **"Validate Configuration"**
3. Review any errors
4. Click **"Generate Ansible"**
5. Download ZIP package containing:
   - Playbook files
   - Inventory
   - Group variables
   - Host variables

---

## AI-Powered Generation

### Overview

Leonardo includes AI-powered assistance for generating device layouts and connections.

### Using the Chat Interface

1. Expand the bottom Chat panel
2. Enter a prompt describing your needs:
   ```
   "Create a simple SDI production setup with
   3 cameras, a video router, and 2 monitors"
   ```
3. Click **"Generate"**
4. Review generated devices and connections
5. Accept or modify the result

### Prompt Best Practices

For better results:
- Be specific about device counts
- Mention signal types (SDI, IP, Audio)
- Describe the signal flow
- Reference device roles (camera, router, monitor)

**Example Prompts:**
- "Add an audio mixer with 8 inputs and 4 outputs"
- "Connect all cameras to router inputs 1-4"
- "Create a redundant path from router to multiviewer"

### Incremental Generation

Build on existing designs:
- Generate initial layout
- Add specific components via prompts
- Refine connections iteratively

---

## Validation and Analytics

### Schema Validation

Leonardo validates graph structure against JSON Schema:
- Device format and required fields
- Port configuration validity
- Connection endpoint validation

### Graph Engine Validation

Real-time validation checks:
- **Duplicate Detection**: Duplicate device/port IDs
- **Port Matching**: Correct port family matching
- **Direction Rules**: Output to input only
- **Orphan Detection**: Unconnected devices

### Analytics Dashboard

View graph analytics:
- Total devices and connections
- Devices per role
- Port utilization
- Orphan devices
- Overloaded ports

### Validation Errors

When errors occur:
1. Error panel displays issues
2. Click error to navigate to problem
3. Fix the issue
4. Re-validate

---

## Bill of Materials (BOM)

### Generating BOM

1. Open BOM panel or export option
2. Select scope (full project or selection)
3. Generate BOM

### BOM Contents

| Section | Details |
|---------|---------|
| Device Summary | Device type counts and quantities |
| Cable Summary | Cable types and lengths |
| Port Summary | Port types and counts |
| Manufacturer Breakdown | Devices grouped by manufacturer |

### Exporting BOM

Export formats available:
- JSON (raw data)
- CSV (spreadsheet-compatible)
- PDF (print-ready)

---

## Keyboard Shortcuts

### Canvas Navigation

| Shortcut | Action |
|----------|--------|
| Space + Drag | Pan canvas |
| Mouse Wheel | Zoom in/out |
| Ctrl + 0 | Reset zoom |
| Ctrl + 1 | Fit all to view |

### Selection

| Shortcut | Action |
|----------|--------|
| Ctrl + A | Select all |
| Escape | Deselect all |
| Shift + Click | Add to selection |
| Delete | Delete selected |

### Editing

| Shortcut | Action |
|----------|--------|
| Ctrl + Z | Undo |
| Ctrl + Shift + Z | Redo |
| Ctrl + D | Duplicate |
| Ctrl + C | Copy |
| Ctrl + V | Paste |

### Modes

| Shortcut | Action |
|----------|--------|
| V | Select All mode |
| Z | Pan mode |
| D | Select Devices mode |
| C | Select Cables mode |
| X | Connect mode |
| R | Route Draw mode |

### Project

| Shortcut | Action |
|----------|--------|
| Ctrl + S | Save project |
| Ctrl + N | New project |
| Ctrl + O | Open project |

---

## Registry Management

### Device Type Registry

Manage reusable device type templates:

1. Open **Registry > Device Types**
2. Create device type:
   - Code (slug)
   - Name
   - Manufacturer
   - Role
   - U-height
   - Port templates

### Manufacturer Registry

1. Open **Registry > Manufacturers**
2. Create manufacturer:
   - Name
   - Slug
   - Description

### Role Registry

1. Open **Registry > Roles**
2. Create role:
   - Name
   - Slug
   - Color (for visual coding)
   - Description

### Bay Management

For modular devices:
1. Select device type
2. Open **Bay Manager**
3. Define module bays
4. Configure bay templates

---

## Troubleshooting

### Common Issues

**Canvas Not Responding**
- Refresh the browser
- Clear browser cache
- Check console for errors

**Devices Not Saving**
- Check network connection
- Verify project permissions
- Look for validation errors

**NetBox Sync Failing**
- Verify NetBox connectivity
- Check authentication token
- Review export preview for conflicts

**AI Generation Issues**
- Simplify the prompt
- Break into smaller requests
- Check for conflicting instructions

### Error Messages

| Error | Solution |
|-------|----------|
| "Duplicate device ID" | Rename conflicting device |
| "Port family mismatch" | Connect same family ports |
| "Invalid direction" | Connect output to input |
| "NetBox sync failed" | Check credentials and network |

### Getting Help

- Click **Help** button for documentation
- Contact your system administrator
- Check application logs for details

---

## Glossary

| Term | Definition |
|------|------------|
| Canvas | Drawing workspace for device layout |
| Master Canvas | Primary authoritative design view |
| Layer Canvas | Signal-specific focused view |
| Device | Equipment unit (camera, router, etc.) |
| Port | Connection point on a device |
| Connection | Signal path between ports |
| Rack | Physical equipment frame |
| NetBox | External inventory management system |
| SoT-DB | Leonardo's internal source of truth database |
| BOM | Bill of Materials |
| VLAN | Virtual Local Area Network |
| Crosspoint | Matrix router connection point |

---

*Leonardo v1.0 - User Guide*
