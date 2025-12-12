// frontend/src/lib/racks.ts
export type RackId = string;
export type RackFace = "front" | "rear";

export interface RackSlotDevice {
  deviceId: string;
  uStart: number;  // 1-based, inclusive
  height: number;  // number of rack units
  face: RackFace;
  color?: string; // hex or tailwind-like string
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
  netboxSiteSlug?: string;
  netboxLocationId?: string | number;
  netboxRackId?: string | number;
  netboxRackName?: string;
}

export interface RackLayoutState {
  racks: Rack[];
  selectedRackId?: RackId | null;
  defaultSite?: string | null;
  defaultLocation?: string | null;
}

export function createEmptyRackLayout(): RackLayoutState {
  return { racks: [], selectedRackId: null, defaultSite: null, defaultLocation: null };
}
