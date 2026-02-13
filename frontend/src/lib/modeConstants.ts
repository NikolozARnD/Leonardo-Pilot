export const LEONARDO_MODES = { STUDIO: "studio", SERVER: "server" } as const;

// Command action types (must match backend/app/command_router.py)
export const DEVICE_ADD = "DEVICE_ADD";
export const DEVICE_MOVE = "DEVICE_MOVE";
export const DEVICE_DELETE = "DEVICE_DELETE";
export const DEVICE_UPDATE = "DEVICE_UPDATE";
export const CONNECTION_ADD = "CONNECTION_ADD";
export const CONNECTION_DELETE = "CONNECTION_DELETE";
export const PORT_ADD = "PORT_ADD";
export const PORT_DELETE = "PORT_DELETE";
export const PORT_UPDATE = "PORT_UPDATE";
export const VERTEX_ADD = "VERTEX_ADD";
export const VERTEX_DELETE = "VERTEX_DELETE";
export const VERTEX_MOVE = "VERTEX_MOVE";
export const GRAPH_REPLACE = "GRAPH_REPLACE";
export const RACK_UPDATE = "RACK_UPDATE";
export const DRAWINGS_UPDATE = "DRAWINGS_UPDATE";
