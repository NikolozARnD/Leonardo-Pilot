// frontend/src/lib/racks.ts
export type RackId = string;
export type RackFace = "front" | "rear";

export interface RackSlotDevice {
  deviceId: string;
  uStart: number;  // 1-based, inclusive
  height: number;  // number of rack units
  face: RackFace;
}

export interface Rack {
  id: RackId;
  name: string;
  site?: string | null;
  location?: string | null;
  uHeight: number;
  devices: RackSlotDevice[];
  // NetBox references
  netboxSiteId?: string | number;
  netboxLocationId?: string | number;
  netboxRackId?: string | number;
}

export interface RackLayoutState {
  racks: Rack[];
}

export function createEmptyRackLayout(): RackLayoutState {
  return { racks: [] };
}
