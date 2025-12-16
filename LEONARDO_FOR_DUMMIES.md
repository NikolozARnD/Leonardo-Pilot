# Leonardo for Dummies

## What is Leonardo?
Leonardo is the “project manager” for building and wiring up broadcast systems. Think of it as the head stage manager in a TV studio: it keeps track of every device, how it is connected, and where it lives. Instead of juggling spreadsheets and drawings, Leonardo gives one clear place to design, build, and document the whole installation.

## What is a Canvas?
A Canvas is a drawing board inside Leonardo.
- **Master Canvas:** The official sketch of the whole system. It shows every device and connection the way the facility should be built. Picture the main studio floorplan pinned on the wall that everyone follows.
- **Layer Canvas:** A focused slice of the Master. It might show only audio, only control, or a single room. Think of a transparent overlay on the master floorplan that highlights one discipline so you can work on it without clutter.

## What is a Rack and why is the Master Canvas the source of truth?
A Rack is the virtual rack room. It lists the actual hardware frames and cards in the order they are installed—like standing in front of a physical rack and reading the labels. The Rack view is driven by the Master Canvas. Because the Master Canvas holds the full, agreed design, the Rack inherits its information directly from there. That way, when the design changes, the rack layout updates automatically and stays consistent with the plan.

## How devices move from design → rack → NetBox
1. **Design on the Master Canvas:** Engineers place devices, tie-lines, and patch points on the Master Canvas (and Layer Canvases for detailed work).
2. **Rack build:** As soon as equipment is finalized, Leonardo turns those Canvas items into rack positions, slot assignments, and faceplate details—like translating a stage plot into the actual rack labels in the machine room.
3. **Publish to NetBox:** When the rack is ready, Leonardo pushes the finalized devices, locations, and connections into NetBox so the inventory system matches what was designed and built.

## What NetBox integration does (no API jargon)
NetBox becomes the living inventory and wiring directory. Leonardo keeps it up to date by sending the latest devices, rack placements, and connections when you publish. That means planners work in Leonardo, while the operations team can trust NetBox to show the current truth without double-entry.

## What the AI / Leonardo model helps with
The Leonardo model is like a studio assistant with great memory. It can suggest device templates, fill in common card layouts, and remind you of standard patching patterns. Instead of starting from scratch, you get smart defaults that match how broadcast systems are usually built, speeding up design and reducing mistakes.

## How Leonardo is built (plain view under the hood)
- **Application pieces:** Leonardo has a frontend for diagrams (the Canvas) and a backend that stores projects, devices, racks, and NetBox sync jobs.
- **Database:** All designs, rack layouts, and publish states live in a database so changes are tracked and can be shared across the team.
- **Canvas engine:** The Canvas handles shapes, labels, and connections. The Master Canvas feeds every Layer Canvas, and the Rack view reads from the Master to stay aligned.
- **Integration layer:** A connector keeps NetBox synchronized after a publish so the inventory matches the designed racks.
- **AI helper:** The model sits beside these parts to recommend devices and wiring patterns based on what you are building.

In short, Leonardo is your studio’s digital patchbay and rack room: you design once on the Master Canvas, refine on Layer Canvases, build in the Rack, and keep NetBox in lockstep—all with an AI assistant to cut down on repetitive work.
