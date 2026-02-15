// frontend/src/lib/racks.ts
export type RackId = string;
export type RackFace = "front" | "rear";

export interface RackSlotDevice {
  deviceId: string;
  uStart: number;  // 1-based, inclusive
  height: number;  // number of rack units
  face: RackFace;
  color?: string; // hex or tailwind-like string
  netboxDeviceId?: number | string | null;
  isGhost?: boolean;
  /** Persisted device label so rack shows name even when device is removed from canvas */
  label?: string;
  /** Full device snapshot captured at placement time – makes rack display
   *  independent of canvas state so removing a device from any canvas
   *  does not affect the rack. */
  deviceSnapshot?: {
    name?: string;
    customName?: string;
    manufacturer?: string;
    model?: string;
    role?: string;
    deviceType?: string;
    uHeight?: number;
    isFullDepth?: boolean;
    sotDbDeviceId?: number;
    color?: string;
    netboxDeviceId?: number | string | null;
    ports?: any[];
  };
}

export interface Rack {
  id: RackId;
  name: string;
  source?: "netbox" | "manual";
  siteId?: string | number | null;
  locationId?: string | number | null;
  site?: string | null;
  location?: string | null;
  uHeight: number;
  devices: RackSlotDevice[];
  // SoT-DB reference
  sotDbRackId?: number;
  // NetBox references
  netboxSiteId?: string | number;
  netboxSiteSlug?: string;
  netboxSiteName?: string | null;
  netboxLocationId?: string | number | null;
  netboxLocationName?: string | null;
  netboxRackId?: string | number;
  netboxRackName?: string;
  lastImportedVersion?: string | null;
}

export interface RackLayoutState {
  racks: Rack[];
  selectedRackId?: RackId | null;
  defaultSite?: string | null;
  defaultLocation?: string | null;
  ui?: {
    netboxSiteId?: string | number | null;
    netboxSiteName?: string | null;
    netboxLocationId?: string | number | null;
    netboxLocationName?: string | null;
    activeRackId?: RackId | null;
  };
}

export function createEmptyRackLayout(): RackLayoutState {
  return {
    racks: [],
    selectedRackId: null,
    defaultSite: null,
    defaultLocation: null,
    ui: {
      netboxSiteId: null,
      netboxSiteName: null,
      netboxLocationId: null,
      netboxLocationName: null,
      activeRackId: null,
    },
  };
}
