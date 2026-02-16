import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Device, GraphState, MultiCanvasState, Port } from "../lib/editor";
import { removeDeviceEverywhere } from "../lib/editor";
import type { Rack, RackId, RackLayoutState, RackFace, RackSlotDevice } from "../lib/racks";
import { getDeviceUiName } from "../lib/deviceDisplay";
import { normalizeHexColor } from "../lib/colors";
import {
  ensureNetboxRack,
  patchNetboxRack,
  applyNetboxRack,
  fetchNetboxDevicesBySite,
  fetchNetboxRackDevices,
  importSingleNetboxDeviceToProject,
  unrackNetboxDevice,
  type NetboxLocation,
  type NetboxDevice,
  type NetboxRackDevice,
  type NetboxRackDevicesResponse,
  type NetboxRack,
  type NetboxSite,
} from "../lib/api";
import {
  fetchSotSites,
  fetchSotLocations,
  fetchSotRacks,
  fetchSotDevices,
  fetchSotRackDevices,
  fetchSotDeviceTypes,
  fetchSotRoles,
  fetchSotDevice,
  updateSotDevice,
  updateSotRack,
  deviceTypeImageUrl,
  type SotSite,
  type SotLocation,
  type SotRack,
  type SotDevice,
  type SotDeviceRole,
  type SotDeviceType,
} from "../lib/sotdb";
import { LAYER_META, type LayerId, type CanvasLayerId } from "../state/editorSlice";
import {
  useNetboxRegistry,
  type BayOccupancySummary,
} from "../hooks/useNetboxRegistry";
import { SearchableSelect } from "./common/SearchableSelect";
import { portDirectionFromText } from "../lib/portDirection";
import RegistryRackModal from "./modals/RegistryRackModal";
import { useStore } from "../store/useStore";

type DataSource = "netbox" | "sotdb";

type Props = {
  graphs: MultiCanvasState;
  setGraphs: (updater: (mc: MultiCanvasState) => MultiCanvasState) => void;
  rackLayout: RackLayoutState;
  setRackLayout: React.Dispatch<React.SetStateAction<RackLayoutState>>;
  focusedRackId?: string | null;
  focusedRackDeviceId?: string | null;
  onRackFocusConsumed?: () => void;
  onAssignDeviceToLayer?: (deviceId: string, layer: CanvasLayerId) => void;
  projectId?: string | null;
  onDeviceSelected?: (deviceId: string | null) => void;
  netboxSelection?: { siteSlug: string | null; locationId: string | null } | null;
  onNetboxSelectionChange?: (selection: { siteSlug: string | null; locationId: string | null }) => void;
  onProjectRefresh?: () => void;
  /** When set, filter SoT-DB site list to only show the project's site */
  projectSotdbSiteId?: number | null;
};

type MasterViewMode = "layout" | "elevations";

type RackSelection = {
  rackId: RackId;
  face: RackFace;
  deviceId: string;
  uStart: number;
} | null;

type BayChildInfo = {
  bayName: string;
  position?: string | number | null;
  bayType: "device" | "module";
  netboxDeviceId: number | null;
  occupantName?: string | null;
  occupantRoleName?: string | null;
  occupantRoleSlug?: string | null;
  occupantManufacturerName?: string | null;
  occupantModel?: string | null;
};

function getDeviceLabel(
  devices: Device[],
  id: string,
  occupancy?: Record<number, BayOccupancySummary>,
  sotBayInfo?: { parentDeviceId: string | null; childCount: number; slotCount: number } | null,
) {
  const dev = devices.find((d) => d.id === id);
  const baseLabel = getDeviceUiName(dev);
  if (!dev) return baseLabel;

  // Check SoT-DB bay occupancy first
  if (sotBayInfo && sotBayInfo.parentDeviceId === id && sotBayInfo.slotCount > 0) {
    return `${baseLabel} (${sotBayInfo.childCount}/${sotBayInfo.slotCount})`;
  }

  // NetBox bay occupancy
  if (!occupancy) return baseLabel;
  const nbId = (dev as any).netboxDeviceId ?? (dev as any).netbox?.id;
  if (nbId == null) return baseLabel;
  const occ = occupancy[Number(nbId)];
  if (!occ) return baseLabel;
  const total = occ.deviceBaysTotal + occ.moduleBaysTotal;
  const used = occ.deviceBaysUsed + occ.moduleBaysUsed;
  if (total <= 0) return baseLabel;
  return `${baseLabel} (${used}/${total})`;
}

function findLeonardoDeviceByNetboxId(
  devices: Device[],
  netboxDeviceId: number | null | undefined,
): Device | null {
  if (!netboxDeviceId) return null;
  return (
    devices.find((d) => {
      const nbMeta = (d as any).netbox || (d as any).netbox_meta || (d as any).netboxMeta || {};
      const candidate =
        (d as any).netbox_id ??
        (d as any).netboxId ??
        (d as any).netbox_device_id ??
        (d as any).netboxDeviceId ??
        nbMeta.id ??
        nbMeta.device_id ??
        nbMeta.netboxDeviceId ??
        null;
      return candidate != null && Number(candidate) === netboxDeviceId;
    }) ?? null
  );
}

function getDeviceUnitHeight(device: Device): number | undefined {
  const explicitHeight =
    (device as any).uHeight ?? (device as any).unitHeight ?? (device as any).unit_height ?? (device as any).u_height;
  const nbDeviceTypeHeight =
    (device as any).__nb_device_type?.u_height ?? (device as any).__nb_device_type?.unit_height;
  const deviceTypeHeight =
    (device as any).device_type?.u_height ?? (device as any).device_type?.unit_height ?? (device as any).u_height;
  return explicitHeight ?? nbDeviceTypeHeight ?? deviceTypeHeight ?? undefined;
}

function getDeviceDisplayMeta(device?: Device | null) {
  if (!device) {
    return {
      manufacturerName: null as string | null,
      modelName: null as string | null,
      deviceTypeName: null as string | null,
      roleName: null as string | null,
    };
  }

  const netboxMeta = (device as any).netbox || {};

  const manufacturerName =
    (device as any).manufacturer?.name ||
    (device as any).manufacturer ||
    (device as any).__nb_manufacturer ||
    (device as any).__nb_device_type?.manufacturer?.name ||
    (device as any).device_type?.manufacturer?.name ||
    (device as any).deviceType?.manufacturer?.name ||
    (device as any).device_type?.manufacturer;

  const modelName =
    (device as any).model ||
    (device as any).__nb_device_type?.model ||
    (device as any).device_type?.model ||
    (device as any).deviceTypeModel ||
    (device as any).deviceType?.model ||
    (device as any).device_type?.slug;

  const deviceTypeName =
    (device as any).type ||
    netboxMeta.deviceType?.model ||
    netboxMeta.deviceType?.name ||
    (device as any).__nb_device_type?.model ||
    (device as any).__nb_device_type?.name ||
    (device as any).device_type?.model ||
    (device as any).device_type?.name ||
    (device as any).deviceType?.model ||
    (device as any).deviceType?.name ||
    null;

  const roleRaw =
    (device as any).role ??
    netboxMeta.role ??
    (device as any).__nb_role ??
    (device as any).__nb_device_role ??
    (device as any).device_role ??
    null;
  const normalizedRole = normalizeNetboxRole(roleRaw);
  const roleName = normalizedRole?.name || normalizedRole?.slug || (typeof roleRaw === "string" ? roleRaw : null);

  const normalizedManufacturer =
    typeof manufacturerName === "string" ? manufacturerName.trim() : manufacturerName?.toString().trim();
  const normalizedModel = typeof modelName === "string" ? modelName.trim() : modelName?.toString().trim();
  const normalizedDeviceType =
    typeof deviceTypeName === "string" ? deviceTypeName.trim() : deviceTypeName?.toString().trim();
  const normalizedRoleName = typeof roleName === "string" ? roleName.trim() : (roleName != null ? String(roleName).trim() : undefined);

  return {
    manufacturerName: normalizedManufacturer || null,
    modelName: normalizedModel || null,
    deviceTypeName: normalizedDeviceType || null,
    roleName: normalizedRoleName || null,
  };
}

const safeUpper = (s?: string | null) => (s ?? "").toUpperCase();

const normalizeSiteKey = (site?: string | null) => {
  const raw = (site || "").trim();
  if (!raw) return "";
  const [slug] = raw.split(":");
  return (slug || raw).trim();
};

const normalizeNetboxRole = (role: any) => {
  if (!role) return null;
  if (typeof role === "string") return { name: role, slug: role };
  if (typeof role === "object") {
    const name = role.name ?? role.slug ?? role.display ?? role.label ?? null;
    const slug = role.slug ?? role.name ?? null;
    const color = normalizeHexColor((role as any).color ?? (role as any).colour ?? null);
    return {
      ...role,
      name,
      slug,
      color: color ?? (role as any).color ?? (role as any).colour ?? null,
    } as { id?: number | string; name?: string | null; slug?: string | null; color?: string | null };
  }
  return null;
};

const normalizeNetboxManufacturer = (manufacturer: any) => {
  if (!manufacturer) return null;
  if (typeof manufacturer === "string") return { name: manufacturer, slug: manufacturer };
  if (typeof manufacturer === "object") {
    const name = manufacturer.name ?? manufacturer.slug ?? manufacturer.display ?? null;
    const slug = manufacturer.slug ?? manufacturer.name ?? null;
    return { ...manufacturer, name, slug } as { id?: number | string; name?: string | null; slug?: string | null };
  }
  return null;
};

const normalizeNetboxDeviceType = (deviceType: any) => {
  if (!deviceType) return null;
  if (typeof deviceType === "string") return { model: deviceType, name: deviceType, slug: deviceType };
  if (typeof deviceType === "object") {
    const model = deviceType.model ?? deviceType.name ?? deviceType.slug ?? deviceType.display ?? null;
    const slug = deviceType.slug ?? deviceType.model ?? deviceType.name ?? null;
    return { ...deviceType, model, slug, name: deviceType.name ?? model ?? slug ?? null } as {
      id?: number | string;
      name?: string | null;
      model?: string | null;
      slug?: string | null;
    };
  }
  return null;
};

const normalizeRackFace = (face: any): RackFace => {
  if (face && typeof face === "object") {
    const value = (face as any).value ?? (face as any).slug ?? (face as any).name ?? (face as any).label;
    return normalizeRackFace(value);
  }
  const normalized = typeof face === "string" ? face.toLowerCase() : face;
  if (normalized === "rear") return "rear";
  return "front";
};

const normalizePortType = (raw: any): string => {
  if (!raw) return "GEN";
  if (typeof raw === "string") return raw.toUpperCase();
  const val = raw.value || raw.slug || raw.name || raw.label || raw.display;
  return (val ? String(val) : "GEN").toUpperCase();
};

const rearPortName = (raw: any): string | undefined => {
  if (!raw) return undefined;
  if (typeof raw === "string") return raw;
  if (typeof raw === "number") return String(raw);
  return raw.name || raw.label || raw.display || raw.slug || raw.id || undefined;
};

class RackViewErrorBoundary extends React.Component<
  { children: React.ReactNode; debug?: { rackLayout: RackLayoutState; devices: Device[] } },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode; debug?: { rackLayout: RackLayoutState; devices: Device[] } }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Render error in rack view", error, errorInfo, {
      rackLayout: this.props.debug?.rackLayout,
      devices: this.props.debug?.devices,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-red-700 bg-red-950/80 p-4 text-sm text-red-100">
          <div className="text-base font-semibold mb-2">Render error in rack view</div>
          <div className="mb-3 break-words text-red-200">
            {this.state.error?.message || "An unexpected error occurred while rendering the rack view."}
          </div>
          <button
            type="button"
            className="rounded bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-600"
            onClick={() => window.location.reload()}
          >
            Reload project
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const MasterCanvasInner: React.FC<Props> = ({
  graphs,
  setGraphs,
  rackLayout,
  setRackLayout,
  focusedRackId,
  focusedRackDeviceId,
  onRackFocusConsumed,
  onAssignDeviceToLayer,
  projectId,
  onDeviceSelected,
  netboxSelection,
  onNetboxSelectionChange,
  onProjectRefresh,
  projectSotdbSiteId,
}) => {
  const devices = graphs.master.devices || [];

  // Build a combined device map from ALL canvases (master + layers).
  // This ensures rack display can still find device info even if the device
  // was removed from master canvas but still exists in a layer canvas.
  const allDevicesById = useMemo(() => {
    const map = new Map<string, Device>();
    // Master devices take priority
    for (const d of (graphs.master.devices || [])) {
      map.set(d.id, d);
    }
    // Layer devices fill in gaps (don't overwrite master)
    for (const layerGraph of Object.values(graphs.layers)) {
      for (const d of ((layerGraph as GraphState).devices || [])) {
        if (!map.has(d.id)) {
          map.set(d.id, d);
        }
      }
    }
    return map;
  }, [graphs]);

  const {
    sites: netboxSites,
    locations: netboxLocations,
    racks: netboxRacks,
    roles: netboxRoles,
    deviceTypes: netboxDeviceTypes,
    bayOccupancyByDeviceId,
    bayChildrenByDeviceId,
    refreshSites,
    refreshLocations,
    refreshRacks,
    refreshRoles,
    refreshDeviceTypes,
    refreshBayOccupancy,
    refreshAllAfterSync,
    racksLoadedForKey,
  } = useNetboxRegistry();

  const netboxActivated = useStore((s) => s.ui.netboxActivated);

  // Guard: if a device is placed in a rack but was removed from master canvas,
  // restore it from any layer canvas so the rack always shows device info.
  useEffect(() => {
    const masterIds = new Set((graphs.master.devices || []).map((d) => d.id));
    const rackDeviceIds = new Set<string>();
    for (const rack of rackLayout.racks) {
      for (const slot of rack.devices) {
        if (!(slot as any).isGhost) {
          rackDeviceIds.add(slot.deviceId);
        }
      }
    }

    const missingIds: string[] = [];
    for (const id of rackDeviceIds) {
      if (!masterIds.has(id)) {
        missingIds.push(id);
      }
    }

    if (missingIds.length > 0) {
      // Find these devices in layer canvases or rebuild from snapshot
      const toRestore: Device[] = [];
      for (const id of missingIds) {
        const found = allDevicesById.get(id);
        if (found) {
          toRestore.push(found);
        } else {
          // Rebuild a minimal device from the rack snapshot so the rack
          // always has a Device object to display metadata from.
          const slot = rackLayout.racks
            .flatMap((r) => r.devices)
            .find((s) => s.deviceId === id && !(s as any).isGhost);
          const snap = slot?.deviceSnapshot;
          if (snap) {
            toRestore.push({
              id,
              type: snap.deviceType || "Device",
              x: -9999,
              y: -9999,
              w: 0,
              h: 0,
              ports: snap.ports || [],
              name: snap.name,
              customName: snap.customName,
              manufacturer: snap.manufacturer,
              model: snap.model,
              role: snap.role,
              uHeight: snap.uHeight,
              sotDbDeviceId: snap.sotDbDeviceId,
              color: snap.color,
              source: "sotdb",
              _restoredFromSnapshot: true,
            } as Device);
          } else {
            // No snapshot available (device placed before snapshot feature).
            // Try to rebuild from SoT-DB data by extracting the sotDbDeviceId
            // from the device ID pattern: sotdb-device-{id}-{timestamp}
            const match = id.match(/^sotdb-device-(\d+)-/);
            const sotDbId = match ? Number(match[1]) : null;
            const sotDev = sotDbId ? sotDevices.find((d) => d.id === sotDbId) : null;
            if (sotDev) {
              const roleColor = sotDev.role?.color
                ? `#${sotDev.role.color.replace(/^#/, "")}`
                : sotDev.device_role?.color
                  ? `#${sotDev.device_role.color.replace(/^#/, "")}`
                  : null;
              toRestore.push({
                id,
                type: sotDev.device_type?.model || "Device",
                x: -9999,
                y: -9999,
                w: 0,
                h: 0,
                ports: [],
                name: sotDev.name,
                customName: sotDev.name,
                manufacturer: sotDev.device_type?.manufacturer?.name,
                model: sotDev.device_type?.model,
                role: sotDev.role?.slug || sotDev.device_role?.slug,
                uHeight: sotDev.device_type?.u_height || slot?.height || 1,
                sotDbDeviceId: sotDev.id,
                color: roleColor || "#1f2937",
                source: "sotdb",
                _restoredFromSnapshot: true,
              } as Device);
            }
          }
        }
      }
      if (toRestore.length > 0) {
        setGraphs((prev) => ({
          ...prev,
          master: {
            ...prev.master,
            devices: [...(prev.master.devices || []), ...toRestore],
          },
        }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphs.master.devices, rackLayout.racks]);

  // Migration: retroactively populate deviceSnapshot and label for rack slots
  // that were created before the snapshot feature was added.  This ensures the
  // rack can display device metadata even if the device is later removed.
  useEffect(() => {
    let needsUpdate = false;
    const updatedRacks = rackLayout.racks.map((rack) => ({
      ...rack,
      devices: rack.devices.map((slot) => {
        if (slot.deviceSnapshot && slot.label) return slot; // already has both
        const device =
          allDevicesById.get(slot.deviceId) ||
          (graphs.master.devices || []).find((d) => d.id === slot.deviceId);
        if (!device) return slot; // device not available, cannot populate
        const hasSnapshot = Boolean(slot.deviceSnapshot);
        const hasLabel = Boolean(slot.label);
        if (hasSnapshot && hasLabel) return slot;
        needsUpdate = true;
        const updated = { ...slot } as typeof slot;
        if (!hasLabel) {
          updated.label = getDeviceUiName(device);
        }
        if (!hasSnapshot) {
          updated.deviceSnapshot = {
            name: (device as any).name || (device as any).customName || undefined,
            customName: (device as any).customName || undefined,
            manufacturer:
              (typeof (device as any).manufacturer === "string"
                ? (device as any).manufacturer
                : (device as any).manufacturer?.name) ||
              (device as any).sotDbMeta?.deviceType?.manufacturer?.name ||
              (device as any).device_type?.manufacturer?.name ||
              undefined,
            model:
              (device as any).model ||
              (device as any).sotDbMeta?.deviceType?.model ||
              (device as any).device_type?.model ||
              undefined,
            role:
              (typeof (device as any).role === "string"
                ? (device as any).role
                : (device as any).role?.slug || (device as any).role?.name) ||
              (device as any).sotDbMeta?.role?.name ||
              (device as any).sotDbMeta?.role?.slug ||
              undefined,
            deviceType:
              (device as any).type ||
              (device as any).sotDbMeta?.deviceType?.model ||
              (device as any).device_type?.model ||
              undefined,
            uHeight: (device as any).uHeight || slot.height,
            sotDbDeviceId: (device as any).sotDbDeviceId || undefined,
            color: (device as any).color || slot.color || undefined,
            netboxDeviceId:
              (device as any).netboxDeviceId || slot.netboxDeviceId || undefined,
            ports: (device as any).ports || undefined,
          };
        }
        return updated;
      }),
    }));
    if (needsUpdate) {
      setRackLayout((prev) => ({ ...prev, racks: updatedRacks }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphs.master.devices, rackLayout.racks]);

  useEffect(() => {
    if (!projectId) return;
    void refreshBayOccupancy();
    // Intentionally run once per project change to avoid polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  const roleColorLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const bySlug = new Map<string, string>();
    (netboxRoles || []).forEach((role) => {
      const color = normalizeHexColor((role as any)?.color ?? (role as any)?.colour ?? null);
      if (!color) return;
      if (role.id != null) byId.set(String(role.id), color);
      const slug = (role.slug || role.name || (role as any)?.label || (role as any)?.display || "")
        .toString()
        .toLowerCase();
      if (slug) bySlug.set(slug, color);
    });
    return { byId, bySlug };
  }, [netboxRoles]);
  const resolveRoleColorFromRegistry = (role?: { id?: number | string | null; slug?: string | null; name?: string | null } | string | number | null) => {
    if (!role) return null;
    if (typeof role === "string" || typeof role === "number") {
      const asString = String(role);
      const byIdDirect = roleColorLookup.byId.get(asString);
      if (byIdDirect) return byIdDirect;
      const slugDirect = asString.toLowerCase();
      if (slugDirect && roleColorLookup.bySlug.has(slugDirect)) {
        return roleColorLookup.bySlug.get(slugDirect) ?? null;
      }
    }
    const byId = (role as any).id != null ? roleColorLookup.byId.get(String((role as any).id)) : null;
    if (byId) return byId;
    const slug = ((role as any).slug || (role as any).name || (role as any)?.value || (role as any)?.label || "")
      .toString()
      .toLowerCase();
    if (slug && roleColorLookup.bySlug.has(slug)) {
      return roleColorLookup.bySlug.get(slug) ?? null;
    }
    return null;
  };
  const resolveRoleColor = (roleValue: string | null | undefined): string | null => {
    if (!roleValue) return null;
    const normalized = roleValue.toString().toLowerCase();
    const match = (netboxRoles || []).find((r) => {
      const slug = (r.slug || "").toLowerCase();
      const name = (r.name || "").toLowerCase();
      return slug === normalized || name === normalized || String(r.id) === normalized;
    });
    return (
      normalizeHexColor((match as any)?.color ?? (match as any)?.colour ?? null) ??
      resolveRoleColorFromRegistry(match || null)
    );
  };

  const selectionStorageKey = useMemo(
    () => (projectId ? `master.netbox.selection.${projectId}` : null),
    [projectId],
  );
  const dataSourceStorageKey = useMemo(
    () => (projectId ? `master.dataSource.${projectId}` : null),
    [projectId],
  );
  const sotSelectionStorageKey = useMemo(
    () => (projectId ? `master.sotdb.selection.${projectId}` : null),
    [projectId],
  );
  const persistedSelectionRef = useRef<{
    siteId?: string | null;
    siteSlug?: string | null;
    locationId?: string | null;
    rackId?: string | null;
  } | null>(null);
  const persistedSelectionKeyRef = useRef<string | null>(null);

  if (typeof window !== "undefined" && selectionStorageKey && persistedSelectionKeyRef.current !== selectionStorageKey) {
    try {
      persistedSelectionRef.current = JSON.parse(
        window.localStorage.getItem(selectionStorageKey) || "null",
      );
    } catch (e) {
      console.warn("Failed to parse NetBox selection", e);
      persistedSelectionRef.current = null;
    }
    persistedSelectionKeyRef.current = selectionStorageKey;
  }

  const persistedDataSourceRef = useRef<{
    devicesSource?: DataSource;
    rackSource?: DataSource;
  } | null>(null);
  const persistedDataSourceKeyRef = useRef<string | null>(null);

  if (typeof window !== "undefined" && dataSourceStorageKey && persistedDataSourceKeyRef.current !== dataSourceStorageKey) {
    try {
      persistedDataSourceRef.current = JSON.parse(
        window.localStorage.getItem(dataSourceStorageKey) || "null",
      );
    } catch (e) {
      console.warn("Failed to parse data source preferences", e);
      persistedDataSourceRef.current = null;
    }
    persistedDataSourceKeyRef.current = dataSourceStorageKey;
  }

  const persistedSotSelectionRef = useRef<{
    sotSelectedSiteId?: number | null;
    sotSelectedLocationId?: number | null;
    sotSelectedRackId?: number | null;
    deviceFilterText?: string;
    selectedRoleFilter?: string | null;
    showAllSiteRacks?: boolean;
  } | null>(null);
  const persistedSotSelectionKeyRef = useRef<string | null>(null);

  if (typeof window !== "undefined" && sotSelectionStorageKey && persistedSotSelectionKeyRef.current !== sotSelectionStorageKey) {
    try {
      persistedSotSelectionRef.current = JSON.parse(
        window.localStorage.getItem(sotSelectionStorageKey) || "null",
      );
    } catch (e) {
      console.warn("Failed to parse SoT-DB selection", e);
      persistedSotSelectionRef.current = null;
    }
    persistedSotSelectionKeyRef.current = sotSelectionStorageKey;
  }

  const initialSotSelection = persistedSotSelectionRef.current;
  const initialDataSource = persistedDataSourceRef.current;

  const initialSelection = persistedSelectionRef.current;
  const didHydrateSelection = useRef(false);
  const didHydrateFromNetboxSelection = useRef(false);
  const userChangedSelectionRef = useRef(false);
  const prevSiteIdRef = useRef<string | null>(null);
  const prevLocationIdRef = useRef<string | null>(null);
  const rackRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [viewMode, setViewMode] = useState<MasterViewMode>("layout");
  const [selectedAssignment, setSelectedAssignment] = useState<RackSelection>(null);
  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);
  const [selectedBayChildDeviceId, setSelectedBayChildDeviceId] = useState<string | null>(null);
  const [selectedBayParentDeviceId, setSelectedBayParentDeviceId] = useState<string | null>(null);
  const [importingBayChildId, setImportingBayChildId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [netboxDevices, setNetboxDevices] = useState<NetboxDevice[]>([]);
  const [loadingNetboxDevices, setLoadingNetboxDevices] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(() => {
    const initial = initialSelection?.siteId ?? rackLayout.ui?.netboxSiteId ?? rackLayout.defaultSite ?? null;
    return initial != null ? String(initial) : null;
  });
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(() => {
    const initial =
      initialSelection?.locationId ?? rackLayout.ui?.netboxLocationId ?? rackLayout.defaultLocation ?? null;
    return initial != null ? String(initial) : null;
  });
  const [selectedRackId, setSelectedRackId] = useState<string | null>(() => {
    const initial = initialSelection?.rackId ?? null;
    return initial != null ? String(initial) : null;
  });

  // Data source selection (NetBox vs SoT-DB)
  const [devicesSource, setDevicesSource] = useState<DataSource>(
    () => initialDataSource?.devicesSource ?? "sotdb"
  );
  const [rackSource, setRackSource] = useState<DataSource>(
    () => initialDataSource?.rackSource ?? "sotdb"
  );

  // SoT-DB data
  const [sotSites, setSotSites] = useState<SotSite[]>([]);
  const [sotLocations, setSotLocations] = useState<SotLocation[]>([]);
  const [sotRacks, setSotRacks] = useState<SotRack[]>([]);
  const [sotDevices, setSotDevices] = useState<SotDevice[]>([]);
  const [sotRoles, setSotRoles] = useState<SotDeviceRole[]>([]);
  const [loadingSotData, setLoadingSotData] = useState(false);
  const [sotSelectedSiteId, setSotSelectedSiteId] = useState<number | null>(
    () => initialSotSelection?.sotSelectedSiteId ?? null
  );
  const [sotSelectedLocationId, setSotSelectedLocationId] = useState<number | null>(
    () => initialSotSelection?.sotSelectedLocationId ?? null
  );
  const [sotSelectedRackId, setSotSelectedRackId] = useState<number | null>(
    () => initialSotSelection?.sotSelectedRackId ?? null
  );
  const [deviceFilterText, setDeviceFilterText] = useState(
    () => initialSotSelection?.deviceFilterText ?? ""
  );
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string | null>(
    () => initialSotSelection?.selectedRoleFilter ?? null
  );

  // Show all racks in site (across all locations)
  const [showAllSiteRacks, setShowAllSiteRacks] = useState(
    () => initialSotSelection?.showAllSiteRacks ?? false
  );

  // SoT-DB bay children state
  // sotBayChildren is a slotted array: index = slot position (0-based), null = empty slot.
  // This allows cards to be placed at any desired slot (non-sequential).
  const [sotBayParentDevice, setSotBayParentDevice] = useState<SotDevice | null>(null);
  const [sotBayChildren, setSotBayChildren] = useState<(SotDevice | null)[]>([]);
  const [sotBaySlotCount, setSotBaySlotCount] = useState<number>(0);

  // Helper: build a slotted array from a compact child list, placing each child at its
  // persisted slot_number position (1-based in DB, 0-based in array).
  // Falls back to sequential placement for children without a slot_number.
  const buildSlottedChildren = (children: SotDevice[], slotCount: number): (SotDevice | null)[] => {
    if (slotCount <= 0) return children; // fallback: no slot info, keep compact
    const slotted: (SotDevice | null)[] = Array(slotCount).fill(null);
    const unplaced: SotDevice[] = [];
    // First pass: place children that have a persisted slot_number
    for (const child of children) {
      if (child.slot_number != null && child.slot_number >= 1 && child.slot_number <= slotCount) {
        const idx = child.slot_number - 1; // 1-based to 0-based
        if (slotted[idx] == null) {
          slotted[idx] = child;
        } else {
          unplaced.push(child); // slot conflict, place later
        }
      } else {
        unplaced.push(child);
      }
    }
    // Second pass: fill remaining children into first available empty slots
    let nextSlot = 0;
    for (const child of unplaced) {
      while (nextSlot < slotCount && slotted[nextSlot] != null) nextSlot++;
      if (nextSlot < slotCount) {
        slotted[nextSlot] = child;
        nextSlot++;
      }
    }
    return slotted;
  };

  // Multi-select for Card/Module installation
  const [selectedCardModuleIds, setSelectedCardModuleIds] = useState<Set<number>>(new Set());
  const [installingToSlot, setInstallingToSlot] = useState(false);

  // Multi-select for bay children (cards/modules in frame section below rack)
  const [selectedBayChildIds, setSelectedBayChildIds] = useState<Set<string>>(new Set());

  // Load SoT-DB data
  const loadSotData = useCallback(async () => {
    setLoadingSotData(true);
    try {
      const [sites, roles] = await Promise.all([
        fetchSotSites(),
        fetchSotRoles(),
      ]);
      setSotSites(sites);
      setSotRoles(roles);
    } catch (err) {
      console.warn("[SoT-DB] Failed to load initial data", err);
    } finally {
      setLoadingSotData(false);
    }
  }, []);

  useEffect(() => {
    void loadSotData();
  }, [loadSotData]);

  // Auto-select the project's SoT-DB site when available
  // Skip if we already restored a persisted value
  const didRestoreSotSelection = useRef(initialSotSelection?.sotSelectedSiteId != null);
  useEffect(() => {
    if (didRestoreSotSelection.current) {
      didRestoreSotSelection.current = false;
      return;
    }
    if (projectSotdbSiteId && !sotSelectedSiteId && sotSites.length > 0) {
      const match = sotSites.find((s) => s.id === projectSotdbSiteId);
      if (match) setSotSelectedSiteId(match.id);
    }
  }, [projectSotdbSiteId, sotSelectedSiteId, sotSites]);

  // Only show the project's site(s) in the dropdown when scoped
  const displaySotSites = useMemo(() => {
    if (!projectSotdbSiteId) return sotSites;
    return sotSites.filter((s) => s.id === projectSotdbSiteId);
  }, [sotSites, projectSotdbSiteId]);

  // Load SoT-DB locations when site is selected
  useEffect(() => {
    if (!sotSelectedSiteId) {
      setSotLocations([]);
      return;
    }
    fetchSotLocations({ site_id: sotSelectedSiteId })
      .then(setSotLocations)
      .catch((err) => {
        console.warn("[SoT-DB] Failed to load locations", err);
        setSotLocations([]);
      });
  }, [sotSelectedSiteId]);

  // Load SoT-DB racks when site/location is selected
  useEffect(() => {
    if (!sotSelectedSiteId) {
      setSotRacks([]);
      return;
    }
    // Clear stale racks immediately so the populate effect doesn't use
    // racks from a previously selected location while the fetch is in flight.
    setSotRacks([]);
    fetchSotRacks({ site_id: sotSelectedSiteId, location_id: sotSelectedLocationId ?? undefined })
      .then(setSotRacks)
      .catch((err) => {
        console.warn("[SoT-DB] Failed to load racks", err);
        setSotRacks([]);
      });
  }, [sotSelectedSiteId, sotSelectedLocationId]);

  // Helper: convert SoT-DB racks to rackLayout Rack objects, preserving existing device assignments
  const populateRacksFromSotDb = useCallback((incomingRacks: SotRack[], mode: "replace" | "merge") => {
    setRackLayout((prev) => {
      // Build a map of existing racks by sotDbRackId to preserve device assignments
      const existingBySotDbId = new Map<number, Rack>();
      for (const r of prev.racks) {
        if (r.sotDbRackId) existingBySotDbId.set(r.sotDbRackId, r);
      }

      // Keep non-SoT-DB racks (NetBox, manual) when replacing
      const nonSotDbRacks = mode === "replace"
        ? prev.racks.filter((r) => !r.sotDbRackId)
        : prev.racks;

      // Build new rack list from SoT-DB racks
      const newRacks: Rack[] = incomingRacks.map((sr) => {
        const existing = existingBySotDbId.get(sr.id);
        if (existing) {
          // Update metadata but keep device assignments
          return {
            ...existing,
            name: sr.name,
            uHeight: sr.u_height || 42,
            siteId: String(sr.site_id),
            locationId: sr.location_id ? String(sr.location_id) : undefined,
          };
        }
        // Create new rack entry
        return {
          id: `sotdb-${sr.id}`,
          name: sr.name,
          source: "manual" as const,
          siteId: String(sr.site_id),
          locationId: sr.location_id ? String(sr.location_id) : undefined,
          uHeight: sr.u_height || 42,
          devices: [],
          sotDbRackId: sr.id,
        };
      });

      // For merge: include existing SoT-DB racks not in the incoming list
      let combined: Rack[];
      if (mode === "merge") {
        const incomingIds = new Set(incomingRacks.map((r) => r.id));
        const kept = nonSotDbRacks.filter((r) => !r.sotDbRackId || !incomingIds.has(r.sotDbRackId));
        combined = [...kept, ...newRacks];
      } else {
        combined = [...nonSotDbRacks, ...newRacks];
      }

      const firstRackId = combined.length > 0 ? combined[0].id : null;
      return {
        ...prev,
        racks: combined,
        selectedRackId: firstRackId,
        ui: { ...prev.ui, activeRackId: firstRackId },
      };
    });
    if (incomingRacks.length > 0) {
      setActiveRackId(`sotdb-${incomingRacks[0].id}`);
    }
  }, [setRackLayout]);

  // Pull SoT-DB devices into rack elevation for racks that have no devices assigned yet.
  // This reads rack_id, position, and face from SoT-DB and builds RackSlotDevice entries
  // so that the rack elevation visually displays devices that were assigned in the database.
  const pullRackDevicesFromSotDb = useCallback(async (targetRacks?: Rack[]) => {
    const racksToSync = targetRacks ?? rackLayout.racks;
    const emptyRacks = racksToSync.filter(
      (r) => r.sotDbRackId && (!r.devices || r.devices.length === 0)
    );
    if (emptyRacks.length === 0) return;

    // Fetch devices for each rack from SoT-DB
    const results = await Promise.allSettled(
      emptyRacks.map((r) => fetchSotRackDevices(r.sotDbRackId!))
    );

    const rackDeviceMap = new Map<string, { devices: SotDevice[]; rackId: string }>();
    emptyRacks.forEach((rack, idx) => {
      const result = results[idx];
      if (result.status === "fulfilled" && result.value.length > 0) {
        rackDeviceMap.set(rack.id, { devices: result.value, rackId: rack.id });
      }
    });

    if (rackDeviceMap.size === 0) return;

    // Build new Device objects for the canvas and RackSlotDevice entries for each rack
    const newCanvasDevices: Device[] = [];
    const rackSlotUpdates = new Map<string, RackSlotDevice[]>();

    for (const [rackId, { devices: sotRackDevices }] of rackDeviceMap) {
      const slots: RackSlotDevice[] = [];

      for (const sotDev of sotRackDevices) {
        // Skip devices without position (not placed in rack)
        if (sotDev.position == null || sotDev.position === undefined) continue;
        // Skip child devices (cards/modules inside frames) – they inherit the
        // rack reference but should not occupy their own rack unit slots.
        if (sotDev.parent_device_id) continue;

        const uHeight = sotDev.device_type?.u_height ?? 1;
        const face: RackFace = (sotDev.face === "rear" ? "rear" : "front");
        const roleColorRaw = sotDev.role?.color || sotDev.device_role?.color;
        const roleColor = roleColorRaw
          ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
          : null;
        const isFullDepth = sotDev.device_type?.is_full_depth ?? true;

        // Check if a canvas device already exists for this SoT-DB device
        const existingDevice = devices.find((d) => (d as any).sotDbDeviceId === sotDev.id);
        let deviceId: string;

        if (existingDevice) {
          deviceId = existingDevice.id;
        } else {
          // Create a new canvas device
          deviceId = `sotdb-device-${sotDev.id}-${Date.now()}`;
          const ports: Port[] = [];

          if (sotDev.interfaces) {
            sotDev.interfaces.forEach((iface: any) => {
              const rawDir = (iface.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(iface.name, iface.description);
              ports.push({
                id: `${deviceId}-iface-${iface.id}`,
                name: iface.name,
                type: (iface.type || "other").toUpperCase(),
                direction: dir,
                kind: iface.kind || null,
                source: "leonardo",
                description: iface.description,
              });
            });
          }
          if (sotDev.rear_ports) {
            sotDev.rear_ports.forEach((rp: any) => {
              const rawDir = (rp.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(rp.name, rp.description);
              ports.push({
                id: `${deviceId}-rp-${rp.id}`,
                name: rp.name,
                type: (rp.type || "other").toUpperCase(),
                direction: dir,
                kind: rp.kind || null,
                source: "leonardo",
                positions: rp.positions,
                description: rp.description,
              });
            });
          }
          if (sotDev.front_ports) {
            sotDev.front_ports.forEach((fp: any) => {
              const rawDir = (fp.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(fp.name, fp.description);
              ports.push({
                id: `${deviceId}-fp-${fp.id}`,
                name: fp.name,
                type: (fp.type || "other").toUpperCase(),
                direction: dir,
                kind: fp.kind || null,
                source: "leonardo",
                description: fp.description,
              });
            });
          }

          newCanvasDevices.push({
            id: deviceId,
            type: sotDev.device_type?.model || "Device",
            x: -9999,
            y: -9999,
            w: 200,
            h: 100,
            ports,
            name: sotDev.name,
            customName: sotDev.name,
            model: sotDev.device_type?.model,
            manufacturer: sotDev.device_type?.manufacturer?.name,
            role: sotDev.role?.slug || sotDev.device_role?.slug,
            uHeight,
            sotDbDeviceId: sotDev.id,
            source: "sotdb",
            sotDbRoleColor: roleColor,
            color: roleColor || "#1f2937",
            _restoredFromSnapshot: true,
          } as Device);
        }

        const deviceRef = existingDevice ?? newCanvasDevices.find((d) => d.id === deviceId);
        slots.push({
          deviceId,
          uStart: sotDev.position,
          height: uHeight,
          face,
          color: roleColor || (existingDevice as any)?.color || "#1f2937",
          label: sotDev.name,
          deviceSnapshot: {
            name: sotDev.name,
            customName: sotDev.name,
            manufacturer: sotDev.device_type?.manufacturer?.name,
            model: sotDev.device_type?.model,
            role: sotDev.role?.slug || sotDev.device_role?.slug,
            deviceType: sotDev.device_type?.model,
            uHeight,
            isFullDepth,
            sotDbDeviceId: sotDev.id,
            color: roleColor || "#1f2937",
            ports: deviceRef?.ports,
          },
        });
      }

      if (slots.length > 0) {
        rackSlotUpdates.set(rackId, slots);
      }
    }

    // Add new canvas devices
    if (newCanvasDevices.length > 0) {
      setGraphs((prev) => ({
        ...prev,
        master: {
          ...prev.master,
          devices: [...(prev.master.devices || []), ...newCanvasDevices],
        },
      }));
    }

    // Update rack layout with the fetched devices
    if (rackSlotUpdates.size > 0) {
      setRackLayout((prev) => ({
        ...prev,
        racks: prev.racks.map((r) => {
          const newSlots = rackSlotUpdates.get(r.id);
          if (!newSlots) return r;
          // Merge: keep existing slots, add new ones that don't conflict
          const existingDeviceIds = new Set(r.devices.map((d) => d.deviceId));
          const toAdd = newSlots.filter((s) => !existingDeviceIds.has(s.deviceId));
          return { ...r, devices: [...r.devices, ...toAdd] };
        }),
      }));
      console.info(`[SoT-DB] Auto-populated ${rackSlotUpdates.size} rack(s) with devices from SoT-DB`);
    }
  }, [rackLayout.racks, devices, setGraphs, setRackLayout]);

  // Handler: Show All Racks in site (across all locations), ordered by location order then rack order
  const handleShowAllSiteRacks = useCallback(async () => {
    if (!sotSelectedSiteId) return;
    try {
      // Fetch all racks for the site (no location filter) and all locations for ordering
      const [allSiteRacks, allLocations] = await Promise.all([
        fetchSotRacks({ site_id: sotSelectedSiteId }),
        fetchSotLocations({ site_id: sotSelectedSiteId }),
      ]);

      // Build location order map
      const locationOrderMap = new Map<number, number>();
      allLocations.forEach((loc) => {
        locationOrderMap.set(loc.id, loc.display_order ?? 0);
      });

      // Sort racks: by location display_order first, then by rack display_order, then by name
      const sorted = [...allSiteRacks].sort((a, b) => {
        const locOrderA = a.location_id ? (locationOrderMap.get(a.location_id) ?? 0) : -1;
        const locOrderB = b.location_id ? (locationOrderMap.get(b.location_id) ?? 0) : -1;
        if (locOrderA !== locOrderB) return locOrderA - locOrderB;
        const rackOrderA = a.display_order ?? 0;
        const rackOrderB = b.display_order ?? 0;
        if (rackOrderA !== rackOrderB) return rackOrderA - rackOrderB;
        return a.name.localeCompare(b.name);
      });

      populateRacksFromSotDb(sorted, "replace");
      setShowAllSiteRacks(true);
      showRackNotice(`Loaded ${sorted.length} rack(s) from site`, "success");
    } catch (err) {
      console.warn("[SoT-DB] Failed to load all site racks", err);
      showRackNotice("Failed to load site racks", "error");
    }
  }, [sotSelectedSiteId, populateRacksFromSotDb]);

  // Auto-populate rackLayout when SoT-DB location is picked
  const prevSotLocationRef = useRef<number | null | undefined>(undefined);
  const didInitialRackLoadRef = useRef(false);
  const prevSotRacksRef = useRef<SotRack[]>(sotRacks);
  useEffect(() => {
    // Skip if no site selected or rackSource is not sotdb
    if (rackSource !== "sotdb" || !sotSelectedSiteId) return;
    // Skip if "show all site racks" is active — that mode manages its own racks
    if (showAllSiteRacks) {
      // On initial mount with showAllSiteRacks persisted, trigger a re-load
      if (!didInitialRackLoadRef.current) {
        didInitialRackLoadRef.current = true;
        void handleShowAllSiteRacks();
      }
      return;
    }

    const locationChanged = prevSotLocationRef.current !== sotSelectedLocationId;
    const racksChanged = prevSotRacksRef.current !== sotRacks;

    // If location changed but racks haven't refreshed yet, skip — don't populate
    // stale racks from the previously selected location. Wait for the fetch to complete.
    // (On initial mount didInitialRackLoadRef is false, so this won't block the first load.)
    if (locationChanged && !racksChanged && didInitialRackLoadRef.current) {
      prevSotLocationRef.current = sotSelectedLocationId;
      return;
    }

    // Skip if nothing relevant changed
    if (!locationChanged && !racksChanged && didInitialRackLoadRef.current) return;

    prevSotLocationRef.current = sotSelectedLocationId;
    prevSotRacksRef.current = sotRacks;
    didInitialRackLoadRef.current = true;

    if (sotSelectedLocationId != null && sotRacks.length > 0) {
      populateRacksFromSotDb(sotRacks, "replace");
    } else if (racksChanged && sotSelectedLocationId != null) {
      // Racks were cleared (location change in progress) — clear stale rack layout
      populateRacksFromSotDb([], "replace");
    }
  }, [rackSource, sotSelectedSiteId, sotSelectedLocationId, sotRacks, showAllSiteRacks, populateRacksFromSotDb, handleShowAllSiteRacks]);

  // Auto-pull SoT-DB devices into rack elevation for any racks that have
  // sotDbRackId set but no devices. This ensures that after Docker rebuild
  // or initial rack creation, devices assigned in SoT-DB are visible.
  const pulledRackIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (rackSource !== "sotdb") return;
    const emptyRacks = rackLayout.racks.filter(
      (r) => r.sotDbRackId && (!r.devices || r.devices.length === 0) && !pulledRackIdsRef.current.has(r.id)
    );
    if (emptyRacks.length === 0) return;
    // Mark as in-progress so we don't re-trigger
    emptyRacks.forEach((r) => pulledRackIdsRef.current.add(r.id));
    void pullRackDevicesFromSotDb(emptyRacks).catch((err) => {
      console.warn("[SoT-DB] Failed to auto-pull rack devices:", err);
      // Allow retry on next render
      emptyRacks.forEach((r) => pulledRackIdsRef.current.delete(r.id));
    });
  }, [rackSource, rackLayout.racks, pullRackDevicesFromSotDb]);

  // Load SoT-DB devices when site is selected
  useEffect(() => {
    if (devicesSource !== "sotdb" || !sotSelectedSiteId) {
      setSotDevices([]);
      return;
    }
    fetchSotDevices({ site_id: sotSelectedSiteId })
      .then(setSotDevices)
      .catch((err) => {
        console.warn("[SoT-DB] Failed to load devices", err);
        setSotDevices([]);
      });
  }, [devicesSource, sotSelectedSiteId]);

  // Migration: populate isFullDepth in rack snapshots from SoT-DB device type data.
  // Runs when sotDevices loads so existing rack slots get the correct full-depth flag.
  useEffect(() => {
    if (sotDevices.length === 0) return;
    let needsUpdate = false;
    const updatedRacks = rackLayout.racks.map((rack) => ({
      ...rack,
      devices: rack.devices.map((slot) => {
        if (!slot.deviceSnapshot || slot.deviceSnapshot.isFullDepth !== undefined) return slot;
        const sotDbId = slot.deviceSnapshot.sotDbDeviceId
          || (slot.deviceId.match(/^sotdb-device-(\d+)-/)?.[1] ? Number(slot.deviceId.match(/^sotdb-device-(\d+)-/)?.[1]) : null);
        if (!sotDbId) return slot;
        const sotDev = sotDevices.find((sd) => sd.id === sotDbId);
        if (sotDev?.device_type?.is_full_depth === undefined) return slot;
        needsUpdate = true;
        return { ...slot, deviceSnapshot: { ...slot.deviceSnapshot, isFullDepth: sotDev.device_type.is_full_depth } };
      }),
    }));
    if (needsUpdate) {
      setRackLayout((prev) => ({ ...prev, racks: updatedRacks }));
    }
  }, [sotDevices, rackLayout.racks]);

  // When switching projects, reset NetBox selection + hydration flags so
  // site/location/rack state does not leak from the previous project.
  const prevProjectIdRef = useRef<string | null>(projectId ?? null);
  useEffect(() => {
    if (!projectId) return;

    // Only reset selections when actually switching to a DIFFERENT project
    // On F5 reload (same project), persisted state from localStorage is already loaded via useState initializers
    if (prevProjectIdRef.current === projectId) return;
    prevProjectIdRef.current = projectId;

    // reset hydration / change tracking
    didHydrateSelection.current = false;
    didHydrateFromNetboxSelection.current = false;
    userChangedSelectionRef.current = false;
    prevSiteIdRef.current = null;
    prevLocationIdRef.current = null;

    // clear current selection; the hydration effect below will re-derive
    // the correct values from localStorage / defaults / netboxSelection
    setSelectedSiteId(null);
    setSelectedLocationId(null);
    setSelectedRackId(null);

    // Also reset SoT-DB selection and reload sites for the new project
    setSotSelectedSiteId(null);
    setSotSelectedLocationId(null);
    setSotSelectedRackId(null);
    void loadSotData();
  }, [projectId, loadSotData]);
  const [activeRackId, setActiveRackId] = useState<string | null>(
    rackLayout.ui?.activeRackId ?? rackLayout.selectedRackId ?? null,
  );
  const [rackNotice, setRackNotice] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const rackNoticeTimeout = useRef<number | null>(null);
  const [rackForm, setRackForm] = useState({
    name: "",
    site: "",
    location: "",
    uHeight: 42,
  });
  const [syncingRackId, setSyncingRackId] = useState<string | null>(null);
  const [syncingSotDbRackId, setSyncingSotDbRackId] = useState<string | null>(null);
  const [refreshingRackId, setRefreshingRackId] = useState<string | null>(null);
  // Rack view mode: "simple" = current default, "real" = show device type images
  const [rackViewMode, setRackViewMode] = useState<"simple" | "real">("simple");
  const [sotDeviceTypes, setSotDeviceTypes] = useState<SotDeviceType[]>([]);

  // Load device types when real view is activated (for device images)
  useEffect(() => {
    if (rackViewMode === "real") {
      fetchSotDeviceTypes().then(setSotDeviceTypes).catch(() => {});
    }
  }, [rackViewMode]);

  const [rackConflict, setRackConflict] = useState<{ rackId: string; currentVersion?: string | null; lastSeen?: string | null } | null>(null);
  const [showRegisterRackModal, setShowRegisterRackModal] = useState(false);
  const [dragHover, setDragHover] = useState<{ rackId: string; face: RackFace; targetU: number; height: number } | null>(null);

  const selectedSite = useMemo(
    () => netboxSites.find((s) => String(s.id) === selectedSiteId) ?? null,
    [netboxSites, selectedSiteId],
  );
  const selectedSiteSlug = useMemo(
    () => selectedSite?.slug || selectedSite?.name || null,
    [selectedSite],
  );
  const selectedSiteName = useMemo(() => selectedSite?.name ?? null, [selectedSite]);
  const selectedLocation = useMemo(
    () => netboxLocations.find((l) => String(l.id) === selectedLocationId) ?? null,
    [netboxLocations, selectedLocationId],
  );
  const selectedLocationName = useMemo(
    () => selectedLocation?.name ?? null,
    [selectedLocation],
  );

  useEffect(() => {
    if (!selectedSiteSlug || !netboxActivated) {
      setNetboxDevices([]);
      return;
    }
    let cancelled = false;
    setLoadingNetboxDevices(true);
    fetchNetboxDevicesBySite(selectedSiteSlug, 500, { includePorts: true })
      .then((rows) => {
        if (!cancelled) setNetboxDevices(rows);
      })
      .catch((err) => {
        console.warn("[NetBox] device refresh failed", err);
        if (!cancelled) setNetboxDevices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingNetboxDevices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSiteSlug, netboxSites]);

  const selectRack = (rackId: string | null) => {
    setActiveRackId(rackId);
    setRackLayout((prev) => ({
      ...prev,
      selectedRackId: rackId,
      ui: { ...prev.ui, activeRackId: rackId },
    }));
  };

  useEffect(() => {
    return () => {
      if (rackNoticeTimeout.current) window.clearTimeout(rackNoticeTimeout.current);
    };
  }, []);

  useEffect(() => {
    if (!focusedRackId && !focusedRackDeviceId) return;

    const rackById = focusedRackId
      ? rackLayout.racks.find(
          (r) => r.id === focusedRackId || (r.netboxRackId != null && String(r.netboxRackId) === focusedRackId),
        )
      : null;
    const rackByDevice = focusedRackDeviceId
      ? rackLayout.racks.find((r) => getRealSlotsForRack(r).some((d) => d.deviceId === focusedRackDeviceId))
      : null;
    const rack = rackById ?? rackByDevice;
    if (rack) {
      selectRack(rack.id);
      const placement = getRealSlotsForRack(rack).find((d) => d.deviceId === (focusedRackDeviceId ?? d.deviceId));
      if (placement) {
        setSelectedAssignment({
          rackId: rack.id,
          face: placement.face,
          deviceId: placement.deviceId,
          uStart: placement.uStart,
        });
        setFocusedDeviceId(placement.deviceId);
        setSelectedBayChildDeviceId(null);
      }
      const rackEl = rackRefs.current[rack.id];
      if (rackEl?.scrollIntoView) {
        rackEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    if (onRackFocusConsumed) onRackFocusConsumed();
  }, [focusedRackDeviceId, focusedRackId, onRackFocusConsumed, rackLayout.racks, selectRack]);

  const showRackNotice = (message: string, kind: "success" | "error" = "success") => {
    if (rackNoticeTimeout.current) window.clearTimeout(rackNoticeTimeout.current);
    setRackNotice({ message, kind });
    rackNoticeTimeout.current = window.setTimeout(() => setRackNotice(null), 3000);
  };

  const importBayChildDevice = async (child: BayChildInfo) => {
    if (!projectId) {
      showRackNotice("Missing project id for import", "error");
      return;
    }
    const netboxDeviceId =
      child.netboxDeviceId ?? (child as any).device_id ?? (child as any).id ?? null;
    if (!netboxDeviceId) return;
    if (importingBayChildId === netboxDeviceId) return;
    setImportingBayChildId(netboxDeviceId);
    try {
      await importSingleNetboxDeviceToProject({ project_id: projectId, device_id: netboxDeviceId });
      await refreshAllAfterSync({
        projectId,
        siteSlug: selectedSiteSlug ?? undefined,
        expectedSiteCount: 0,
        expectedLocationCount: 0,
        expectedRackCount: 0,
      });
      await refreshBayOccupancy();
      onProjectRefresh?.();
      showRackNotice("Imported device into Leonardo", "success");
    } catch (err: any) {
      showRackNotice(err?.message || "Failed to import device into Leonardo", "error");
    } finally {
      setImportingBayChildId(null);
    }
  };

  // Install selected Card/Module devices into a Frame/Holder slot in SoT-DB.
  // targetSlotIndex: when installing to a specific empty slot, place the new child there.
  const installCardsToFrame = async (parentSotDbId: number, selectedSotDeviceIds: number[], targetSlotIndex?: number) => {
    if (selectedSotDeviceIds.length === 0 || installingToSlot) return;
    setInstallingToSlot(true);
    try {
      for (const childId of selectedSotDeviceIds) {
        // Set parent and clear rack unit placement (position/face) so the card
        // doesn't overlap the frame in the rack view.  The backend also
        // inherits rack_id from the parent and clears position/face.
        await updateSotDevice(childId, {
          parent_device_id: parentSotDbId,
          position: null,
          face: null,
        });
      }
      // Refresh bay children
      const allDevices = await fetchSotDevices(
        sotBayParentDevice?.site_id ? { site_id: sotBayParentDevice.site_id } : undefined
      );
      const children = allDevices.filter((d) => d.parent_device_id === parentSotDbId);
      // Merge new children into existing slotted array, placing at target slot if specified
      if (targetSlotIndex != null && sotBaySlotCount > 0) {
        const updated = [...sotBayChildren];
        while (updated.length < sotBaySlotCount) updated.push(null);
        const existingIds = new Set(updated.filter(Boolean).map((c) => c!.id));
        const newChildren = children.filter((c) => !existingIds.has(c.id));
        let slotIdx = targetSlotIndex;
        for (const newChild of newChildren) {
          // Place at target slot if empty, otherwise find next empty slot
          while (slotIdx < sotBaySlotCount && updated[slotIdx] != null) slotIdx++;
          if (slotIdx < sotBaySlotCount) {
            updated[slotIdx] = newChild;
            // Persist slot_number to SoT DB (1-based)
            updateSotDevice(newChild.id, { slot_number: slotIdx + 1 }).catch((err) =>
              console.warn("[SoT-DB] Failed to persist slot_number for device", newChild.id, err)
            );
          }
          slotIdx++;
        }
        setSotBayChildren(updated);
      } else {
        // Auto-assign slot numbers for children without persisted slot_number
        const slotted = buildSlottedChildren(children, sotBaySlotCount);
        // Persist any newly assigned slot numbers
        for (let i = 0; i < slotted.length; i++) {
          const child = slotted[i];
          if (child && child.slot_number !== i + 1) {
            updateSotDevice(child.id, { slot_number: i + 1 }).catch((err) =>
              console.warn("[SoT-DB] Failed to persist slot_number for device", child.id, err)
            );
          }
        }
        setSotBayChildren(slotted);
      }
      setSelectedCardModuleIds(new Set());
      showRackNotice(`Installed ${selectedSotDeviceIds.length} device(s) into frame/holder`, "success");
    } catch (err: any) {
      showRackNotice(err?.message || "Failed to install devices", "error");
    } finally {
      setInstallingToSlot(false);
    }
  };

  // Add a SoT-DB device to the master canvas project (without placing in rack)
  const addSotDeviceToProject = (sotDevice: SotDevice): Device | null => {
    // Check if device already in project
    const existing = devices.find((d) => (d as any).sotDbDeviceId === sotDevice.id);
    if (existing) return existing;

    const newDeviceId = `sotdb-device-${sotDevice.id}-${Date.now()}`;
    const ports: Port[] = [];

    if (sotDevice.interfaces) {
      sotDevice.interfaces.forEach((iface: any) => {
        const rawDir = (iface.direction || "").toUpperCase();
        const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(iface.name, iface.description);
        ports.push({
          id: `${newDeviceId}-iface-${iface.id}`,
          name: iface.name,
          type: (iface.type || "other").toUpperCase(),
          direction: dir,
          kind: iface.kind || null,
          source: "leonardo",
          description: iface.description,
        });
      });
    }
    if (sotDevice.rear_ports) {
      sotDevice.rear_ports.forEach((rp: any) => {
        const rawDir = (rp.direction || "").toUpperCase();
        const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(rp.name, rp.description);
        ports.push({
          id: `${newDeviceId}-rp-${rp.id}`,
          name: rp.name,
          type: (rp.type || "other").toUpperCase(),
          direction: dir,
          kind: rp.kind || null,
          source: "leonardo",
          positions: rp.positions,
          description: rp.description,
        });
      });
    }
    if (sotDevice.front_ports) {
      sotDevice.front_ports.forEach((fp: any) => {
        const rawDir = (fp.direction || "").toUpperCase();
        const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(fp.name, fp.description);
        ports.push({
          id: `${newDeviceId}-fp-${fp.id}`,
          name: fp.name,
          type: (fp.type || "other").toUpperCase(),
          direction: dir,
          kind: fp.kind || null,
          source: "leonardo",
          description: fp.description,
        });
      });
    }

    const roleColorRaw = sotDevice.role?.color;
    const normalizedRoleColor = roleColorRaw
      ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
      : null;

    // Cards/modules: 0 U height and inherit rack info from parent frame
    const isCardOrModule = sotDevice.bay_role === "card" || sotDevice.bay_role === "module";
    let inheritedRack = sotDevice.rack ? { id: sotDevice.rack.id, name: sotDevice.rack.name } : null;
    let parentDeviceId: number | null = sotDevice.parent_device_id ?? null;
    if (isCardOrModule && !inheritedRack && parentDeviceId) {
      // Try to inherit rack from parent frame device
      const parentDevice = devices.find((d) => (d as any).sotDbDeviceId === parentDeviceId);
      if (parentDevice) {
        const parentMeta = (parentDevice as any).sotDbMeta;
        if (parentMeta?.rack) {
          inheritedRack = parentMeta.rack;
        }
      }
    }

    const createdDevice = {
      id: newDeviceId,
      type: sotDevice.device_type?.model || "Device",
      x: 100,
      y: 100,
      w: 200,
      h: 100,
      ports,
      name: sotDevice.name,
      customName: sotDevice.name,
      model: sotDevice.device_type?.model,
      manufacturer: sotDevice.device_type?.manufacturer?.name,
      role: sotDevice.role?.slug,
      uHeight: isCardOrModule ? 0 : (sotDevice.device_type?.u_height || 1),
      sotDbDeviceId: sotDevice.id,
      source: "sotdb",
      sotDbRoleColor: normalizedRoleColor,
      color: normalizedRoleColor || "#1f2937",
      sotDbMeta: {
        site: sotDevice.site ? { id: sotDevice.site.id, name: sotDevice.site.name, slug: sotDevice.site.slug } : null,
        location: sotDevice.location ? { id: sotDevice.location.id, name: sotDevice.location.name, slug: sotDevice.location.slug } : null,
        role: sotDevice.role ? { id: sotDevice.role.id, name: sotDevice.role.name, slug: sotDevice.role.slug, color: sotDevice.role.color } : null,
        deviceType: sotDevice.device_type ? {
          id: sotDevice.device_type.id,
          model: sotDevice.device_type.model,
          slug: sotDevice.device_type.slug,
          u_height: sotDevice.device_type.u_height,
          manufacturer: sotDevice.device_type.manufacturer ? {
            id: sotDevice.device_type.manufacturer.id,
            name: sotDevice.device_type.manufacturer.name,
            slug: sotDevice.device_type.manufacturer.slug,
          } : null,
        } : null,
        rack: inheritedRack,
        position: sotDevice.position,
        face: sotDevice.face,
        parentDeviceId: parentDeviceId,
      },
    } as Device;

    setGraphs((prev) => ({
      ...prev,
      master: { ...prev.master, devices: [...(prev.master.devices || []), createdDevice] },
    }));

    return createdDevice;
  };

  // Create a single unified device from multiple Bay children
  const createBayUnifiedDevice = (bayParent: SotDevice, childSotDevices: SotDevice[]): Device | null => {
    if (childSotDevices.length === 0) return null;

    const bayDeviceId = `sotdb-bay-${bayParent.id}-${Date.now()}`;
    const allPorts: Port[] = [];
    const sections: Array<{ sotDeviceId: number; childName: string; bayRole: string; deviceType?: string; portIds: string[] }> = [];

    for (const child of childSotDevices) {
      const sectionPortIds: string[] = [];

      if (child.interfaces) {
        child.interfaces.forEach((iface: any) => {
          const rawDir = (iface.direction || "").toUpperCase();
          const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(iface.name, iface.description);
          const portId = `${bayDeviceId}-${child.id}-iface-${iface.id}`;
          sectionPortIds.push(portId);
          allPorts.push({
            id: portId,
            name: iface.name,
            type: (iface.type || "other").toUpperCase(),
            direction: dir,
            kind: iface.kind || null,
            source: "leonardo",
            description: iface.description,
          });
        });
      }
      if (child.rear_ports) {
        child.rear_ports.forEach((rp: any) => {
          const rawDir = (rp.direction || "").toUpperCase();
          const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(rp.name, rp.description);
          const portId = `${bayDeviceId}-${child.id}-rp-${rp.id}`;
          sectionPortIds.push(portId);
          allPorts.push({
            id: portId,
            name: rp.name,
            type: (rp.type || "other").toUpperCase(),
            direction: dir,
            kind: rp.kind || null,
            source: "leonardo",
            positions: rp.positions,
            description: rp.description,
          });
        });
      }
      if (child.front_ports) {
        child.front_ports.forEach((fp: any) => {
          const rawDir = (fp.direction || "").toUpperCase();
          const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(fp.name, fp.description);
          const portId = `${bayDeviceId}-${child.id}-fp-${fp.id}`;
          sectionPortIds.push(portId);
          allPorts.push({
            id: portId,
            name: fp.name,
            type: (fp.type || "other").toUpperCase(),
            direction: dir,
            kind: fp.kind || null,
            source: "leonardo",
            description: fp.description,
          });
        });
      }

      sections.push({
        sotDeviceId: child.id,
        childName: child.name,
        bayRole: child.bay_role || "card",
        deviceType: child.device_type?.model || undefined,
        portIds: sectionPortIds,
      });
    }

    const roleColorRaw = bayParent.role?.color;
    const normalizedRoleColor = roleColorRaw
      ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
      : null;

    const inheritedRack = bayParent.rack ? { id: bayParent.rack.id, name: bayParent.rack.name } : null;

    // Calculate height based on number of sections and ports
    const maxPortsPerSection = Math.max(...sections.map((s) => s.portIds.length), 1);
    const totalPorts = allPorts.length;
    const estimatedHeight = Math.max(100, 72 + sections.length * 28 + totalPorts * 18);

    const createdDevice = {
      id: bayDeviceId,
      type: bayParent.device_type?.model || "Bay",
      x: 100,
      y: 100,
      w: 240,
      h: estimatedHeight,
      ports: allPorts,
      name: bayParent.name,
      customName: bayParent.name,
      model: bayParent.device_type?.model,
      manufacturer: bayParent.device_type?.manufacturer?.name,
      role: bayParent.role?.slug,
      uHeight: bayParent.device_type?.u_height || 1,
      sotDbDeviceId: bayParent.id,
      source: "sotdb",
      sotDbRoleColor: normalizedRoleColor,
      color: normalizedRoleColor || "#1f2937",
      bayUnified: {
        bayDeviceId: bayParent.id,
        bayName: bayParent.name,
        sections,
      },
      sotDbMeta: {
        site: bayParent.site ? { id: bayParent.site.id, name: bayParent.site.name, slug: bayParent.site.slug } : null,
        location: bayParent.location ? { id: bayParent.location.id, name: bayParent.location.name, slug: bayParent.location.slug } : null,
        role: bayParent.role ? { id: bayParent.role.id, name: bayParent.role.name, slug: bayParent.role.slug, color: bayParent.role.color } : null,
        deviceType: bayParent.device_type ? {
          id: bayParent.device_type.id,
          model: bayParent.device_type.model,
          slug: bayParent.device_type.slug,
          u_height: bayParent.device_type.u_height,
          manufacturer: bayParent.device_type.manufacturer ? {
            id: bayParent.device_type.manufacturer.id,
            name: bayParent.device_type.manufacturer.name,
            slug: bayParent.device_type.manufacturer.slug,
          } : null,
        } : null,
        rack: inheritedRack,
        position: bayParent.position,
        face: bayParent.face,
        parentDeviceId: null,
      },
    } as Device;

    setGraphs((prev) => ({
      ...prev,
      master: { ...prev.master, devices: [...(prev.master.devices || []), createdDevice] },
    }));

    return createdDevice;
  };

  // Create an individual card device to send to canvas with slot metadata
  const createCardDevice = (
    bayParent: SotDevice,
    childSotDevice: SotDevice,
    slotNumber: number,
    totalSlots: number,
  ): Device | null => {
    const cardDeviceId = `sotdb-card-${bayParent.id}-${childSotDevice.id}-${Date.now()}`;
    const ports: Port[] = [];

    if (childSotDevice.interfaces) {
      childSotDevice.interfaces.forEach((iface: any) => {
        const dir = portDirectionFromText(iface.name, iface.description);
        ports.push({
          id: `${cardDeviceId}-iface-${iface.id}`,
          name: iface.name,
          type: (iface.type || "other").toUpperCase(),
          direction: dir,
          kind: "interface",
          source: "leonardo",
          description: iface.description,
        });
      });
    }
    if (childSotDevice.rear_ports) {
      childSotDevice.rear_ports.forEach((rp: any) => {
        const dir = portDirectionFromText(rp.name, rp.description);
        ports.push({
          id: `${cardDeviceId}-rp-${rp.id}`,
          name: rp.name,
          type: (rp.type || "other").toUpperCase(),
          direction: dir,
          kind: "rear_port",
          source: "leonardo",
          positions: rp.positions,
          description: rp.description,
        });
      });
    }
    if (childSotDevice.front_ports) {
      childSotDevice.front_ports.forEach((fp: any) => {
        const dir = portDirectionFromText(fp.name, fp.description);
        ports.push({
          id: `${cardDeviceId}-fp-${fp.id}`,
          name: fp.name,
          type: (fp.type || "other").toUpperCase(),
          direction: dir,
          kind: "front_port",
          source: "leonardo",
          description: fp.description,
        });
      });
    }

    const roleColorRaw = childSotDevice.role?.color || bayParent.role?.color;
    const normalizedRoleColor = roleColorRaw
      ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
      : null;

    const inheritedRack = bayParent.rack ? { id: bayParent.rack.id, name: bayParent.rack.name } : null;
    const estimatedHeight = Math.max(100, 72 + ports.length * 18);

    const createdDevice = {
      id: cardDeviceId,
      type: childSotDevice.device_type?.model || "Card",
      x: 100,
      y: 100,
      w: 220,
      h: estimatedHeight,
      ports,
      name: childSotDevice.name,
      customName: childSotDevice.name,
      model: childSotDevice.device_type?.model,
      manufacturer: childSotDevice.device_type?.manufacturer?.name,
      role: childSotDevice.role?.slug || bayParent.role?.slug,
      uHeight: 0,
      sotDbDeviceId: childSotDevice.id,
      source: "sotdb",
      sotDbRoleColor: normalizedRoleColor,
      color: normalizedRoleColor || "#1f2937",
      cardSlotInfo: {
        frameName: bayParent.name,
        slotNumber,
        totalSlots,
        frameDeviceId: bayParent.id,
      },
      sotDbMeta: {
        site: bayParent.site ? { id: bayParent.site.id, name: bayParent.site.name, slug: bayParent.site.slug } : null,
        location: bayParent.location ? { id: bayParent.location.id, name: bayParent.location.name, slug: bayParent.location.slug } : null,
        role: (childSotDevice.role || bayParent.role) ? {
          id: (childSotDevice.role || bayParent.role)!.id,
          name: (childSotDevice.role || bayParent.role)!.name,
          slug: (childSotDevice.role || bayParent.role)!.slug,
          color: (childSotDevice.role || bayParent.role)!.color,
        } : null,
        deviceType: childSotDevice.device_type ? {
          id: childSotDevice.device_type.id,
          model: childSotDevice.device_type.model,
          slug: childSotDevice.device_type.slug,
          u_height: childSotDevice.device_type.u_height,
          manufacturer: childSotDevice.device_type.manufacturer ? {
            id: childSotDevice.device_type.manufacturer.id,
            name: childSotDevice.device_type.manufacturer.name,
            slug: childSotDevice.device_type.manufacturer.slug,
          } : null,
        } : null,
        rack: inheritedRack,
        position: bayParent.position,
        face: bayParent.face,
        parentDeviceId: bayParent.id,
      },
    } as Device;

    setGraphs((prev) => ({
      ...prev,
      master: { ...prev.master, devices: [...(prev.master.devices || []), createdDevice] },
    }));

    return createdDevice;
  };

  // Send frame as its own device to canvas (without cards)
  const createFrameDevice = (bayParent: SotDevice): Device | null => {
    // Reuse addSotDeviceToProject but it's for the frame itself
    return addSotDeviceToProject(bayParent);
  };

  // Uninstall a device from a Frame/Holder
  const uninstallFromFrame = async (childSotDbId: number) => {
    try {
      // Clear both parent_device_id and slot_number (backend auto-clears slot_number on parent_device_id=null)
      await updateSotDevice(childSotDbId, { parent_device_id: null });
      // Refresh bay children
      if (sotBayParentDevice) {
        const allDevices = await fetchSotDevices(
          sotBayParentDevice.site_id ? { site_id: sotBayParentDevice.site_id } : undefined
        );
        const children = allDevices.filter((d) => d.parent_device_id === sotBayParentDevice.id);
        setSotBayChildren(buildSlottedChildren(children, sotBaySlotCount));
      }
      showRackNotice("Removed device from frame/holder", "success");
    } catch (err: any) {
      showRackNotice(err?.message || "Failed to remove device", "error");
    }
  };

  // Drag state for card slot rearrangement
  const [draggedSlotIndex, setDraggedSlotIndex] = useState<number | null>(null);

  const handleSlotDragStart = (e: React.DragEvent, slotIndex: number) => {
    setDraggedSlotIndex(slotIndex);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-slot-index", String(slotIndex));
  };

  const handleSlotDrop = async (e: React.DragEvent, targetSlotIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const sourceIndexRaw = e.dataTransfer.getData("application/x-slot-index");
    if (!sourceIndexRaw) return;
    const sourceIndex = Number(sourceIndexRaw);
    if (sourceIndex === targetSlotIndex) return;
    if (!sotBayParentDevice) return;

    const sourceChild = sotBayChildren[sourceIndex] ?? null;
    if (!sourceChild) return;

    // Simple swap: move source to target slot, move target (if any) to source slot.
    // The slotted array keeps null gaps so cards stay at their desired positions.
    const reordered = [...sotBayChildren];
    // Ensure array is large enough for the target slot
    while (reordered.length <= targetSlotIndex) reordered.push(null);
    const targetChild = reordered[targetSlotIndex] ?? null;
    reordered[targetSlotIndex] = sourceChild;
    reordered[sourceIndex] = targetChild; // swap (null if target was empty)

    setSotBayChildren(reordered);
    setDraggedSlotIndex(null);

    // Persist slot numbers to SoT DB (1-based)
    try {
      const updates: Promise<any>[] = [];
      if (sourceChild) updates.push(updateSotDevice(sourceChild.id, { slot_number: targetSlotIndex + 1 }));
      if (targetChild) updates.push(updateSotDevice(targetChild.id, { slot_number: sourceIndex + 1 }));
      await Promise.all(updates);
    } catch (err) {
      console.warn("[SoT-DB] Failed to persist slot numbers after rearrangement", err);
    }

    showRackNotice("Card slot rearranged", "success");
  };

  useEffect(() => {
    const resolveSiteIdFromSlug = (slug: string | null | undefined) => {
      if (!slug) return null;
      const match = netboxSites.find((s) => s.slug === slug || s.name === slug);
      return match ? String(match.id) : null;
    };

    if (didHydrateSelection.current && (didHydrateFromNetboxSelection.current || !netboxSelection || userChangedSelectionRef.current)) {
      return;
    }

    const persistedSiteId = initialSelection?.siteId != null ? String(initialSelection.siteId) : null;
    const persistedSiteSlug = initialSelection?.siteSlug ?? null;
    const defaultSiteId =
      rackLayout.ui?.netboxSiteId ?? rackLayout.defaultSite != null
        ? String(rackLayout.ui?.netboxSiteId ?? rackLayout.defaultSite)
        : null;
    const netboxSelectionSiteId = resolveSiteIdFromSlug(netboxSelection?.siteSlug ?? null);

    let nextSiteId =
      selectedSiteId ||
      persistedSiteId ||
      resolveSiteIdFromSlug(persistedSiteSlug) ||
      defaultSiteId ||
      netboxSelectionSiteId;

    if (!nextSiteId && !netboxSites.length) return;
    if (!nextSiteId && netboxSites.length) {
      nextSiteId = String(netboxSites[0].id);
    }

    const persistedLocationId =
      initialSelection?.locationId != null ? String(initialSelection.locationId) : null;
    const defaultLocationId =
      rackLayout.ui?.netboxLocationId ?? rackLayout.defaultLocation != null
        ? String(rackLayout.ui?.netboxLocationId ?? rackLayout.defaultLocation)
        : null;
    const selectionLocationId =
      netboxSelection?.locationId != null ? String(netboxSelection.locationId) : null;

    let nextLocationId = selectedLocationId;
    if (!nextLocationId && nextSiteId) {
      if (persistedSiteId == null || persistedSiteId === nextSiteId || persistedSiteSlug) {
        nextLocationId = persistedLocationId ?? nextLocationId;
      }
      if (!nextLocationId && defaultSiteId && defaultSiteId === nextSiteId) {
        nextLocationId = defaultLocationId ?? nextLocationId;
      }
      if (!nextLocationId && netboxSelectionSiteId && netboxSelectionSiteId === nextSiteId) {
        nextLocationId = selectionLocationId ?? nextLocationId;
      }
    }

    const persistedRackId = initialSelection?.rackId != null ? String(initialSelection.rackId) : null;
    const nextRackId = selectedRackId || (nextLocationId ? persistedRackId : null);

    if (nextSiteId !== selectedSiteId) setSelectedSiteId(nextSiteId);
    if (nextLocationId !== selectedLocationId) setSelectedLocationId(nextLocationId);
    if (nextRackId !== selectedRackId) setSelectedRackId(nextRackId);

    didHydrateSelection.current = true;
    if (netboxSelectionSiteId && netboxSelectionSiteId === nextSiteId) {
      didHydrateFromNetboxSelection.current = true;
    }
  }, [
    initialSelection?.locationId,
    initialSelection?.rackId,
    initialSelection?.siteId,
    initialSelection?.siteSlug,
    netboxSelection?.locationId,
    netboxSelection?.siteSlug,
    netboxSites,
    rackLayout.defaultLocation,
    rackLayout.defaultSite,
    rackLayout.ui?.netboxLocationId,
    rackLayout.ui?.netboxSiteId,
    selectedLocationId,
    selectedRackId,
    selectedSiteId,
  ]);

  useEffect(() => {
    if (!didHydrateSelection.current) {
      prevSiteIdRef.current = selectedSiteId;
      return;
    }
    if (prevSiteIdRef.current && prevSiteIdRef.current !== selectedSiteId) {
      setSelectedLocationId(null);
      setSelectedRackId(null);
    }
    prevSiteIdRef.current = selectedSiteId;
  }, [selectedSiteId]);

  useEffect(() => {
    if (!didHydrateSelection.current) {
      prevLocationIdRef.current = selectedLocationId;
      return;
    }
    if (prevLocationIdRef.current && prevLocationIdRef.current !== selectedLocationId) {
      setSelectedRackId(null);
    }
    prevLocationIdRef.current = selectedLocationId;
  }, [selectedLocationId]);

  useEffect(() => {
    if (!selectedSiteSlug) return;
    void refreshLocations(selectedSiteSlug);
  }, [refreshLocations, selectedSiteSlug]);

  useEffect(() => {
    if (!selectedSiteSlug || !selectedLocationId) return;
    const locationIdNum = Number(selectedLocationId);
    if (!Number.isFinite(locationIdNum)) return;
    void refreshRacks(selectedSiteSlug, locationIdNum);
  }, [refreshRacks, selectedLocationId, selectedSiteSlug]);

  const siteOptions: NetboxSite[] = netboxSites ?? [];
  const locationOptions: NetboxLocation[] = selectedSiteId
    ? (netboxLocations ?? []).filter((loc) => {
        const locSiteId =
          (loc as any).site_id ??
          loc.site?.id ??
          null;

        if (!locSiteId) return false;
        return String(locSiteId) === selectedSiteId;
      })
    : [];
  const rackOptions: NetboxRack[] = selectedLocationId
    ? (netboxRacks ?? []).filter((rack) => String(rack.location?.id ?? rack.location_id ?? "") === selectedLocationId)
    : [];
  const racksKeyForSelection = useMemo(
    () => (selectedSiteSlug ? `${normalizeSiteKey(selectedSiteSlug)}:${selectedLocationId ?? ""}` : null),
    [selectedLocationId, selectedSiteSlug],
  );
  const racksLoadedForSelection = Boolean(racksKeyForSelection && racksLoadedForKey === racksKeyForSelection);

  useEffect(() => {
    if (!selectedLocationId) return;
    if (!netboxLocations.length) return;
    const stillExists = netboxLocations.some((loc) => String(loc.id) === selectedLocationId);
    if (!stillExists) setSelectedLocationId(null);
  }, [netboxLocations, selectedLocationId]);

  useEffect(() => {
    if (!selectedRackId) return;
    if (!selectedSiteSlug || !selectedLocationId) return;
    if (!racksLoadedForSelection) return;
    const stillExists = rackOptions.some((rack) => String(rack.id) === selectedRackId);
    if (!stillExists) setSelectedRackId(null);
  }, [rackOptions, racksLoadedForSelection, selectedLocationId, selectedRackId, selectedSiteSlug]);

  useEffect(() => {
    if (!onNetboxSelectionChange) return;
    const normalizedLocationId =
      selectedLocationId && selectedLocationId !== "" ? selectedLocationId : null;
    onNetboxSelectionChange({
      siteSlug: selectedSiteSlug ?? null,
      locationId: normalizedLocationId,
    });
  }, [onNetboxSelectionChange, selectedLocationId, selectedSiteSlug]);

  useEffect(() => {
    if (!selectionStorageKey || typeof window === "undefined") return;
    const payload = {
      siteSlug: selectedSiteSlug ?? null,
      siteId: selectedSiteId ? Number(selectedSiteId) : null,
      locationId: selectedLocationId ? Number(selectedLocationId) : null,
      rackId: selectedRackId,
    };
    window.localStorage.setItem(selectionStorageKey, JSON.stringify(payload));
  }, [selectedLocationId, selectedRackId, selectedSiteId, selectedSiteSlug, selectionStorageKey]);

  // Persist data source preferences (NetBox vs SoT-DB tabs)
  useEffect(() => {
    if (!dataSourceStorageKey || typeof window === "undefined") return;
    const payload = {
      devicesSource,
      rackSource,
    };
    window.localStorage.setItem(dataSourceStorageKey, JSON.stringify(payload));
  }, [devicesSource, rackSource, dataSourceStorageKey]);

  // Persist SoT-DB selection preferences
  useEffect(() => {
    if (!sotSelectionStorageKey || typeof window === "undefined") return;
    const payload = {
      sotSelectedSiteId,
      sotSelectedLocationId,
      sotSelectedRackId,
      deviceFilterText,
      selectedRoleFilter,
      showAllSiteRacks,
    };
    window.localStorage.setItem(sotSelectionStorageKey, JSON.stringify(payload));
  }, [sotSelectedSiteId, sotSelectedLocationId, sotSelectedRackId, deviceFilterText, selectedRoleFilter, showAllSiteRacks, sotSelectionStorageKey]);

  useEffect(() => {
    setRackLayout((prev) => {
      const nextUi = {
        ...prev.ui,
        netboxSiteId: selectedSiteId,
        netboxSiteName: selectedSiteName,
        netboxLocationId: selectedLocationId,
        netboxLocationName: selectedLocationName,
        activeRackId: prev.ui?.activeRackId ?? prev.selectedRackId ?? prev.racks[0]?.id ?? null,
      };

      const hasChanges =
        nextUi.netboxSiteId !== prev.ui?.netboxSiteId ||
        nextUi.netboxSiteName !== prev.ui?.netboxSiteName ||
        nextUi.netboxLocationId !== prev.ui?.netboxLocationId ||
        nextUi.netboxLocationName !== prev.ui?.netboxLocationName;

      if (!hasChanges) return prev;

      return {
        ...prev,
        ui: nextUi,
        defaultSite: selectedSiteId ?? prev.defaultSite ?? null,
        defaultLocation: selectedLocationId ?? prev.defaultLocation ?? null,
      };
    });
  }, [selectedLocationId, selectedLocationName, selectedSiteId, selectedSiteName, setRackLayout]);

  const selectedNetboxRack = selectedRackId
    ? rackOptions.find((r) => String(r.id) === selectedRackId)
    : undefined;

  useEffect(() => {
    const preferred =
      rackLayout.ui?.activeRackId ?? rackLayout.selectedRackId ?? rackLayout.racks[0]?.id ?? null;
    if (preferred !== activeRackId) {
      setActiveRackId(preferred);
    }
  }, [activeRackId, rackLayout.racks, rackLayout.selectedRackId, rackLayout.ui?.activeRackId]);

  const activeRack = useMemo(
    () => rackLayout.racks.find((r) => r.id === activeRackId) ?? null,
    [activeRackId, rackLayout.racks],
  );

  const getPreferredFaceForDevice = (deviceId: string): RackFace | null => {
    const device = devices.find((d) => d.id === deviceId);
    const face = (device as any)?.netbox?.face ?? (device as any)?.netbox?.placement?.face;
    return face ? normalizeRackFace(face) : null;
  };

  const normalizeSlot = (slot: RackSlotDevice): RackSlotDevice => ({
    ...slot,
    face: normalizeRackFace(slot.face),
  });

  const selectRealSlots = (slots: RackSlotDevice[]): RackSlotDevice[] => {
    const map = new Map<string, RackSlotDevice>();

    for (const slot of slots || []) {
      const normalizedSlot = normalizeSlot(slot);
      const isGhost = Boolean((slot as any).isGhost);
      if (isGhost) continue;

      const existing = map.get(normalizedSlot.deviceId);
      if (!existing) {
        map.set(normalizedSlot.deviceId, normalizedSlot);
        continue;
      }

      const preferredFace = getPreferredFaceForDevice(normalizedSlot.deviceId);
      const existingFace = normalizeRackFace(existing.face);
      const candidateFace = normalizeRackFace(normalizedSlot.face);

      if (preferredFace && existingFace !== preferredFace && candidateFace === preferredFace) {
        map.set(normalizedSlot.deviceId, normalizedSlot);
        continue;
      }

      if (existingFace !== "front" && candidateFace === "front") {
        map.set(normalizedSlot.deviceId, normalizedSlot);
      }
    }

    return Array.from(map.values());
  };

  const getRealSlotsForRack = (rack: Rack) => selectRealSlots(rack.devices || []);

  const buildGhostSlotsForRack = (rack: Rack): RackSlotDevice[] => {
    // Only render explicit ghost entries; do not mirror real slots across faces.
    const storedGhosts = (rack.devices || []).filter((slot) => (slot as any).isGhost).map(normalizeSlot);
    const combined = [...storedGhosts];
    const dedup = new Map<string, RackSlotDevice>();
    combined.forEach((slot) => {
      const key = `${slot.deviceId}-${slot.face}-${slot.uStart}`;
      if (!dedup.has(key)) {
        dedup.set(key, { ...slot, isGhost: true });
      }
    });
    return Array.from(dedup.values());
  };

  const getFaceAssignments = (rack: Rack, face: RackFace) => {
    const normalizedFace = normalizeRackFace(face);
    const realSlots = getRealSlotsForRack(rack).map(normalizeSlot).filter((d) => d.face === normalizedFace);
    const ghostSlots = buildGhostSlotsForRack(rack).filter((d) => d.face === normalizedFace);

    // Only mirror devices from the opposite face if they are full depth.
    // Non-full-depth devices should only appear on their assigned face.
    // We only check deviceSnapshot.isFullDepth here (set during placement).
    // If isFullDepth is undefined (legacy slots), default to mirroring for backward compat.
    const mirrored = getRealSlotsForRack(rack)
      .map(normalizeSlot)
      .filter((slot) => slot.face !== normalizedFace && slot.deviceSnapshot?.isFullDepth !== false)
      .map((slot) => ({ ...slot, face: normalizedFace, isGhost: true }));

    const dedup = new Map<string, RackSlotDevice>();
    [...ghostSlots, ...mirrored].forEach((slot) => {
      const key = `${slot.deviceId}-${slot.face}-${slot.uStart}-${slot.height}-${(slot as any).isGhost ? "ghost" : "real"}`;
      if (!dedup.has(key)) dedup.set(key, slot);
    });

    return { realSlots, ghostSlots: Array.from(dedup.values()) };
  };

  const resolveSlotColor = (deviceId?: string | null, fallback?: string | null) => {
    const device = deviceId ? devices.find((d) => d.id === deviceId) : null;
    const normalizedDeviceColor = normalizeHexColor((device as any)?.color);
    const normalizedRoleColor =
      normalizeHexColor((device as any)?.netboxRoleColor) ||
      normalizeHexColor((device as any)?.netbox?.role?.color) ||
      normalizeHexColor((device as any)?.netbox?.role?.colour);
    // SoT-DB role color
    const sotDbRoleColor =
      normalizeHexColor((device as any)?.sotDbRoleColor) ||
      (typeof (device as any)?.role === "string" ? sotRoles.find((r) => r.slug === (device as any)?.role)?.color : null);
    const normalizedSotDbRoleColor = sotDbRoleColor ? normalizeHexColor(`#${sotDbRoleColor.replace(/^#/, "")}`) : null;
    const registryRoleColor =
      resolveRoleColorFromRegistry((device as any)?.netbox?.role) ||
      resolveRoleColorFromRegistry((device as any)?.netbox?.deviceRoleId) ||
      resolveRoleColorFromRegistry((device as any)?.role ?? (device as any)?.__nb_role);
    const normalizedFallback = normalizeHexColor(fallback ?? undefined);
    return (
      normalizedDeviceColor ??
      normalizedRoleColor ??
      normalizedSotDbRoleColor ??
      registryRoleColor ??
      normalizedFallback ??
      (device as any)?.color ??
      (device as any)?.netboxRoleColor ??
      fallback ??
      "#1f2937"
    );
  };

  const getDeviceRackHeight = (deviceId: string): number | undefined => {
    const device = devices.find((d) => d.id === deviceId);
    if (!device) return undefined;
    return getDeviceUnitHeight(device) ?? undefined;
  };

  const deviceAssignments = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const rack of rackLayout.racks || []) {
      for (const slot of getRealSlotsForRack(rack) || []) {
        const range = `${slot.uStart}-${slot.uStart + slot.height - 1}`;
        const faceValue = slot.face ?? "front";
        const faceInitialRaw = faceValue ? faceValue.toString().charAt(0) : "";
        const label = `${rack.id} ${safeUpper(faceInitialRaw || "?")}:${range}`;
        // slot.face was sometimes missing from NetBox payloads, causing slot.face[0] to be undefined.
        map[slot.deviceId] = [...(map[slot.deviceId] || []), label];
      }
    }
    return map;
  }, [rackLayout.racks, devices]);

  const projectDevicesByNetboxId = useMemo(() => {
    const map = new Map<number, Device>();
    devices.forEach((device) => {
      const nbMeta = (device as any).netbox || (device as any).netbox_meta || (device as any).netboxMeta || {};
      const candidate =
        (device as any).netbox_id ??
        (device as any).netboxId ??
        (device as any).netbox_device_id ??
        (device as any).netboxDeviceId ??
        nbMeta.id ??
        nbMeta.device_id ??
        nbMeta.netboxDeviceId ??
        null;
      if (candidate == null) return;
      const numeric = Number(candidate);
      if (Number.isFinite(numeric)) map.set(numeric, device);
    });
    return map;
  }, [devices]);

  const siteDevices = useMemo(() => {
    if (!selectedSiteId && !selectedSiteSlug) return [];
    return (netboxDevices ?? []).filter((device) => {
      const site = device.site as NetboxSite | null | undefined;
      const siteId = site?.id != null ? String(site.id) : "";
      const siteSlug = (site?.slug || site?.name || "").toString();
      return (
        (selectedSiteId && siteId === String(selectedSiteId)) ||
        (selectedSiteSlug && siteSlug && siteSlug === selectedSiteSlug)
      );
    });
  }, [netboxDevices, selectedSiteId, selectedSiteSlug]);

  const rackedDeviceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const rack of rackLayout.racks || []) {
      for (const slot of getRealSlotsForRack(rack) || []) {
        ids.add(slot.deviceId);
      }
    }
    return ids;
  }, [rackLayout.racks, devices]);

  const nbRoleOptions = useMemo(
    () =>
      (netboxRoles || []).map((r) => ({
        value: (r.slug || r.name || "").toString(),
        label: r.name || r.slug || (r as any).display || "",
      })),
    [netboxRoles],
  );

  function getDeviceRuHeight(deviceId: string): number | null {
    let maxHeight: number | null = null;
    for (const rack of rackLayout.racks) {
      for (const a of getRealSlotsForRack(rack)) {
        if (a.deviceId === deviceId) {
          if (maxHeight == null || a.height > maxHeight) {
            maxHeight = a.height;
          }
        }
      }
    }
    return maxHeight;
  }

  const selectedDeviceId = focusedDeviceId || selectedAssignment?.deviceId || null;
  const selectedDevice = useMemo(
    () => devices.find((device) => device.id === selectedDeviceId) ?? allDevicesById.get(selectedDeviceId!) ?? null,
    [devices, selectedDeviceId, allDevicesById],
  );
  const selectedBayParentDevice = useMemo(() => {
    if (!selectedBayParentDeviceId) return null;
    return devices.find((device) => device.id === selectedBayParentDeviceId) ?? null;
  }, [devices, selectedBayParentDeviceId]);
  const selectedBayParentNetboxId = useMemo(() => {
    if (!selectedBayParentDevice) return null;
    const nbId =
      (selectedBayParentDevice as any).netboxDeviceId ??
      (selectedBayParentDevice as any).netbox?.id ??
      (selectedBayParentDevice as any).netbox_id ??
      (selectedBayParentDevice as any).netbox?.device_id ??
      null;
    return nbId != null ? Number(nbId) : null;
  }, [selectedBayParentDevice]);
  const selectedBayChildren = useMemo<BayChildInfo[]>(() => {
    if (!selectedBayParentNetboxId) return [];
    const occupancy = bayOccupancyByDeviceId?.[selectedBayParentNetboxId];
    const children =
      (bayChildrenByDeviceId?.[selectedBayParentNetboxId] ?? []).filter((child) => child.bayType !== "module");
    if (!occupancy && !children.length) return [];

    return children.map((child) => ({
      bayName: child.bayName || "Bay",
      position: null,
      bayType: child.bayType ?? "device",
      netboxDeviceId: child.occupantNetboxDeviceId ?? null,
      occupantName: child.occupantName ?? null,
      occupantRoleName: child.occupantRoleName ?? null,
      occupantRoleSlug: child.occupantRoleSlug ?? null,
      occupantManufacturerName: child.occupantManufacturerName ?? null,
      occupantModel: child.occupantModel ?? null,
    }));
  }, [bayChildrenByDeviceId, bayOccupancyByDeviceId, selectedBayParentNetboxId]);
  // activeDeviceId: always prefer the selected bay child (card/module) when set,
  // even if the device hasn't appeared in the devices array yet (async state update).
  const activeDeviceId = selectedBayChildDeviceId || selectedDeviceId;
  const activeDevice = useMemo(() => {
    if (!activeDeviceId) return null;
    return devices.find((d) => d.id === activeDeviceId) ?? allDevicesById.get(activeDeviceId) ?? selectedDevice;
  }, [devices, activeDeviceId, allDevicesById, selectedDevice]);

  useEffect(() => {
    onDeviceSelected?.(activeDeviceId);
  }, [onDeviceSelected, activeDeviceId]);

  useEffect(() => {
    if (!selectedDeviceId && !selectedBayChildDeviceId) {
      if (selectedBayParentDeviceId) {
        setSelectedBayParentDeviceId(null);
      }
      return;
    }
    if (!selectedBayChildDeviceId && selectedDeviceId && selectedDeviceId !== selectedBayParentDeviceId) {
      setSelectedBayParentDeviceId(selectedDeviceId);
    }
  }, [selectedBayChildDeviceId, selectedBayParentDeviceId, selectedDeviceId]);

  // SoT-DB bay children: when a device is selected, check if it's a Frame/Holder and load children
  const selectedSotDbDeviceId = (selectedDevice as any)?.sotDbDeviceId as number | undefined;

  useEffect(() => {
    if (!selectedSotDbDeviceId) {
      setSotBayParentDevice(null);
      setSotBayChildren([]);
      setSotBaySlotCount(0);
      return;
    }

    // Fetch the SoT-DB device to check bay_role and children
    let cancelled = false;
    (async () => {
      try {
        const sotDev = await fetchSotDevice(selectedSotDbDeviceId);
        if (cancelled) return;
        const role = sotDev.bay_role;
        if (role === "frame" || role === "holder" || role === "bay") {
          setSotBayParentDevice(sotDev);
          // Fetch all devices to find children (parent_device_id === this device)
          const allDevices = await fetchSotDevices(
            sotDev.site_id ? { site_id: sotDev.site_id } : undefined
          );
          if (cancelled) return;
          const children = allDevices.filter((d) => d.parent_device_id === sotDev.id);
          // Slot count: prefer bay_capacity from device, fallback to device type bays
          const deviceBayCapacity = sotDev.bay_capacity ?? 0;
          const dtBays = sotDev.device_type?.device_bays?.length ?? 0;
          const dtModuleBays = sotDev.device_type?.module_bays?.length ?? 0;
          const slotCount = deviceBayCapacity > 0 ? deviceBayCapacity : dtBays + dtModuleBays;
          setSotBaySlotCount(slotCount);
          setSotBayChildren(buildSlottedChildren(children, slotCount));
        } else {
          setSotBayParentDevice(null);
          setSotBayChildren([]);
          setSotBaySlotCount(0);
        }
      } catch (err) {
        console.warn("[SoT-DB] Failed to load bay children", err);
        if (!cancelled) {
          setSotBayParentDevice(null);
          setSotBayChildren([]);
          setSotBaySlotCount(0);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [selectedSotDbDeviceId]);

  useEffect(() => {
    if (!selectedAssignment) return;
    const rack = rackLayout.racks.find((r) => r.id === selectedAssignment.rackId);
    if (!rack) return;

    const rackSiteSlug = rack.netboxSiteSlug || (rack.site ?? undefined);
    if (!rackSiteSlug) return;

    const siteMatch = netboxSites.find(
      (s) => s.slug === rackSiteSlug || s.name === rackSiteSlug || String(s.id) === String(rack.netboxSiteId),
    );

    if (siteMatch) {
      const id = String(siteMatch.id);
      if (selectedSiteId !== id) {
        setSelectedSiteId(id);
      }
    }
  }, [netboxSites, rackLayout.racks, selectedAssignment, selectedSiteId]);

  useEffect(() => {
    if (!activeDeviceId) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const meta = LAYER_META.find((m) => m.key === e.key);
      if (!meta) return;
      e.preventDefault();
      // Bay unified: when parent is a Bay, create one merged device (original logic)
      if (sotBayParentDevice && sotBayParentDevice.bay_role === "bay" && sotBayChildren.filter(Boolean).length > 0) {
        let childSotDevices: SotDevice[];
        if (selectedBayChildIds.size > 0) {
          childSotDevices = sotBayChildren.filter((child): child is SotDevice => {
            if (!child) return false;
            const leonardoDev = devices.find((d) => (d as any).sotDbDeviceId === child.id);
            return !!leonardoDev && selectedBayChildIds.has(leonardoDev.id);
          });
        } else {
          childSotDevices = sotBayChildren.filter((c): c is SotDevice => c != null);
        }
        if (childSotDevices.length > 0 && meta.id) {
          const unified = createBayUnifiedDevice(sotBayParentDevice, childSotDevices);
          if (unified) {
            onAssignDeviceToLayer?.(unified.id, meta.id);
            showRackNotice(`Added Bay "${sotBayParentDevice.name}" with ${childSotDevices.length} cards/modules`, "success");
          }
        }
        return;
      }
      // Frame/Holder: send individual cards or just the frame
      if (sotBayParentDevice && (sotBayParentDevice.bay_role === "frame" || sotBayParentDevice.bay_role === "holder")) {
        const totalSlots = sotBaySlotCount || sotBayChildren.filter(Boolean).length;
        if (selectedBayChildIds.size > 0) {
          // Send each selected card as its own device with slot info
          const sentIds: string[] = [];
          for (let i = 0; i < sotBayChildren.length; i++) {
            const child = sotBayChildren[i];
            if (!child) continue;
            const leonardoDev = devices.find((d) => (d as any).sotDbDeviceId === child.id);
            if (!leonardoDev || !selectedBayChildIds.has(leonardoDev.id)) continue;
            const slotNumber = i + 1;
            const cardDev = createCardDevice(sotBayParentDevice, child, slotNumber, totalSlots);
            if (cardDev && meta.id) {
              onAssignDeviceToLayer?.(cardDev.id, meta.id);
              sentIds.push(cardDev.id);
            }
          }
          if (sentIds.length > 0) {
            showRackNotice(`Sent ${sentIds.length} card(s) from "${sotBayParentDevice.name}" to canvas`, "success");
          }
        } else {
          // No cards selected — send just the frame
          if (meta.id) {
            const frameDev = createFrameDevice(sotBayParentDevice);
            if (frameDev) {
              onAssignDeviceToLayer?.(frameDev.id, meta.id);
              showRackNotice(`Sent frame "${sotBayParentDevice.name}" to canvas`, "success");
            }
          }
        }
        return;
      }
      // Send all selected bay children (multi-select), or just the active device
      const idsToSend = selectedBayChildIds.size > 0
        ? [...selectedBayChildIds]
        : [activeDeviceId];
      for (const devId of idsToSend) {
        if (meta.id && devId) onAssignDeviceToLayer?.(devId, meta.id);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDeviceId, selectedBayChildIds, sotBayParentDevice, sotBayChildren, sotBaySlotCount, devices, onAssignDeviceToLayer]);

  // Keyboard Delete/Backspace handler: remove selected device from rack
  useEffect(() => {
    function onKeyDownDelete(e: KeyboardEvent) {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!selectedAssignment) return;
      e.preventDefault();
      void removeDeviceFromRack(selectedAssignment.rackId, selectedAssignment.deviceId);
    }
    window.addEventListener("keydown", onKeyDownDelete);
    return () => window.removeEventListener("keydown", onKeyDownDelete);
  }, [selectedAssignment]);

  const deviceTypeHeightCache = useRef<Map<string, number | null>>(new Map());

  const parseDeviceHeight = (raw: any): number | null => {
    const heightValue =
      raw?.u_height ?? raw?.unit_height ?? raw?.height ?? raw?.u ?? raw?.uHeight ?? raw?.unitHeight ?? null;
    const numericHeight = heightValue == null ? NaN : Number(heightValue);
    if (Number.isFinite(numericHeight) && numericHeight > 0) return numericHeight;
    const displayValue = raw?.display;
    if (displayValue && typeof displayValue === "string") {
      const match = displayValue.match(/(\d+(?:\.\d+)?)\s*[uU]\b/);
      if (match) {
        const parsed = Number(match[1]);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    }
    return null;
  };

  const buildDeviceTypeHeightMap = (rows: any[]): Map<string, number> => {
    const map = new Map<string, number>();
    rows.forEach((row) => {
      const id = row?.id ?? row?.device_type_id ?? row?.device_type;
      const height = parseDeviceHeight(row);
      if (id != null && height != null) {
        map.set(String(id), height);
      }
    });
    return map;
  };

  const deviceTypeHeightLookup = useMemo(() => buildDeviceTypeHeightMap(netboxDeviceTypes || []), [
    netboxDeviceTypes,
  ]);

  const resolveNetboxDeviceHeightSync = (nbDevice: NetboxDevice): number | null => {
    const deviceHeight = parseDeviceHeight(nbDevice);
    if (deviceHeight != null) return deviceHeight;
    const deviceTypeRaw = (nbDevice as any)?.device_type ?? null;
    const typeHeight = parseDeviceHeight(deviceTypeRaw);
    if (typeHeight != null) return typeHeight;
    const deviceTypeId =
      deviceTypeRaw?.id ?? deviceTypeRaw?.device_type_id ?? (nbDevice as any)?.device_type_id ?? (nbDevice as any)?.device_type;
    if (deviceTypeId == null) return null;
    const lookup = deviceTypeHeightLookup.get(String(deviceTypeId));
    return lookup != null ? lookup : null;
  };

  const ensureUniqueDeviceId = (base: string) => {
    const cleanBase = base?.trim() || "netbox-device";
    let candidate = cleanBase;
    let i = 1;
    const occupied = new Set(devices.map((d) => d.id));
    while (occupied.has(candidate)) {
      candidate = `${cleanBase}-${i++}`;
    }
    return candidate;
  };

  const buildDeviceFromNetbox = (nbDevice: NetboxDevice): Device => {
    const deviceTypeRaw = (nbDevice as any)?.device_type ?? null;
    const resolvedHeight = resolveNetboxDeviceHeightSync(nbDevice);
    const deviceTypeWithHeight =
      deviceTypeRaw && resolvedHeight != null
        ? { ...deviceTypeRaw, u_height: resolvedHeight, unit_height: resolvedHeight }
        : deviceTypeRaw;
    const normalizedDeviceType = normalizeNetboxDeviceType(deviceTypeWithHeight);
    const normalizedRole = normalizeNetboxRole((nbDevice as any)?.role ?? (nbDevice as any)?.device_role ?? null);
    const normalizedManufacturer = normalizeNetboxManufacturer(
      (nbDevice as any)?.manufacturer ?? deviceTypeRaw?.manufacturer ?? null,
    );
    const roleColorRaw =
      (normalizedRole as any)?.color ??
      (normalizedRole as any)?.colour ??
      (nbDevice as any)?.role?.color ??
      (nbDevice as any)?.role?.colour ??
      (nbDevice as any)?.device_role?.color ??
      (nbDevice as any)?.device_role?.colour;
    const normalizedRoleColor = normalizeHexColor(roleColorRaw) ?? resolveRoleColorFromRegistry(normalizedRole);
    const resolvedColor = normalizedRoleColor ?? "#1f2937";
    const deviceName = nbDevice.name || (nbDevice as any)?.display || `Device ${nbDevice.id}`;
    const deviceId = ensureUniqueDeviceId(deviceName);

    // Build ports array from port data in the device
    // Ports can come in two formats:
    // 1. Separate arrays: interfaces[], rear_ports[], front_ports[], power_ports[] (from rack import)
    // 2. Single array: ports[] (from include_ports=true in devices-by-site endpoint)
    const ports: Port[] = [];
    const nbAny = nbDevice as any;

    // First check for pre-mapped ports array (from include_ports=true)
    if (Array.isArray(nbAny.ports) && nbAny.ports.length > 0) {
      nbAny.ports.forEach((port: any) => {
        const name = port?.name || "Port";
        const type = normalizePortType(port?.type);
        // Direction comes from backend which reads from description
        const dir = port?.direction?.toUpperCase() === "OUT" ? "OUT" : "IN";
        // Determine kind from port id prefix
        let kind: Port["kind"] = "interface";
        const portId = String(port?.id || "");
        if (portId.startsWith("rp-")) kind = "rear_port";
        else if (portId.startsWith("fp-")) kind = "front_port";
        else if (portId.startsWith("pp-")) kind = "power_port";
        ports.push({
          id: portId || `port-${ports.length + 1}`,
          name,
          type,
          direction: dir,
          kind,
          source: "netbox",
          description: port?.description ?? null,
        });
      });
    }

    // Also map separate port arrays if present (from rack import)
    // Map interfaces if present
    ((nbAny.interfaces as any[]) || []).forEach((iface: any, idx: number) => {
      const name = iface?.name || `Interface ${idx + 1}`;
      const type = normalizePortType(iface?.type);
      const dir = portDirectionFromText(name, iface?.description);
      ports.push({
        id: `if-${iface?.id ?? name ?? idx + 1}`,
        name,
        type,
        direction: dir,
        kind: "interface",
        source: "netbox",
        netboxObjectType: "interface",
        netboxObjectId: iface?.id ?? null,
        description: iface?.description ?? null,
        label: iface?.label ?? null,
      });
    });

    // Map rear ports if present
    ((nbAny.rear_ports as any[]) || []).forEach((rear: any, idx: number) => {
      const name = rear?.name || `Rear ${idx + 1}`;
      const type = normalizePortType(rear?.type);
      const dir = portDirectionFromText(name, rear?.description);
      const positions = rear?.positions ?? rear?.number_of_positions ?? rear?.position ?? null;
      ports.push({
        id: `rp-${rear?.id ?? name ?? idx + 1}`,
        name,
        type,
        direction: dir,
        kind: "rear_port",
        source: "netbox",
        netboxObjectType: "rear_port",
        netboxObjectId: rear?.id ?? null,
        description: rear?.description ?? null,
        positions: positions ?? null,
      });
    });

    // Map front ports if present
    ((nbAny.front_ports as any[]) || []).forEach((front: any, idx: number) => {
      const name = front?.name || `Front ${idx + 1}`;
      const type = normalizePortType(front?.type);
      const dir = portDirectionFromText(name, front?.description);
      const rearName = rearPortName(front?.rear_port);
      const rearPos = front?.rear_port_position ?? front?.rear_port_pos ?? front?.position ?? null;
      ports.push({
        id: `fp-${front?.id ?? name ?? idx + 1}`,
        name,
        type,
        direction: dir,
        kind: "front_port",
        source: "netbox",
        netboxObjectType: "front_port",
        netboxObjectId: front?.id ?? null,
        description: front?.description ?? null,
        rearPortName: rearName ?? null,
        rearPortPosition: rearPos ?? null,
      });
    });

    // Map power ports if present
    ((nbAny.power_ports as any[]) || []).forEach((power: any, idx: number) => {
      const name = power?.name || `Power ${idx + 1}`;
      const type = normalizePortType(power?.type);
      const dir = portDirectionFromText(name, power?.description);
      ports.push({
        id: `pp-${power?.id ?? name ?? idx + 1}`,
        name,
        type,
        direction: dir,
        kind: "power_port",
        source: "netbox",
        netboxObjectType: "power_port",
        netboxObjectId: power?.id ?? null,
        description: power?.description ?? null,
      });
    });

    return {
      id: deviceId,
      type: "device",
      x: 100,
      y: 100,
      w: 160,
      h: 80,
      color: resolvedColor,
      customName: deviceName,
      netboxDeviceId: nbDevice.id,
      netbox: {
        id: nbDevice.id,
        site: nbDevice.site,
        role: normalizedRole,
        manufacturer: normalizedManufacturer,
        deviceType: normalizedDeviceType,
        deviceTypeId: normalizedDeviceType?.id ?? (nbDevice as any)?.device_type_id ?? null,
        deviceRoleId: normalizedRole?.id ?? null,
        status: (nbDevice as any)?.status ?? "active",
        tags: (nbDevice as any)?.tags,
        custom_fields: (nbDevice as any)?.custom_fields,
      } as any,
      role: normalizedRole?.slug || normalizedRole?.name || null,
      manufacturer: normalizedManufacturer?.name || normalizedManufacturer?.slug || null,
      model: normalizedDeviceType?.model || normalizedDeviceType?.name || normalizedDeviceType?.slug || null,
      deviceTypeId: normalizedDeviceType?.id ?? null,
      uHeight: resolvedHeight ?? 1,
      netboxRoleColor: normalizedRoleColor ?? null,
      __nb_device_type: deviceTypeWithHeight ?? normalizedDeviceType ?? deviceTypeRaw,
      __nb_manufacturer: normalizedManufacturer?.name ?? normalizedManufacturer?.slug ?? null,
      __nb_role: normalizedRole?.slug ?? normalizedRole?.name ?? null,
      ports,
    } as Device;
  };

  const resolveNetboxDeviceHeight = async (nbDevice: any, heightHints?: Map<string, number>) => {
    const deviceHeight = parseDeviceHeight(nbDevice);
    if (deviceHeight != null) return deviceHeight;
    const deviceTypeRaw = nbDevice?.device_type ?? null;
    const typeHeight = parseDeviceHeight(deviceTypeRaw);
    if (typeHeight != null) return typeHeight;

    const deviceTypeId =
      deviceTypeRaw?.id ??
      deviceTypeRaw?.device_type_id ??
      nbDevice?.device_type_id ??
      nbDevice?.device_type;
    if (deviceTypeId == null) return null;

    const cacheKey = String(deviceTypeId);
    const cached = deviceTypeHeightCache.current.get(cacheKey);
    if (cached != null) {
      return cached;
    }

    const lookupSources = [heightHints, deviceTypeHeightLookup];
    for (const source of lookupSources) {
      const fromSource = source?.get(cacheKey);
      if (fromSource != null) {
        deviceTypeHeightCache.current.set(cacheKey, fromSource);
        return fromSource;
      }
    }

    deviceTypeHeightCache.current.set(cacheKey, null);
    return null;
  };

  const applyImportedRackDevices = async (rackId: string, payload: NetboxRackDevicesResponse) => {
    try {
      const rackMeta = payload.rack || {};
      const rackVersion = payload.version ?? rackMeta.version ?? rackMeta.last_updated ?? null;
      const rackIdFromPayload = payload.rack_id ?? rackMeta.id;
      const netboxRackId = rackIdFromPayload ?? rackLayout.racks.find((r) => r.id === rackId)?.netboxRackId ?? null;
      const netboxRackName = rackMeta.name ?? rackLayout.racks.find((r) => r.id === rackId)?.netboxRackName;
      const netboxSiteId = (rackMeta.site || {}).id ?? rackLayout.racks.find((r) => r.id === rackId)?.netboxSiteId;
      const netboxLocationId =
        (rackMeta.location || {}).id ?? rackLayout.racks.find((r) => r.id === rackId)?.netboxLocationId;
      const netboxRackHeight = rackMeta.u_height;

      const deviceTypeHeightHints = buildDeviceTypeHeightMap(
        (await refreshDeviceTypes().catch(() => netboxDeviceTypes || [])) || netboxDeviceTypes || [],
      );

      const normalizeEntry = (row: NetboxRackDevice | any): NetboxRackDevice => {
        if (row && typeof row === "object" && "device" in row) {
          return {
            device: (row as NetboxRackDevice).device || {},
            interfaces: (row as NetboxRackDevice).interfaces || [],
            front_ports: (row as NetboxRackDevice).front_ports || [],
            rear_ports: (row as NetboxRackDevice).rear_ports || [],
            power_ports: (row as NetboxRackDevice).power_ports || [],
            cables: (row as NetboxRackDevice).cables || [],
          };
        }
        return {
          device: row || {},
          interfaces: [],
          front_ports: [],
          rear_ports: [],
          power_ports: [],
          cables: [],
        } as NetboxRackDevice;
      };

      const mapNetboxPorts = (entry: NetboxRackDevice) => {
        const nbInterfaces: any[] = [];
        const nbRearPorts: any[] = [];
        const nbFrontPorts: any[] = [];
        const nbPowerPorts: any[] = [];
        const ports: Device["ports"] = [];

        (entry.interfaces || []).forEach((iface: any, idx: number) => {
          const name = iface?.name || `Interface ${idx + 1}`;
          const type = normalizePortType(iface?.type);
          const dir = portDirectionFromText(name, iface?.description);
          nbInterfaces.push({ ...iface, name, type, __direction: dir });
          ports.push({
            id: `if-${iface?.id ?? name ?? idx + 1}`,
            name,
            type,
            direction: dir,
            kind: "interface",
            source: "netbox",
            netboxObjectType: "interface",
            netboxObjectId: iface?.id ?? null,
            description: iface?.description ?? null,
            label: iface?.label ?? null,
          });
        });

        (entry.rear_ports || []).forEach((rear: any, idx: number) => {
          const name = rear?.name || `Rear ${idx + 1}`;
          const type = normalizePortType(rear?.type);
          const dir = portDirectionFromText(name, rear?.description);
          const positions = rear?.positions ?? rear?.number_of_positions ?? rear?.position ?? null;
          nbRearPorts.push({ ...rear, name, type, positions, __direction: dir });
          ports.push({
            id: `rp-${rear?.id ?? name ?? idx + 1}`,
            name,
            type,
            direction: dir,
            kind: "rear_port",
            source: "netbox",
            netboxObjectType: "rear_port",
            netboxObjectId: rear?.id ?? null,
            description: rear?.description ?? null,
            positions: positions ?? null,
          });
        });

        (entry.front_ports || []).forEach((front: any, idx: number) => {
          const name = front?.name || `Front ${idx + 1}`;
          const type = normalizePortType(front?.type);
          const dir = portDirectionFromText(name, front?.description);
          const rearName = rearPortName(front?.rear_port);
          const rearPos = front?.rear_port_position ?? front?.rear_port_pos ?? front?.position ?? null;
          nbFrontPorts.push({
            ...front,
            name,
            type,
            rear_port_name: rearName,
            rear_port_position: rearPos,
            __direction: dir,
          });
          ports.push({
            id: `fp-${front?.id ?? name ?? idx + 1}`,
            name,
            type,
            direction: dir,
            kind: "front_port",
            source: "netbox",
            netboxObjectType: "front_port",
            netboxObjectId: front?.id ?? null,
            description: front?.description ?? null,
            rearPortName: rearName ?? null,
            rearPortPosition: rearPos ?? null,
          });
        });

        (entry.power_ports || []).forEach((power: any, idx: number) => {
          const name = power?.name || `Power ${idx + 1}`;
          const type = normalizePortType(power?.type);
          const dir = portDirectionFromText(name, power?.description);
          nbPowerPorts.push({ ...power, name, type, __direction: dir });
          ports.push({
            id: `pp-${power?.id ?? name ?? idx + 1}`,
            name,
            type,
            direction: dir,
            kind: "power_port",
            source: "netbox",
            netboxObjectType: "power_port",
            netboxObjectId: power?.id ?? null,
            description: power?.description ?? null,
          });
        });

        return { ports, nbInterfaces, nbRearPorts, nbFrontPorts, nbPowerPorts };
      };

      const netboxDevices = (payload.devices || []).map((row) => normalizeEntry(row));
      const deviceUpdates: Record<string, Partial<Device>> = {};
      const newDevices: Device[] = [];
      const existingByNetboxId = new Map<string, Device>();
      devices.forEach((d) => {
        const nbId = (d as any).netboxDeviceId ?? (d as any).netbox?.id;
        if (nbId != null) {
          existingByNetboxId.set(String(nbId), d);
        }
      });

      const ensureUniqueDeviceId = (base: string) => {
        const cleanBase = base?.trim() || "netbox-device";
        let candidate = cleanBase;
        let i = 1;
        const occupied = new Set(devices.map((d) => d.id));
        while (occupied.has(candidate) || newDevices.some((d) => d.id === candidate)) {
          candidate = `${cleanBase}-${i++}`;
        }
        return candidate;
      };

      const importedSlots: RackSlotDevice[] = [];

      for (const entry of netboxDevices) {
        const nbDevice = (entry?.device as any) || {};
        const position = nbDevice.position == null ? null : Number(nbDevice.position);
        const subdeviceRole =
          nbDevice?.device_type?.subdevice_role ??
          nbDevice?.device_type?.subdeviceRole ??
          nbDevice?.subdevice_role ??
          nbDevice?.subdeviceRole ??
          null;
        const isChildDevice = String(subdeviceRole || "").toLowerCase() === "child";
        const hasRackPosition = position != null && !Number.isNaN(position);
        if (!hasRackPosition && !isChildDevice) continue;
        const nbIdStr = nbDevice.id != null ? String(nbDevice.id) : null;
        let matched: Device | undefined;
        if (nbIdStr) {
          matched = existingByNetboxId.get(nbIdStr);
        }
        if (!matched) {
          matched = devices.find((d) => d.id === nbDevice.name);
        }

        let deviceId = matched?.id;
        const deviceTypeRaw = nbDevice.device_type ?? matched?.netbox?.deviceType ?? (matched as any)?.__nb_device_type;
        const deviceTypeId =
          deviceTypeRaw?.id ?? deviceTypeRaw?.device_type_id ?? nbDevice?.device_type_id ?? nbDevice?.device_type ?? null;
        const resolvedHeightRaw =
          (await resolveNetboxDeviceHeight({ ...nbDevice, device_type: deviceTypeRaw }, deviceTypeHeightHints)) ??
          (matched ? getDeviceUnitHeight(matched) : null);
        const numericSlotHeight = resolvedHeightRaw == null ? NaN : Number(resolvedHeightRaw);
        const slotHeight = Number.isFinite(numericSlotHeight) && numericSlotHeight > 0 ? numericSlotHeight : 1;
        const deviceName = nbDevice.name || (nbDevice as any)?.display || (nbDevice as any)?.label || null;
        if (!Number.isFinite(numericSlotHeight) || numericSlotHeight <= 0) {
          console.warn(
            `[NetBox] Missing device height for ${deviceName || nbIdStr || "device"} (type ${deviceTypeId ?? "unknown"}) – defaulting to 1U`,
          );
        }
        const face = normalizeRackFace(nbDevice.face ?? matched?.netbox?.face ?? matched?.netbox?.placement?.face);
        const placementEnd = hasRackPosition ? position + slotHeight - 1 : null;
        const normalizedRole = normalizeNetboxRole(nbDevice.role ?? matched?.netbox?.role ?? (matched as any)?.__nb_role);
        const normalizedManufacturer = normalizeNetboxManufacturer(
          nbDevice.manufacturer ??
          deviceTypeRaw?.manufacturer ??
          matched?.netbox?.manufacturer ??
          (matched as any)?.__nb_manufacturer,
        );
        const deviceTypeHeight = resolvedHeightRaw ?? parseDeviceHeight(deviceTypeRaw);
        if (deviceTypeId != null && deviceTypeHeight != null && !deviceTypeHeightHints.has(String(deviceTypeId))) {
          deviceTypeHeightHints.set(String(deviceTypeId), deviceTypeHeight);
        }
        const deviceTypeWithHeight =
          deviceTypeRaw && typeof deviceTypeRaw === "object" && deviceTypeHeight != null
            ? { ...deviceTypeRaw, u_height: deviceTypeHeight, unit_height: deviceTypeHeight }
            : deviceTypeRaw;
        const normalizedDeviceType = normalizeNetboxDeviceType(
          deviceTypeWithHeight ?? matched?.netbox?.deviceType ?? (matched as any)?.__nb_device_type,
        );
        const portMapping = mapNetboxPorts(entry);
        const rackIdValue = netboxRackId ?? rackId;
        const rackNameValue = netboxRackName ?? rackMeta.name ?? matched?.netbox?.rackName ?? rackId;
        const siteMeta = nbDevice.site ?? rackMeta.site ?? matched?.netbox?.site;
        const locationMeta = nbDevice.location ?? rackMeta.location ?? matched?.netbox?.location;
        const rackSiteSlug = (rackMeta.site || {}).slug;
        const roleColorRaw =
          (normalizedRole as any)?.color ??
          (normalizedRole as any)?.colour ??
          (nbDevice.role as any)?.color ??
          (nbDevice.role as any)?.colour;
        const normalizedRoleColor =
          normalizeHexColor(roleColorRaw) ?? resolveRoleColorFromRegistry(normalizedRole);
        const normalizedExistingColor = normalizeHexColor((matched as any)?.color);
        const resolvedColor =
          normalizedRoleColor ?? normalizedExistingColor ?? (matched as any)?.color ?? "#1f2937";
        const nextNetboxMeta = {
          ...(matched?.netbox || {}),
          id: nbDevice.id,
          rackId: rackIdValue,
          rackName: rackNameValue,
          rack: nbDevice.rack ?? matched?.netbox?.rack ?? { id: rackIdValue, name: rackNameValue },
          position: hasRackPosition ? position : null,
          face,
          site: siteMeta ?? matched?.netbox?.site,
          siteId: siteMeta?.id ?? matched?.netbox?.siteId ?? netboxSiteId ?? null,
          siteSlug: siteMeta?.slug ?? matched?.netbox?.siteSlug ?? rackSiteSlug,
          location: locationMeta ?? matched?.netbox?.location,
          locationId: locationMeta?.id ?? matched?.netbox?.locationId ?? netboxLocationId ?? null,
          placement: {
            ...(matched?.netbox?.placement || {}),
            rackId: rackIdValue,
            rackName: rackNameValue ?? matched?.netbox?.placement?.rackName ?? rackId,
            face,
            uStart: hasRackPosition ? position ?? matched?.netbox?.placement?.uStart ?? null : null,
            uEnd: hasRackPosition ? placementEnd ?? matched?.netbox?.placement?.uEnd ?? null : null,
          },
          lastImportedRackVersion: rackVersion ?? matched?.netbox?.lastImportedRackVersion ?? null,
          role: normalizedRole
            ? { ...normalizedRole, color: normalizedRoleColor ?? (normalizedRole as any)?.color ?? null }
            : normalizedRole,
          manufacturer: normalizedManufacturer,
          manufacturerId: normalizedManufacturer?.id ?? matched?.netbox?.manufacturerId,
          deviceType: normalizedDeviceType,
          deviceTypeId: normalizedDeviceType?.id ?? matched?.netbox?.deviceTypeId,
          deviceRoleId: normalizedRole?.id ?? matched?.netbox?.deviceRoleId,
          tenant: nbDevice.tenant ?? matched?.netbox?.tenant,
          status: nbDevice.status ?? matched?.netbox?.status,
          tags: nbDevice.tags ?? matched?.netbox?.tags,
          custom_fields: nbDevice.custom_fields ?? matched?.netbox?.custom_fields,
        };

        const commonPatch: Partial<Device> = {
          netbox: nextNetboxMeta as any,
          netboxDeviceId: nbDevice.id as any,
          role: normalizedRole?.slug || normalizedRole?.name || matched?.role || null,
          manufacturer: normalizedManufacturer?.name || normalizedManufacturer?.slug || (matched as any)?.manufacturer || null,
          model:
            normalizedDeviceType?.model ||
            normalizedDeviceType?.name ||
            normalizedDeviceType?.slug ||
            (matched as any)?.model ||
            null,
          deviceTypeId: normalizedDeviceType?.id ?? matched?.deviceTypeId,
          uHeight: slotHeight || getDeviceUnitHeight(matched as Device) || 1,
          ports: portMapping.ports,
          __nb_interfaces: portMapping.nbInterfaces,
          __nb_rear_ports: portMapping.nbRearPorts,
          __nb_front_ports: portMapping.nbFrontPorts,
          __nb_power_ports: portMapping.nbPowerPorts,
          __nb_role: normalizedRole?.slug ?? normalizedRole?.name ?? (matched as any)?.__nb_role,
          __nb_device_type:
            deviceTypeWithHeight ?? normalizedDeviceType ?? (matched as any)?.__nb_device_type ?? deviceTypeRaw,
          __nb_manufacturer:
            normalizedManufacturer?.name ??
            normalizedManufacturer?.slug ??
            (matched as any)?.__nb_manufacturer ??
            null,
          __nb_rack: rackIdValue,
          __nb_rack_name: rackNameValue,
          __nb_position: position ?? (matched as any)?.__nb_position ?? null,
          __nb_face: face,
          netboxRoleColor: normalizedRoleColor ?? (matched as any)?.netboxRoleColor ?? null,
        } as Partial<Device>;

        if (!deviceId) {
          deviceId = ensureUniqueDeviceId(nbDevice.name || deviceName || `netbox-${nbDevice.id ?? Date.now()}`);
          const newDevice: Device = {
            id: deviceId,
            type: "device",
            x: 100,
            y: 100,
            w: 160,
            h: 80,
            color: resolvedColor,
            customName: deviceName || "Device",
            ...commonPatch,
            ports: portMapping.ports,
            netboxDeviceId: nbDevice.id as any,
            netbox: nextNetboxMeta,
            __nb_interfaces: portMapping.nbInterfaces,
            __nb_rear_ports: portMapping.nbRearPorts,
            __nb_front_ports: portMapping.nbFrontPorts,
            __nb_power_ports: portMapping.nbPowerPorts,
            __nb_rack: rackIdValue,
            __nb_rack_name: rackNameValue,
            __nb_position: position ?? null,
            __nb_face: face,
            netboxRoleColor: normalizedRoleColor ?? null,
          } as Device;
          newDevices.push(newDevice);
        } else {
          const patch: Partial<Device> = {
            ...(deviceUpdates[deviceId] || {}),
            ...commonPatch,
          } as Partial<Device>;

          const shouldUpdateColor = Boolean(normalizedRoleColor) || !normalizedExistingColor;
          if (shouldUpdateColor) {
            patch.color = resolvedColor;
          }

          deviceUpdates[deviceId] = patch;
        }

        if (hasRackPosition) {
          const resolvedHeight =
            slotHeight ||
            getDeviceUnitHeight(devices.find((d) => d.id === deviceId) as Device) ||
            1;

          importedSlots.push({
            deviceId,
            uStart: position,
            height: resolvedHeight,
            face,
            color: resolvedColor,
            netboxDeviceId: nbDevice.id,
          });
        }
      }

      setGraphs((prev) => {
        const nextDevices = (prev.master.devices || []).map((d) =>
          deviceUpdates[d.id] ? ({ ...d, ...(deviceUpdates[d.id] as any) } as Device) : d,
        );
        return {
          ...prev,
          master: { ...prev.master, devices: [...nextDevices, ...newDevices] },
        };
      });

      setRackLayout((prev) => {
        const updatedRacks = prev.racks.map((r) => {
          if (r.id !== rackId) return r;
          const localOnly = (r.devices || []).filter((d) => !d.netboxDeviceId);
          return {
            ...r,
            netboxRackId: netboxRackId ?? r.netboxRackId,
            netboxRackName: netboxRackName ?? r.netboxRackName,
            netboxSiteId: netboxSiteId ?? r.netboxSiteId,
            netboxSiteName: (rackMeta.site || {}).name ?? r.netboxSiteName,
            netboxLocationId: netboxLocationId ?? r.netboxLocationId,
            netboxLocationName: (rackMeta.location || {}).name ?? r.netboxLocationName,
            uHeight: netboxRackHeight ?? r.uHeight,
            lastImportedVersion: rackVersion ?? r.lastImportedVersion ?? null,
            devices: [...localOnly, ...importedSlots],
          };
        });

        const exists = updatedRacks.some((r) => r.id === rackId);
        const fallbackRackName = rackMeta.name || rackId;

        if (!exists) {
          updatedRacks.push({
            id: rackId,
            name: fallbackRackName,
            source: "netbox",
            siteId: netboxSiteId ?? null,
            netboxSiteName: (rackMeta.site || {}).name ?? null,
            locationId: netboxLocationId ?? null,
            netboxLocationName: (rackMeta.location || {}).name ?? null,
            site: (rackMeta.site || {}).name ?? null,
            location: (rackMeta.location || {}).name ?? null,
            uHeight: netboxRackHeight ?? 42,
            devices: importedSlots,
            netboxRackId: netboxRackId ?? rackId,
            netboxRackName: netboxRackName ?? fallbackRackName,
            netboxSiteId,
            netboxLocationId,
            lastImportedVersion: rackVersion ?? null,
          });
        }

        return { ...prev, racks: updatedRacks };
      });
      return true;
    } catch (err) {
      console.error("Failed to apply NetBox rack devices", err, { rackId, payload });
      showRackNotice("Failed to import rack devices from NetBox", "error");
      return false;
    }
  };

  const refreshRackFromNetbox = async (rack: Rack) => {
    if (!rack.netboxRackId) {
      showRackNotice("Rack is not linked to NetBox", "error");
      return;
    }
    setRefreshingRackId(rack.id);
    try {
      const payload = await fetchNetboxRackDevices(Number(rack.netboxRackId));
      const applied = await applyImportedRackDevices(rack.id, payload);
      if (!applied) return;
      setRackConflict((prev) => (prev?.rackId === rack.id ? null : prev));
      showRackNotice("Rack refreshed from NetBox", "success");
    } catch (e: any) {
      showRackNotice(e?.message || "Failed to refresh from NetBox", "error");
    } finally {
      setRefreshingRackId(null);
    }
  };

  const moveRack = (rackId: string, direction: "up" | "down") => {
    setRackLayout((prev) => {
      const idx = prev.racks.findIndex((r) => r.id === rackId);
      if (idx < 0) return prev;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.racks.length) return prev;
      const nextRacks = [...prev.racks];
      [nextRacks[idx], nextRacks[targetIdx]] = [nextRacks[targetIdx], nextRacks[idx]];
      return { ...prev, racks: nextRacks };
    });
  };

  const addRack = async () => {
    const chosenNetboxRack = selectedRackId
      ? netboxRacks.find((r) => String(r.id) === selectedRackId)
      : undefined;

    const siteFromRack = chosenNetboxRack?.site?.id ?? chosenNetboxRack?.site_id;
    const locationFromRack = chosenNetboxRack?.location?.id ?? chosenNetboxRack?.location_id;
    const siteSlugFromRack = chosenNetboxRack?.site?.slug ?? (chosenNetboxRack as any)?.site_slug ?? undefined;
    const fallbackSite =
      rackForm.site.trim() ||
      (selectedSiteId ? netboxSites.find((s) => String(s.id) === selectedSiteId)?.name ?? "" : "");
    const fallbackLocation =
      rackForm.location.trim() ||
      (selectedLocationId
        ? netboxLocations.find((l) => String(l.id) === selectedLocationId)?.name ?? ""
        : "");
    const siteName = chosenNetboxRack
      ? netboxSites.find((s) => s.id === siteFromRack)?.name || chosenNetboxRack.site?.name || fallbackSite || null
      : fallbackSite || null;
    const locationName = chosenNetboxRack
      ? netboxLocations.find((l) => l.id === locationFromRack)?.name || chosenNetboxRack.location?.name || fallbackLocation || null
      : fallbackLocation || null;
    if (!chosenNetboxRack && !rackForm.name.trim()) {
      showRackNotice("Enter a rack name for manual racks", "error");
      return;
    }

    const netboxRackName = chosenNetboxRack?.name ?? chosenNetboxRack?.display ?? null;
    const rackIdFromNetbox = netboxRackName || (chosenNetboxRack ? String(chosenNetboxRack.id) : null);

    const site = siteOptions.find((s) => String(s.id) === String(siteFromRack ?? selectedSiteId));
    const location = locationOptions.find((l) => String(l.id) === String(locationFromRack ?? selectedLocationId));

    const conflictingRackById = chosenNetboxRack && rackIdFromNetbox
      ? rackLayout.racks.find((r) => r.id === rackIdFromNetbox)
      : undefined;

    if (conflictingRackById && conflictingRackById.netboxRackId == null) {
      showRackNotice("Rack ID already exists in project", "error");
      return;
    }

    const duplicateNetboxRack = chosenNetboxRack
      ? rackLayout.racks.find(
          (r) => r.netboxRackId != null && String(r.netboxRackId) === String(chosenNetboxRack.id),
        ) ||
        rackLayout.racks.find(
          (r) => r.id === rackIdFromNetbox && (r.source === "netbox" || r.netboxRackId != null),
        )
      : undefined;

    if (duplicateNetboxRack) {
      setRackLayout((prev) => ({
        ...prev,
        racks: prev.racks.map((r) =>
          r.id === duplicateNetboxRack.id
            ? {
                ...r,
                source: "netbox",
                netboxRackId: chosenNetboxRack?.id ?? r.netboxRackId,
                netboxRackName: netboxRackName ?? r.netboxRackName,
                netboxSiteId: siteFromRack ?? r.netboxSiteId,
                netboxSiteSlug: siteSlugFromRack ?? r.netboxSiteSlug,
                netboxLocationId: locationFromRack ?? r.netboxLocationId,
                site: siteName ?? r.site,
                location: locationName ?? r.location,
                siteId: siteFromRack ?? r.siteId,
                locationId: locationFromRack ?? r.locationId,
              }
            : r,
        ),
        selectedRackId: duplicateNetboxRack.id,
        ui: { ...prev.ui, activeRackId: duplicateNetboxRack.id },
      }));
      setActiveRackId(duplicateNetboxRack.id);
      setSelectedRackId(null);
      return;
    }

    const manualName = rackForm.name.trim();
    const nextRack: Rack = chosenNetboxRack
      ? {
          id: rackIdFromNetbox || chosenNetboxRack.id?.toString() || "",
          name: rackIdFromNetbox || chosenNetboxRack.id?.toString() || "",
          source: "netbox",
          site: siteName,
          siteId: siteFromRack ?? (selectedSiteId ? Number(selectedSiteId) : null),
          location: locationName,
          locationId: locationFromRack ?? (selectedLocationId ? Number(selectedLocationId) : null),
          uHeight: chosenNetboxRack.u_height || rackForm.uHeight || 42,
          devices: [],
          netboxSiteId: siteFromRack,
          netboxSiteSlug: siteSlugFromRack,
          netboxLocationId: locationFromRack,
          netboxRackId: chosenNetboxRack.id,
          netboxRackName: netboxRackName ?? rackIdFromNetbox ?? undefined,
        }
      : {
          id: manualName,
          name: manualName,
          source: "manual",
          site: rackForm.site.trim() || site?.name || null,
          siteId: selectedSiteId ? Number(selectedSiteId) : null,
          location: rackForm.location.trim() || location?.name || null,
          locationId: selectedLocationId ? Number(selectedLocationId) : null,
          uHeight: rackForm.uHeight || 42,
          devices: [],
        };

    if (!nextRack.id) {
      showRackNotice("Rack identifier is required", "error");
      return;
    }

    const existingRackWithId = rackLayout.racks.find((r) => r.id === nextRack.id);
    if (existingRackWithId && !chosenNetboxRack) {
      showRackNotice("Rack ID must be unique", "error");
      return;
    }

    setRackLayout((prev) => ({
      ...prev,
      racks: [...(prev.racks || []), nextRack],
      selectedRackId: nextRack.id,
      defaultSite: selectedSiteId ?? prev.defaultSite ?? null,
      defaultLocation: selectedLocationId ?? prev.defaultLocation ?? null,
      ui: { ...prev.ui, activeRackId: nextRack.id },
    }));

    setActiveRackId(nextRack.id);

    if (nextRack.netboxRackId) {
      void refreshRackFromNetbox(nextRack);
    }

    setRackForm({ name: "", site: "", location: "", uHeight: 42 });
    setSelectedRackId(null);
  };

  const handleRackHeightChange = (rackId: RackId, value: number) => {
    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.map((r) => (r.id === rackId ? { ...r, uHeight: value } : r)),
    }));
  };


  const applyDeviceRole = (deviceId: string, role: string) => {
    const roleColor = resolveRoleColor(role);
    setGraphs((prev) => {
      const updateGraphDevices = (graph: GraphState): GraphState => {
        let changed = false;
        const devices = (graph.devices || []).map((d) => {
          if (d.id !== deviceId) return d;
          const existingColor = normalizeHexColor((d as any).color);
          const existingRoleColor = normalizeHexColor((d as any).netboxRoleColor);
          const hasCustomColor =
            existingColor && existingRoleColor && existingColor !== existingRoleColor;
          const nextColor =
            roleColor && (!hasCustomColor || existingColor === existingRoleColor)
              ? roleColor
              : existingColor ?? roleColor ?? (d as any).color;
          changed = true;
          return {
            ...(d as Device),
            role,
            color: nextColor ?? (d as any).color,
            netboxRoleColor: roleColor ?? (d as any).netboxRoleColor ?? null,
          };
        });
        return changed ? ({ ...graph, devices } as GraphState) : graph;
      };

      const nextMaster = updateGraphDevices(prev.master);
      let layersChanged = false;
      const nextLayersEntries = Object.entries(prev.layers).map(([key, graph]) => {
        const updated = updateGraphDevices(graph as GraphState);
        if (updated !== graph) layersChanged = true;
        return [key, updated];
      });
      const nextLayers = layersChanged
        ? (Object.fromEntries(nextLayersEntries) as MultiCanvasState["layers"])
        : prev.layers;

      if (nextMaster === prev.master && !layersChanged) return prev;
      return { ...prev, master: nextMaster, layers: nextLayers };
    });

    const slotColor = roleColor ?? resolveSlotColor(deviceId, undefined);
    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.map((rack) => ({
        ...rack,
        devices: rack.devices.map((slot) =>
          slot.deviceId === deviceId ? { ...slot, color: slotColor ?? slot.color } : slot,
        ),
      })),
    }));
  };

  const clearDeviceRackPlacement = (deviceId: string) => {
    const resetGraphPlacement = (graph: GraphState): GraphState => ({
      ...graph,
      devices: (graph.devices || []).map((device) => {
        if (device.id !== deviceId) return device;
        if (!device.netbox) return device;

        return {
          ...device,
          netbox: {
            ...device.netbox,
            rack: null,
            placement: null,
            rackId: null,
            rackName: null,
            position: null,
            face: null,
          },
        } as Device;
      }),
    });

    setGraphs((prev) => ({
      ...prev,
      master: resetGraphPlacement(prev.master),
      layers: Object.fromEntries(
        Object.entries(prev.layers).map(([key, graph]) => [key, resetGraphPlacement(graph as GraphState)]),
      ) as MultiCanvasState["layers"],
    }));
  };

  const resolveNetboxDeviceId = (deviceId: string): number | string | null => {
    const device = allDevicesById.get(deviceId) || devices.find((d) => d.id === deviceId);
    return (
      ((device as any)?.netboxDeviceId as number | string | null | undefined) ??
      ((device as any)?.netbox?.id as number | string | null | undefined) ??
      null
    );
  };

  const buildRackApplyDevices = (rack: Rack) => {
    const slots = getRealSlotsForRack(rack);
    return slots.map((slot) => {
      const device = allDevicesById.get(slot.deviceId) || devices.find((d) => d.id === slot.deviceId);
      const { manufacturerName, modelName } = getDeviceDisplayMeta(device || undefined);
      const netboxDeviceId = slot.netboxDeviceId ?? resolveNetboxDeviceId(slot.deviceId);
      const deviceTypeId =
        (device as any)?.netbox?.deviceTypeId ??
        (device as any)?.deviceTypeId ??
        (device as any)?.netbox?.deviceType?.id ??
        undefined;
      const deviceTypeModel =
        (device as any)?.deviceTypeSlug ||
        (device as any)?.customDeviceModel ||
        (device as any)?.model ||
        modelName ||
        (device as any)?.device_type?.model;
      const deviceType = deviceTypeId ?? deviceTypeModel;
      const role =
        (device as any)?.netbox?.deviceRoleId ||
        (device as any)?.role ||
        (device as any)?.netbox?.role?.slug ||
        (device as any)?.netbox?.role?.name ||
        (device as any)?.__nb_role ||
        (device as any)?.netbox?.role;

      // Get role color from device (supports various field names)
      const roleColor =
        (device as any)?.roleColor ||
        (device as any)?.role_color ||
        (device as any)?.netboxRoleColor ||
        (device as any)?.color ||
        (device as any)?.netbox?.role?.color ||
        (device as any)?.netbox?.roleColor;

      return {
        localId: device?.id ?? slot.deviceId,
        name: getDeviceUiName(device),
        netboxDeviceId: netboxDeviceId != null ? Number(netboxDeviceId) : undefined,
        role: role || undefined,
        roleColor: roleColor || undefined,
        manufacturer:
          (device as any)?.netbox?.manufacturerId ?? manufacturerName ?? (device as any)?.manufacturer,
        deviceType: deviceType,
        status: (device as any)?.status || "active",
        position: slot.uStart,
        face: slot.face,
        uHeight: slot.height,
        ports: (device as any)?.ports || [],
        tags: (device as any)?.tags,
        customFields: (device as any)?.custom_fields,
      };
    });
  };

  const handleSyncActiveRack = async (forcePushOrEvent: boolean | React.MouseEvent = false) => {
    const forcePush = typeof forcePushOrEvent === "boolean" ? forcePushOrEvent : false;
    if (!activeRackId) {
      showRackNotice("Select a rack to sync", "error");
      return;
    }
    const rack = rackLayout.racks.find((r) => r.id === activeRackId);
    if (!rack) {
      showRackNotice("Rack not found", "error");
      return;
    }

    const selectedRackMeta = selectedNetboxRack ?? null;
    const siteSlug =
      selectedRackMeta?.site?.slug ||
      selectedRackMeta?.site_slug ||
      netboxSites.find((s) => String(s.id) === selectedSiteId)?.slug ||
      rack.netboxSiteSlug ||
      rack.netboxSiteName ||
      rack.site ||
      rackForm.site;

    if (!siteSlug) {
      showRackNotice("Set a NetBox site before syncing", "error");
      return;
    }

    const locationId =
      selectedRackMeta?.location?.id ??
      selectedRackMeta?.location_id ??
      (selectedLocationId ? Number(selectedLocationId) : undefined) ??
      rack.netboxLocationId ??
      rack.locationId ??
      null;

    setSyncingRackId(activeRackId);
    setRackConflict(null);
    try {
      let rackRecord: NetboxRack | null = selectedRackMeta ?? null;
      if (!rackRecord && rack.netboxRackId) {
        rackRecord = { id: rack.netboxRackId, name: rack.name } as any;
      }

      if (!rackRecord || !rackRecord.id) {
        rackRecord = await ensureNetboxRack({
          site: siteSlug,
          name: rack.name || rack.id,
          location_id: locationId != null ? Number(locationId) : undefined,
          slug: rack.id,
          u_height: rack.uHeight || 42,
        });
      }

      const rackId = rackRecord?.id;
      if (!rackId) {
        throw new Error("Unable to resolve NetBox rack id");
      }

      const patchPayload: Partial<{ name: string; location: number | null; u_height: number; status: string }> = {};
      if (rack.name && rack.name !== rackRecord.name) {
        patchPayload.name = rack.name;
      }
      if (
        typeof rack.uHeight === "number" &&
        rack.uHeight > 0 &&
        rack.uHeight !== (rackRecord as any).u_height
      ) {
        patchPayload.u_height = rack.uHeight;
      }
      if (
        locationId !== undefined &&
        (rackRecord.location?.id ?? null) !== (locationId ?? null)
      ) {
        patchPayload.location = Number(locationId);
      }

      let patchedRack: NetboxRack | null = rackRecord;
      if (Object.keys(patchPayload).length) {
        try {
          patchedRack = (await patchNetboxRack(rackId, patchPayload)) as NetboxRack;
        } catch (err: any) {
          console.warn(err);
          showRackNotice(`Rack update failed: ${err?.message || String(err)}`, "error");
        }
      }

      const applyPayload = {
        devices: buildRackApplyDevices(rack),
        lastSeenVersion: forcePush ? null : rack.lastImportedVersion ?? null,
        force: forcePush,
      };

      const res = await applyNetboxRack(rackId, applyPayload);
      const resolvedMap = new Map<string, number | null>();
      res.resolvedDevices?.forEach((d) => {
        if (d.localId) {
          resolvedMap.set(d.localId, d.netboxId ?? null);
        }
      });
      const rackVersion = res.rackVersion ?? rack.lastImportedVersion ?? null;
      const slotLookup = new Map<string, RackSlotDevice>(
        getRealSlotsForRack(rack).map((slot) => [slot.deviceId, slot]),
      );

      setRackLayout((prev) => ({
        ...prev,
        racks: prev.racks.map((r) => {
          if (r.id !== rack.id) return r;
          return {
            ...r,
            netboxRackId: rackId,
            netboxRackName: patchedRack?.name || rackRecord?.name || r.name,
            netboxSiteId: r.netboxSiteId ?? (selectedSiteId ? Number(selectedSiteId) : undefined),
            netboxSiteSlug: patchedRack?.site?.slug || rackRecord?.site?.slug || siteSlug,
            netboxSiteName: patchedRack?.site?.name || rackRecord?.site?.name || r.netboxSiteName,
            netboxLocationId:
              r.netboxLocationId ?? patchedRack?.location?.id ?? rackRecord?.location?.id ?? (locationId ?? undefined),
            netboxLocationName:
              patchedRack?.location?.name || rackRecord?.location?.name || r.netboxLocationName,
            lastImportedVersion: rackVersion,
            devices: (r.devices || []).map((slot) =>
              resolvedMap.has(slot.deviceId)
                ? { ...slot, netboxDeviceId: resolvedMap.get(slot.deviceId) ?? slot.netboxDeviceId }
                : slot,
            ),
          };
        }),
      }));

      setGraphs((prev) => {
        const nextDevices = (prev.master.devices || []).map((d) => {
          const resolvedId = resolvedMap.get(d.id);
          const slot = slotLookup.get(d.id);
          if (resolvedId == null && !slot) return d;
          const slotHeight = slot?.height ?? getDeviceUnitHeight(d) ?? 1;
          const uEnd = slot?.uStart != null ? slot.uStart + slotHeight - 1 : null;
          const nextNetbox = {
            ...(d as any).netbox,
            id: resolvedId ?? (d as any).netbox?.id,
            rackId,
            rackName: rack.name || rack.id,
            placement: slot
              ? {
                  ...(d as any).netbox?.placement,
                  rackId,
                  rackName: rack.name || rack.id,
                  face: slot.face,
                  uStart: slot.uStart,
                  uEnd,
                }
              : (d as any).netbox?.placement,
            face: slot?.face ?? (d as any).netbox?.face,
            position: slot?.uStart ?? (d as any).netbox?.position,
            lastImportedRackVersion: rackVersion ?? (d as any).netbox?.lastImportedRackVersion ?? null,
          };
          return { ...(d as any), netbox: nextNetbox, netboxDeviceId: resolvedId ?? (d as any).netboxDeviceId } as Device;
        });
        return { ...prev, master: { ...prev.master, devices: nextDevices } };
      });

      const createdCount = res.created?.length ?? 0;
      const updatedCount = res.updated?.length ?? 0;
      if (res.warnings?.length) {
        showRackNotice(`Rack synced with warnings: ${res.warnings.join("; ")}`, "error");
      } else {
        showRackNotice(`Rack synced: ${createdCount} created, ${updatedCount} updated`);
      }
    } catch (err: any) {
      if (err?.status === 409) {
        const detail = (err.body as any) || {};
        setRackConflict({
          rackId: rack.id,
          currentVersion: detail.currentVersion ?? detail?.detail?.currentVersion ?? null,
          lastSeen: rack.lastImportedVersion ?? null,
        });
        showRackNotice("Rack changed in NetBox. Refresh or force push.", "error");
      } else {
        const detail = err?.body && typeof err.body === "object" ? (err.body as any).detail ?? err.body : null;
        const msg = (detail && String(detail)) || err?.message || "Failed to sync rack";
        showRackNotice(msg, "error");
      }
    } finally {
      setSyncingRackId(null);
    }
  };

  const handleRegisterActiveRack = () => {
    if (!activeRack) return;
    if (activeRack.source === "netbox" || activeRack.netboxRackId) {
      showRackNotice("This rack already exists in NetBox", "error");
      return;
    }
    // Show the registration modal to let user select site and location
    setShowRegisterRackModal(true);
  };

  const completeRackRegistration = async (
    nbRack: { id?: number; name: string; slug?: string },
    selection?: { siteSlug?: string; locationId?: number | null },
  ) => {
    if (!activeRack) return;
    const siteSlug = selection?.siteSlug;
    const locationId = selection?.locationId;

    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.map((r) =>
        r.id === activeRack.id
          ? {
              ...r,
              source: "netbox",
              netboxRackId: nbRack.id,
              netboxRackName: nbRack.name,
              netboxSiteId: r.netboxSiteId,
              netboxSiteSlug: siteSlug ?? r.netboxSiteSlug,
              netboxLocationId: locationId ?? r.netboxLocationId,
              siteId: r.siteId,
              locationId: locationId ?? r.locationId,
            }
          : r,
      ),
    }));
    if (siteSlug) {
      await refreshRacks(siteSlug, locationId ?? undefined, { force: true });
    }
    showRackNotice("Registered in NetBox", "success");
  };

  const handleSyncSotDbRack = async () => {
    if (!activeRackId) return;
    const rack = rackLayout.racks.find((r) => r.id === activeRackId);
    if (!rack) return;

    const sotDbRackId = rack.sotDbRackId;
    if (!sotDbRackId) {
      showRackNotice("This rack has no SoT-DB rack link. Add a rack from SoT-DB first.", "error");
      return;
    }

    setSyncingSotDbRackId(activeRackId);
    try {
      // Sync rack u_height to SoT-DB
      try {
        await updateSotRack(sotDbRackId, { u_height: rack.uHeight });
      } catch (err: any) {
        console.warn("[SoT-DB] Failed to sync rack u_height:", err?.message);
      }

      // --- PULL: Fetch devices from SoT-DB and add any missing ones to the rack ---
      let pulledCount = 0;
      try {
        const sotDbDevicesInRack = await fetchSotRackDevices(sotDbRackId);
        const currentDeviceIds = new Set(
          rack.devices.map((d) => {
            const dev = allDevicesById.get(d.deviceId) || devices.find((dd) => dd.id === d.deviceId);
            return (dev as any)?.sotDbDeviceId;
          }).filter(Boolean)
        );

        const newSlots: RackSlotDevice[] = [];
        const newCanvasDevices: Device[] = [];

        for (const sotDev of sotDbDevicesInRack) {
          if (sotDev.position == null) continue;
          // Skip child devices (cards/modules) – they belong to a frame, not the rack directly
          if (sotDev.parent_device_id) continue;
          if (currentDeviceIds.has(sotDev.id)) continue;

          const uHeight = sotDev.device_type?.u_height ?? 1;
          const face: RackFace = (sotDev.face === "rear" ? "rear" : "front");
          const roleColorRaw = sotDev.role?.color || sotDev.device_role?.color;
          const roleColor = roleColorRaw
            ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
            : null;
          const isFullDepth = sotDev.device_type?.is_full_depth ?? true;

          const existingDevice = devices.find((d) => (d as any).sotDbDeviceId === sotDev.id);
          let deviceId: string;

          if (existingDevice) {
            deviceId = existingDevice.id;
          } else {
            deviceId = `sotdb-device-${sotDev.id}-${Date.now()}`;
            const ports: Port[] = [];
            if (sotDev.interfaces) {
              sotDev.interfaces.forEach((iface: any) => {
                const rawDir = (iface.direction || "").toUpperCase();
                const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(iface.name, iface.description);
                ports.push({ id: `${deviceId}-iface-${iface.id}`, name: iface.name, type: (iface.type || "other").toUpperCase(), direction: dir, kind: iface.kind || null, source: "leonardo", description: iface.description });
              });
            }
            if (sotDev.rear_ports) {
              sotDev.rear_ports.forEach((rp: any) => {
                const rawDir = (rp.direction || "").toUpperCase();
                const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(rp.name, rp.description);
                ports.push({ id: `${deviceId}-rp-${rp.id}`, name: rp.name, type: (rp.type || "other").toUpperCase(), direction: dir, kind: rp.kind || null, source: "leonardo", positions: rp.positions, description: rp.description });
              });
            }
            if (sotDev.front_ports) {
              sotDev.front_ports.forEach((fp: any) => {
                const rawDir = (fp.direction || "").toUpperCase();
                const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(fp.name, fp.description);
                ports.push({ id: `${deviceId}-fp-${fp.id}`, name: fp.name, type: (fp.type || "other").toUpperCase(), direction: dir, kind: fp.kind || null, source: "leonardo", description: fp.description });
              });
            }

            newCanvasDevices.push({
              id: deviceId, type: sotDev.device_type?.model || "Device",
              x: -9999, y: -9999, w: 200, h: 100, ports,
              name: sotDev.name, customName: sotDev.name,
              model: sotDev.device_type?.model, manufacturer: sotDev.device_type?.manufacturer?.name,
              role: sotDev.role?.slug || sotDev.device_role?.slug,
              uHeight, sotDbDeviceId: sotDev.id, source: "sotdb",
              sotDbRoleColor: roleColor, color: roleColor || "#1f2937",
              _restoredFromSnapshot: true,
            } as Device);
          }

          newSlots.push({
            deviceId, uStart: sotDev.position, height: uHeight, face,
            color: roleColor || (existingDevice as any)?.color || "#1f2937",
            label: sotDev.name,
            deviceSnapshot: {
              name: sotDev.name, customName: sotDev.name,
              manufacturer: sotDev.device_type?.manufacturer?.name,
              model: sotDev.device_type?.model,
              role: sotDev.role?.slug || sotDev.device_role?.slug,
              deviceType: sotDev.device_type?.model, uHeight, isFullDepth,
              sotDbDeviceId: sotDev.id,
              color: roleColor || "#1f2937",
            },
          });
          pulledCount++;
        }

        if (newCanvasDevices.length > 0) {
          setGraphs((prev) => ({
            ...prev,
            master: { ...prev.master, devices: [...(prev.master.devices || []), ...newCanvasDevices] },
          }));
        }
        if (newSlots.length > 0) {
          setRackLayout((prev) => ({
            ...prev,
            racks: prev.racks.map((r) => {
              if (r.id !== activeRackId) return r;
              const existingDeviceIds = new Set(r.devices.map((d) => d.deviceId));
              const toAdd = newSlots.filter((s) => !existingDeviceIds.has(s.deviceId));
              return { ...r, devices: [...r.devices, ...toAdd] };
            }),
          }));
        }
      } catch (err: any) {
        console.warn("[SoT-DB] Failed to pull devices from SoT-DB:", err?.message);
      }

      // --- PUSH: Sync current rack placements back to SoT-DB ---
      // Re-read rack after pull updates
      const updatedRack = rackLayout.racks.find((r) => r.id === activeRackId) || rack;
      const realSlots = getRealSlotsForRack(updatedRack);
      let updatedCount = 0;
      let failedCount = 0;

      for (const slot of realSlots) {
        const device = allDevicesById.get(slot.deviceId) || devices.find((d) => d.id === slot.deviceId);
        const sotDbDevId = (device as any)?.sotDbDeviceId;
        if (!sotDbDevId) continue;
        // Skip child devices (cards/modules) – they should not get rack unit placement
        const sotDev = sotDevices.find((sd) => sd.id === sotDbDevId);
        if (sotDev?.parent_device_id) continue;

        try {
          await updateSotDevice(sotDbDevId, {
            rack_id: sotDbRackId,
            position: slot.uStart,
            face: slot.face,
          });
          updatedCount++;
        } catch (err: any) {
          console.warn(`[SoT-DB] Failed to sync device ${slot.deviceId}:`, err?.message);
          failedCount++;
        }
      }

      const parts: string[] = [];
      if (pulledCount > 0) parts.push(`${pulledCount} pulled from SoT-DB`);
      if (updatedCount > 0) parts.push(`${updatedCount} pushed to SoT-DB`);
      if (parts.length === 0) parts.push("rack size updated");
      const msg = `SoT-DB sync: ${parts.join(", ")}`;

      if (failedCount > 0) {
        showRackNotice(`${msg}, ${failedCount} failed`, "error");
      } else {
        showRackNotice(msg);
      }
    } catch (err: any) {
      showRackNotice(err?.message || "Failed to sync rack to SoT-DB", "error");
    } finally {
      setSyncingSotDbRackId(null);
    }
  };

  const removeRack = () => {
    if (!activeRackId) return;
    const rack = rackLayout.racks.find((r) => r.id === activeRackId);
    if (!rack) return;
    if (!window.confirm(`Remove ${rack.name || rack.id}? This will delete all assignments in that rack.`)) return;

    const racks = rackLayout.racks.filter((r) => r.id !== rack.id);
    const preferred = rackLayout.selectedRackId ?? activeRackId;
    const nextSelected = preferred === rack.id ? racks[0]?.id ?? null : preferred;

    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.filter((r) => r.id !== rack.id),
      selectedRackId: nextSelected,
      ui: { ...prev.ui, activeRackId: nextSelected },
    }));
    setActiveRackId(nextSelected);

    if (selectedAssignment?.rackId === rack.id) {
      setSelectedAssignment(null);
    }
  };

  const removeDeviceFromRack = async (rackId: string, deviceId: string) => {
    if (selectedAssignment?.rackId === rackId && selectedAssignment.deviceId === deviceId) {
      setSelectedAssignment(null);
    }

    const rack = rackLayout.racks.find((r) => r.id === rackId);
    const slot = rack ? getRealSlotsForRack(rack).find((d) => d.deviceId === deviceId) : undefined;
    const netboxDeviceId = slot?.netboxDeviceId ?? resolveNetboxDeviceId(deviceId);

    if (netboxDeviceId) {
      try {
        await unrackNetboxDevice(Number(netboxDeviceId));
      } catch (e: any) {
        console.warn("[NetBox] Failed to unrack device, continuing with local removal:", e?.message);
      }
    }

    // Clear SoT-DB rack info for this device (set rack_id, position, face to null)
    const device = allDevicesById.get(deviceId) || devices.find((d) => d.id === deviceId);
    const sotDbDevId = (device as any)?.sotDbDeviceId;
    if (sotDbDevId) {
      void updateSotDevice(sotDbDevId, {
        rack_id: null,
        position: null,
        face: null,
      }).then(() => {
        window.dispatchEvent(new CustomEvent("sotdb-device-updated", { detail: { deviceId: sotDbDevId } }));
      }).catch((err: any) => {
        console.warn("[SoT-DB] Failed to clear rack info:", err?.message);
      });

      // Instantly update local sotDevices state so device list reflects removal
      setSotDevices((prev) =>
        prev.map((d) =>
          d.id === sotDbDevId
            ? { ...d, rack_id: null, rack: null, position: null, face: null }
            : d,
        ),
      );
    }

    // Remove only the device's rack slot assignment (NOT cards from frame).
    // Cards stay installed in the frame - only their rack slot is removed.
    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.map((r) =>
        r.id === rackId ? { ...r, devices: r.devices.filter((d) => d.deviceId !== deviceId) } : r,
      ),
    }));

    clearDeviceRackPlacement(deviceId);

    // Clear focused device so the frame section disappears
    if (focusedDeviceId === deviceId) {
      setFocusedDeviceId(null);
    }
    setSelectedBayChildDeviceId(null);
    setSelectedBayChildIds(new Set());
  };

  function handleDropDeviceOnRack(
    rackId: RackId,
    face: RackFace,
    dropU: number,
    deviceId: string,
    netboxDeviceIdRaw?: string,
    sotDbDeviceData?: { id: number; name: string; uHeight: number; roleColor?: string },
  ) {
    let resolvedDeviceId = deviceId;
    let resolvedNetboxDeviceId: number | string | null = resolveNetboxDeviceId(deviceId);
    let createdDevice: Device | null = null;
    const parsedNetboxId = netboxDeviceIdRaw ? Number(netboxDeviceIdRaw) : NaN;

    // Handle SoT-DB device
    if (sotDbDeviceData) {
      // Check if a device with the same sotDbDeviceId already exists in the project
      const existingSotDbDevice = devices.find((d) => (d as any).sotDbDeviceId === sotDbDeviceData.id);
      if (existingSotDbDevice) {
        // Reuse the existing project device
        resolvedDeviceId = existingSotDbDevice.id;
      } else {
        const sotDevice = sotDevices.find((d) => d.id === sotDbDeviceData.id);
        if (sotDevice) {
          const newDeviceId = `sotdb-device-${sotDevice.id}-${Date.now()}`;
          const ports: Port[] = [];

          // Add interfaces as ports
          // Use stored direction and signal kind from SoT DB
          if (sotDevice.interfaces) {
            sotDevice.interfaces.forEach((iface: any) => {
              const rawDir = (iface.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(iface.name, iface.description);
              ports.push({
                id: `${newDeviceId}-iface-${iface.id}`,
                name: iface.name,
                type: (iface.type || "other").toUpperCase(),
                direction: dir,
                kind: iface.kind || null,
                source: "leonardo",
                description: iface.description,
              });
            });
          }

          // Add rear ports
          if (sotDevice.rear_ports) {
            sotDevice.rear_ports.forEach((rp: any) => {
              const rawDir = (rp.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(rp.name, rp.description);
              ports.push({
                id: `${newDeviceId}-rp-${rp.id}`,
                name: rp.name,
                type: (rp.type || "other").toUpperCase(),
                direction: dir,
                kind: rp.kind || null,
                source: "leonardo",
                positions: rp.positions,
                description: rp.description,
              });
            });
          }

          // Add front ports
          if (sotDevice.front_ports) {
            sotDevice.front_ports.forEach((fp: any) => {
              const rawDir = (fp.direction || "").toUpperCase();
              const dir = rawDir === "IN" || rawDir === "OUT" ? rawDir : portDirectionFromText(fp.name, fp.description);
              ports.push({
                id: `${newDeviceId}-fp-${fp.id}`,
                name: fp.name,
                type: (fp.type || "other").toUpperCase(),
                direction: dir,
                kind: fp.kind || null,
                source: "leonardo",
                description: fp.description,
              });
            });
          }

          // Resolve role color
          const roleColorRaw = sotDbDeviceData.roleColor || sotDevice.role?.color;
          const normalizedRoleColor = roleColorRaw
            ? normalizeHexColor(`#${roleColorRaw.replace(/^#/, "")}`)
            : null;

          createdDevice = {
            id: newDeviceId,
            type: sotDevice.device_type?.model || "Device",
            x: 100,
            y: 100,
            w: 200,
            h: 100,
            ports,
            name: sotDevice.name,
            customName: sotDevice.name,
            model: sotDevice.device_type?.model,
            manufacturer: sotDevice.device_type?.manufacturer?.name,
            role: sotDevice.role?.slug,
            uHeight: sotDevice.device_type?.u_height || sotDbDeviceData.uHeight || 1,
            sotDbDeviceId: sotDevice.id,
            source: "sotdb",
            sotDbRoleColor: normalizedRoleColor,
            color: normalizedRoleColor || "#1f2937",
            // Store SoT-DB metadata for display in Control tab
            sotDbMeta: {
              site: sotDevice.site ? { id: sotDevice.site.id, name: sotDevice.site.name, slug: sotDevice.site.slug } : null,
              location: sotDevice.location ? { id: sotDevice.location.id, name: sotDevice.location.name, slug: sotDevice.location.slug } : null,
              role: sotDevice.role ? { id: sotDevice.role.id, name: sotDevice.role.name, slug: sotDevice.role.slug, color: sotDevice.role.color } : null,
              deviceType: sotDevice.device_type ? {
                id: sotDevice.device_type.id,
                model: sotDevice.device_type.model,
                slug: sotDevice.device_type.slug,
                u_height: sotDevice.device_type.u_height,
                manufacturer: sotDevice.device_type.manufacturer ? {
                  id: sotDevice.device_type.manufacturer.id,
                  name: sotDevice.device_type.manufacturer.name,
                  slug: sotDevice.device_type.manufacturer.slug,
                } : null,
              } : null,
              rack: sotDevice.rack ? { id: sotDevice.rack.id, name: sotDevice.rack.name } : null,
              position: sotDevice.position,
              face: sotDevice.face,
            },
          } as Device;

          resolvedDeviceId = newDeviceId;
          setGraphs((prev) => ({
            ...prev,
            master: { ...prev.master, devices: [...(prev.master.devices || []), createdDevice as Device] },
          }));
          showRackNotice(`Added SoT-DB device "${sotDevice.name}" to project`, "success");
        }
      }
    }

    if ((!resolvedDeviceId || !devices.find((d) => d.id === resolvedDeviceId)) && Number.isFinite(parsedNetboxId)) {
      const projectDevice = projectDevicesByNetboxId.get(parsedNetboxId);
      if (projectDevice) {
        resolvedDeviceId = projectDevice.id;
        resolvedNetboxDeviceId = parsedNetboxId;
      } else {
        const netboxDevice = netboxDevices.find((d) => d.id === parsedNetboxId);
        if (netboxDevice) {
          createdDevice = buildDeviceFromNetbox(netboxDevice);
          resolvedDeviceId = createdDevice.id;
          resolvedNetboxDeviceId = netboxDevice.id;
          setGraphs((prev) => ({
            ...prev,
            master: { ...prev.master, devices: [...(prev.master.devices || []), createdDevice as Device] },
          }));
        }
      }
    }

    if (!resolvedDeviceId) return;

    const unitHeight = createdDevice?.uHeight || getDeviceRackHeight(resolvedDeviceId) || 1;
    const netboxDeviceId = resolvedNetboxDeviceId ?? resolveNetboxDeviceId(resolvedDeviceId);
    // Use createdDevice.color directly if we just created it, since state hasn't updated yet
    const slotColor = (createdDevice as any)?.color || resolveSlotColor(resolvedDeviceId, "#1f2937");

    let blocked = false;
    setRackLayout((prev) => {
      const racks = (prev.racks || []).map((r) => {
        if (r.id !== rackId) return r;
        const realSlots = getRealSlotsForRack(r);
        if (realSlots.some((d) => d.deviceId === resolvedDeviceId)) {
          blocked = true;
          return r;
        }
        const uStart = dropU - unitHeight + 1;
        if (uStart < 1) return r;

        const overlaps = realSlots.some((d) => {
          if (d.face !== face) return false;
          const aStart = d.uStart;
          const aEnd = d.uStart + d.height - 1;
          const bStart = uStart;
          const bEnd = uStart + unitHeight - 1;
          return aStart <= bEnd && bStart <= aEnd;
        });
        if (overlaps) return r;

        const placedDev = createdDevice ?? devices.find((d) => d.id === resolvedDeviceId);
        // Resolve is_full_depth from SoT-DB device type
        const snapSotDbId = (placedDev as any)?.sotDbDeviceId ?? sotDbDeviceData?.id;
        const snapSotDevice = snapSotDbId ? sotDevices.find((sd) => sd.id === snapSotDbId) : null;
        const snapIsFullDepth = snapSotDevice?.device_type?.is_full_depth ?? true;
        // Build a full device snapshot so the rack can display metadata
        // independently of whether the device exists in any canvas.
        const snap = placedDev
          ? {
              name: (placedDev as any).name || (placedDev as any).customName || undefined,
              customName: (placedDev as any).customName || undefined,
              manufacturer:
                (typeof (placedDev as any).manufacturer === "string"
                  ? (placedDev as any).manufacturer
                  : (placedDev as any).manufacturer?.name) ||
                (placedDev as any).sotDbMeta?.deviceType?.manufacturer?.name ||
                (placedDev as any).device_type?.manufacturer?.name ||
                (placedDev as any).__nb_manufacturer ||
                undefined,
              model:
                (placedDev as any).model ||
                (placedDev as any).sotDbMeta?.deviceType?.model ||
                (placedDev as any).device_type?.model ||
                undefined,
              role:
                (typeof (placedDev as any).role === "string"
                  ? (placedDev as any).role
                  : (placedDev as any).role?.slug || (placedDev as any).role?.name) ||
                (placedDev as any).sotDbMeta?.role?.name ||
                (placedDev as any).sotDbMeta?.role?.slug ||
                undefined,
              deviceType:
                (placedDev as any).type ||
                (placedDev as any).sotDbMeta?.deviceType?.model ||
                (placedDev as any).device_type?.model ||
                undefined,
              uHeight: (placedDev as any).uHeight || unitHeight,
              isFullDepth: snapIsFullDepth,
              sotDbDeviceId: (placedDev as any).sotDbDeviceId || undefined,
              color: (placedDev as any).color || slotColor || undefined,
              netboxDeviceId: netboxDeviceId || undefined,
              ports: (placedDev as any).ports || undefined,
            }
          : sotDbDeviceData
            ? {
                name: sotDbDeviceData.name,
                uHeight: sotDbDeviceData.uHeight,
                isFullDepth: snapIsFullDepth,
                color: sotDbDeviceData.roleColor || undefined,
              }
            : undefined;
        const assignment: RackSlotDevice = {
          deviceId: resolvedDeviceId,
          uStart,
          height: unitHeight,
          face,
          color: slotColor,
          netboxDeviceId,
          label: placedDev ? getDeviceUiName(placedDev) : sotDbDeviceData?.name || resolvedDeviceId,
          deviceSnapshot: snap,
        };
        return {
          ...r,
          devices: [
            ...r.devices.filter((slot) => !(slot as any).isGhost || slot.deviceId !== resolvedDeviceId),
            assignment,
          ],
        };
      });
      if (blocked) return prev;
      return { ...prev, racks };
    });
    if (blocked) {
      showRackNotice("Device already in rack", "error");
    } else {
      // Auto-sync rack position to SoT-DB when a SoT-DB device is placed in a rack
      const placedDevice = createdDevice ?? devices.find((d) => d.id === resolvedDeviceId);
      const sotDbDevId = (placedDevice as any)?.sotDbDeviceId ?? sotDbDeviceData?.id;
      const rack = rackLayout.racks.find((r) => r.id === rackId);
      const sotDbRackIdVal = rack?.sotDbRackId;
      if (sotDbDevId && sotDbRackIdVal) {
        const uStart = dropU - unitHeight + 1;
        void updateSotDevice(sotDbDevId, {
          rack_id: sotDbRackIdVal,
          position: uStart,
          face,
        }).then(() => {
          window.dispatchEvent(new CustomEvent("sotdb-device-updated", { detail: { deviceId: sotDbDevId } }));
        }).catch((err: any) => {
          console.warn("[SoT-DB] Failed to auto-sync rack position:", err);
        });

        // Instantly update local sotDevices state so device list reflects rack assignment
        const sotRack = sotRacks.find((r) => r.id === sotDbRackIdVal);
        setSotDevices((prev) =>
          prev.map((d) =>
            d.id === sotDbDevId
              ? { ...d, rack_id: sotDbRackIdVal, rack: sotRack ? { id: sotRack.id, name: sotRack.name } : d.rack, position: dropU - unitHeight + 1, face }
              : d,
          ),
        );
      }
    }
  }

  function handleMoveAssignment(
    assignment: { rackId: RackId; face: RackFace; deviceId: string; uStart: number },
    dropU: number,
    face: RackFace,
  ) {
    setRackLayout((prev) => {
      const racks = prev.racks.map((rack) => {
        if (rack.id !== assignment.rackId) return rack;

        const devices = rack.devices.slice();
        const idx = devices.findIndex(
          (d) =>
            d.deviceId === assignment.deviceId &&
            d.face === assignment.face &&
            d.uStart === assignment.uStart &&
            !(d as any).isGhost,
        );
        if (idx === -1) return rack;

        const original = devices[idx];
        const height = original.height;
        const newTop = dropU;
        const newStart = newTop - height + 1;
        if (newStart < 1 || newTop > rack.uHeight) {
          return rack;
        }

        const overlaps = devices.some((d, j) => {
          if (j === idx || d.face !== face || (d as any).isGhost) return false;
          const aStart = d.uStart;
          const aEnd = d.uStart + d.height - 1;
          const bStart = newStart;
          const bEnd = newTop;
          return aStart <= bEnd && bStart <= aEnd;
        });
        if (overlaps) return rack;

        devices[idx] = { ...original, uStart: newStart, face };

        const syncedDevices = devices.map((slot, j) => {
          if (j !== idx && slot.deviceId === original.deviceId && (slot as any).isGhost) {
            return { ...slot, uStart: newStart, height };
          }
          return slot;
        });

        return { ...rack, devices: syncedDevices };
      });
      return { ...prev, racks };
    });

    // Auto-sync moved position to SoT-DB
    const movedDevice = allDevicesById.get(assignment.deviceId) || devices.find((d) => d.id === assignment.deviceId);
    const sotDbDevId = (movedDevice as any)?.sotDbDeviceId;
    const rack = rackLayout.racks.find((r) => r.id === assignment.rackId);
    const sotDbRackIdVal = rack?.sotDbRackId;
    if (sotDbDevId && sotDbRackIdVal) {
      const movedSlot = rack?.devices.find((d) => d.deviceId === assignment.deviceId && !(d as any).isGhost);
      const height = movedSlot?.height ?? 1;
      const newStart = dropU - height + 1;
      void updateSotDevice(sotDbDevId, {
        rack_id: sotDbRackIdVal,
        position: newStart,
        face,
      }).catch((err: any) => {
        console.warn("[SoT-DB] Failed to auto-sync rack move:", err);
      });
    }
  }

  const handleDeleteDeviceEverywhere = (deviceId: string) => {
    if (selectedAssignment?.deviceId === deviceId) {
      setSelectedAssignment(null);
    }
    if (focusedDeviceId === deviceId) {
      setFocusedDeviceId(null);
    }
    setGraphs((mc) => removeDeviceEverywhere(mc, deviceId));
    setRackLayout((prev) => ({
      ...prev,
      racks: (prev.racks || []).map((rack) => ({
        ...rack,
        devices: rack.devices.filter((d) => d.deviceId !== deviceId),
      })),
    }));
  };

  const renderFace = (rack: Rack, face: RackFace) => {
    const { realSlots, ghostSlots } = getFaceAssignments(rack, face);
    const unitHeightPx = 24;
    const totalHeight = rack.uHeight * unitHeightPx;
    const units = Array.from({ length: rack.uHeight }).map((_, i) => rack.uHeight - i);
    const assignments = [...realSlots, ...ghostSlots]
      .map(normalizeSlot)
      .sort((a, b) => a.uStart - b.uStart);

    const handleFaceDrop = (e: React.DragEvent<HTMLDivElement>) => {
      const hasDraggable =
        e.dataTransfer.types.includes("application/x-device-id") ||
        e.dataTransfer.types.includes("application/x-rack-assignment") ||
        e.dataTransfer.types.includes("application/x-sotdb-device-id");

      if (!hasDraggable) {
        return;
      }
      e.preventDefault();
      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      const offset = Math.min(Math.max(0, e.clientY - rect.top), rect.height);
      const unitsFromTop = Math.floor(offset / unitHeightPx);
      const targetU = Math.max(1, Math.min(rack.uHeight, rack.uHeight - unitsFromTop));

      const rawAssignment = e.dataTransfer.getData("application/x-rack-assignment");
      if (rawAssignment) {
        const payload = JSON.parse(rawAssignment) as {
          rackId: RackId;
          face: RackFace;
          deviceId: string;
          uStart: number;
        };
        handleMoveAssignment(payload, targetU, face);
        return;
      }

      // Handle SoT-DB device drop
      const sotDbDeviceIdRaw = e.dataTransfer.getData("application/x-sotdb-device-id");
      if (sotDbDeviceIdRaw) {
        const sotDbDeviceId = Number(sotDbDeviceIdRaw);
        const sotDbDeviceName = e.dataTransfer.getData("application/x-sotdb-device-name") || "";
        const sotDbDeviceUHeight = Number(e.dataTransfer.getData("application/x-sotdb-device-u-height")) || 1;
        const sotDbDeviceRoleColor = e.dataTransfer.getData("application/x-sotdb-device-role-color") || undefined;

        handleDropDeviceOnRack(rack.id, face, targetU, "", undefined, {
          id: sotDbDeviceId,
          name: sotDbDeviceName,
          uHeight: sotDbDeviceUHeight,
          roleColor: sotDbDeviceRoleColor,
        });
        return;
      }

      const deviceId = e.dataTransfer.getData("application/x-device-id");
      const netboxDeviceId = e.dataTransfer.getData("application/x-netbox-device-id");
      if (!deviceId && !netboxDeviceId) return;
      handleDropDeviceOnRack(rack.id, face, targetU, deviceId, netboxDeviceId);
    };

    const computeTargetU = (e: React.DragEvent<HTMLDivElement>) => {
      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      const offset = Math.min(Math.max(0, e.clientY - rect.top), rect.height);
      const unitsFromTop = Math.floor(offset / unitHeightPx);
      return Math.max(1, Math.min(rack.uHeight, rack.uHeight - unitsFromTop));
    };

    const isDragHovering = dragHover && dragHover.rackId === rack.id && dragHover.face === face;

    return (
      <div
        className="relative border border-slate-800 rounded-lg bg-slate-950 overflow-hidden"
        style={{ height: totalHeight }}
        onDragOver={(e) => {
          const hasDraggable =
            e.dataTransfer.types.includes("application/x-device-id") ||
            e.dataTransfer.types.includes("application/x-rack-assignment") ||
            e.dataTransfer.types.includes("application/x-sotdb-device-id");
          if (!hasDraggable) return;
          e.preventDefault();
          const targetU = computeTargetU(e);
          // Preserve known height from ongoing drag, or default to 1U for new drops
          let dragHeight = dragHover?.height ?? 1;
          // Try to get height from drag data for device drags
          if (dragHeight === 1 && e.dataTransfer.types.includes("application/x-device-id")) {
            // Can't read data during dragover (browser restriction), use 1U default
          }
          if (!isDragHovering || dragHover.targetU !== targetU) {
            setDragHover({ rackId: rack.id, face, targetU, height: dragHeight });
          }
        }}
        onDragLeave={(e) => {
          // Only clear if we're actually leaving the container (not entering a child)
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDragHover(null);
          }
        }}
        onDrop={(e) => {
          setDragHover(null);
          handleFaceDrop(e);
        }}
      >
        <div className="absolute inset-y-0 left-0 w-12 bg-slate-900/60 border-r border-slate-800 pointer-events-none">
          {units.map((u, idx) => {
            const isHighlighted = isDragHovering && u <= dragHover.targetU && u >= dragHover.targetU - dragHover.height + 1;
            return (
            <div
              key={`label-${u}`}
              className={`flex items-center justify-center text-[11px] ${isHighlighted ? "text-emerald-300 font-semibold" : "text-slate-400"} ${idx > 0 ? "border-t border-slate-800" : ""}`}
              style={{ height: unitHeightPx }}
            >
              U{u}
            </div>
            );
          })}
        </div>
        <div className="absolute inset-0" style={{ marginLeft: 48 }}>
          <div className="absolute inset-0 pointer-events-none flex flex-col">
            {units.map((u, idx) => {
              const isHighlighted = isDragHovering && u <= dragHover.targetU && u >= dragHover.targetU - dragHover.height + 1;
              return (
              <div
                key={`grid-${u}`}
                className={`${idx > 0 ? "border-t border-slate-800" : ""} ${isHighlighted ? "bg-emerald-500/20" : ""} transition-colors duration-75`}
                style={{ height: unitHeightPx }}
              />
              );
            })}
          </div>
          {/* Drop zone indicator */}
          {isDragHovering && (
            <div
              className="absolute inset-x-0 pointer-events-none rounded border-2 border-dashed border-emerald-400/70 bg-emerald-400/10 z-10"
              style={{
                top: (rack.uHeight - dragHover.targetU) * unitHeightPx,
                height: dragHover.height * unitHeightPx,
              }}
            />
          )}
          {assignments.map((slot, idx) => {
            const device = allDevicesById.get(slot.deviceId) || devices.find((d) => d.id === slot.deviceId);
            // When device is missing (removed from all canvases), fall back to snapshot
            const snap = slot.deviceSnapshot;
            // Last resort SoT-DB lookup: extract sotDbDeviceId from slot or
            // deviceId pattern (sotdb-device-{id}-{timestamp}).
            const sotDbIdForSlot =
              snap?.sotDbDeviceId ||
              (device as any)?.sotDbDeviceId ||
              (() => {
                const m = slot.deviceId.match(/^sotdb-device-(\d+)-/);
                return m ? Number(m[1]) : null;
              })();
            const sotDevForSlot = (!device && !snap && sotDbIdForSlot)
              ? sotDevices.find((d) => d.id === sotDbIdForSlot)
              : null;
            let manufacturerName: string | null;
            let modelName: string | null;
            let deviceTypeName: string | null;
            let roleName: string | null;
            if (device) {
              ({ manufacturerName, modelName, deviceTypeName, roleName } = getDeviceDisplayMeta(device));
            } else if (snap) {
              manufacturerName = snap.manufacturer || null;
              modelName = snap.model || null;
              deviceTypeName = snap.deviceType || null;
              roleName = snap.role || null;
            } else if (sotDevForSlot) {
              manufacturerName = sotDevForSlot.device_type?.manufacturer?.name || null;
              modelName = sotDevForSlot.device_type?.model || null;
              deviceTypeName = sotDevForSlot.device_type?.model || null;
              roleName = (sotDevForSlot.role?.name || sotDevForSlot.device_role?.name) || null;
            } else {
              manufacturerName = null; modelName = null; deviceTypeName = null; roleName = null;
            }
            const roleDisplay = roleName ? safeUpper(roleName) : null;
            const displayDeviceTypeLabel =
              typeof deviceTypeName === "string" && deviceTypeName.trim().toLowerCase() === "device"
                ? ""
                : deviceTypeName;
            const metaParts = [roleDisplay, manufacturerName, displayDeviceTypeLabel, modelName].filter(Boolean);
            const metaLine = metaParts.join(" • ");
            const isGhost = Boolean((slot as any).isGhost);
            const primarySlot =
              realSlots.find((s) => s.deviceId === slot.deviceId) ||
              slot;
            const isSelected =
              selectedAssignment &&
              selectedAssignment.rackId === rack.id &&
              selectedAssignment.deviceId === primarySlot.deviceId &&
              selectedAssignment.uStart === primarySlot.uStart;
            const baseColor = normalizeHexColor(slot.color) ?? slot.color ?? "#020617";

            // Resolve device type ID for image lookup in real view
            const slotDeviceTypeId: number | null = (() => {
              if (device?.deviceTypeId) return Number(device.deviceTypeId);
              if (snap?.deviceTypeId) return Number(snap.deviceTypeId);
              const sotDev = sotDevForSlot || (sotDbIdForSlot ? sotDevices.find((d) => d.id === sotDbIdForSlot) : null);
              if (sotDev?.device_type_id) return sotDev.device_type_id;
              if ((sotDev as any)?.device_type?.id) return (sotDev as any).device_type.id;
              return null;
            })();

            // Check if we have a real image for this device type in the current face
            const dtForImage = rackViewMode === "real" && slotDeviceTypeId
              ? sotDeviceTypes.find((dt) => dt.id === slotDeviceTypeId)
              : null;
            const hasRealImage = dtForImage && dtForImage[`${face}_image` as keyof SotDeviceType];
            const realImageUrl = hasRealImage
              ? deviceTypeImageUrl(slotDeviceTypeId!, face)
              : null;

            const backgroundStyle: React.CSSProperties = isGhost
              ? {
                  backgroundColor: baseColor,
                  backgroundImage:
                    "repeating-linear-gradient(45deg, rgba(255,255,255,0.15) 0, rgba(255,255,255,0.15) 6px, transparent 6px, transparent 12px)",
                  backgroundSize: "12px 12px",
                }
              : realImageUrl
                ? {
                    backgroundImage: `url(${realImageUrl})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                    backgroundRepeat: "no-repeat",
                  }
                : { backgroundColor: baseColor };
            const blockTop = (rack.uHeight - (slot.uStart + slot.height - 1)) * unitHeightPx;
            const blockHeight = Math.max(unitHeightPx, slot.height * unitHeightPx);

            return (
              <div
                key={`${slot.deviceId}-${slot.face}-${slot.uStart}-${idx}`}
                className={`absolute inset-x-0 rounded text-[11px] text-slate-50 shadow-sm overflow-hidden ${
                  isSelected ? "ring-2 ring-emerald-400" : ""
                } ${isGhost ? "cursor-default" : "cursor-move"}`}
                style={{ ...backgroundStyle, top: blockTop, height: blockHeight }}
                draggable={!isGhost}
                onDragStart={(e) => {
                  if (isGhost) return;
                  e.dataTransfer.setData(
                    "application/x-rack-assignment",
                    JSON.stringify({
                      rackId: rack.id,
                      face: slot.face,
                      deviceId: slot.deviceId,
                      uStart: slot.uStart,
                    }),
                  );
                  setDragHover({ rackId: rack.id, face, targetU: slot.uStart + slot.height - 1, height: slot.height });
                }}
                onDragEnd={() => setDragHover(null)}
                onClick={() => {
                  const target = primarySlot;
                  if (!target) return;
                  setSelectedAssignment({
                    rackId: rack.id,
                    face: target.face,
                    deviceId: target.deviceId,
                    uStart: target.uStart,
                  });
                  setFocusedDeviceId(target.deviceId);
                  setSelectedBayChildIds(new Set());
                  setSelectedBayChildDeviceId(null);
                }}
              >
                <div className={`flex h-full flex-col px-2.5 py-1.5 leading-[1.2] gap-1${realImageUrl ? " bg-black/50 rounded" : ""}`}>
                  <div className="flex items-start justify-between gap-2 text-[11px] font-semibold">
                    <div
                      className="truncate"
                      title={device ? getDeviceLabel(devices, device.id, bayOccupancyByDeviceId, sotBayParentDevice ? { parentDeviceId: selectedDeviceId, childCount: sotBayChildren.filter(Boolean).length, slotCount: sotBaySlotCount } : null) : (slot.label || snap?.name || snap?.customName || sotDevForSlot?.name || "Device")}
                    >
                      {device ? getDeviceLabel(devices, device.id, bayOccupancyByDeviceId, sotBayParentDevice ? { parentDeviceId: selectedDeviceId, childCount: sotBayChildren.filter(Boolean).length, slotCount: sotBaySlotCount } : null) : (slot.label || snap?.name || snap?.customName || sotDevForSlot?.name || "Device")}
                    </div>
                    <div className="flex-none text-[10px] text-slate-50/90">
                      U{slot.uStart}–U{slot.uStart + slot.height - 1}
                    </div>
                  </div>
                  {metaLine && (
                    <div className="text-[10px] text-slate-50/90 truncate" title={metaLine}>
                      {metaLine}
                    </div>
                  )}
                </div>
                {isSelected && !isGhost && (
                  <div className="absolute right-2 bottom-1">
                    <button
                      type="button"
                      className="rounded bg-slate-800/80 px-2 py-0.5 text-[10px] font-semibold text-red-200 hover:bg-slate-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeDeviceFromRack(rack.id, slot.deviceId);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  function handleChangeAssignmentColor(color: string) {
    if (!selectedAssignment) return;
    setRackLayout((prev) => {
      const racks = prev.racks.map((rack) => {
        if (rack.id !== selectedAssignment.rackId) return rack;
        return {
          ...rack,
          devices: rack.devices.map((d) =>
            d.deviceId === selectedAssignment.deviceId &&
            d.face === selectedAssignment.face &&
            d.uStart === selectedAssignment.uStart
              ? { ...d, color }
              : (d as any).isGhost && d.deviceId === selectedAssignment.deviceId
                ? { ...d, color }
              : d
          ),
        };
      });
      return { ...prev, racks };
    });
  }

  function handleCopyAssignmentToOppositeFace() {
    if (!selectedAssignment) return;
    setRackLayout((prev) => {
      const racks = prev.racks.map((rack) => {
        if (rack.id !== selectedAssignment.rackId) return rack;
        const realSlots = getRealSlotsForRack(rack);
        const original = realSlots.find(
          (d) =>
            d.deviceId === selectedAssignment.deviceId &&
            d.face === selectedAssignment.face &&
            d.uStart === selectedAssignment.uStart,
        );
        if (!original) return rack;
        const newFace: RackFace = selectedAssignment.face === "front" ? "rear" : "front";
        const newStart = original.uStart;
        const newEnd = original.uStart + original.height - 1;

        const overlaps = realSlots.some((d) => {
          if (d.face !== newFace) return false;
          const aStart = d.uStart;
          const aEnd = d.uStart + d.height - 1;
          return aStart <= newEnd && newStart <= aEnd;
        });
        if (overlaps) return rack;

        const otherGhosts = rack.devices.filter(
          (d) => (d as any).isGhost && d.deviceId !== original.deviceId,
        );
        const clone: RackSlotDevice = {
          ...original,
          face: newFace,
          isGhost: true,
        };
        return {
          ...rack,
          devices: [...realSlots, ...otherGhosts, clone],
        };
      });
      return { ...prev, racks };
    });
  }

  const racksToRender = viewMode === "elevations" ? rackLayout.racks : activeRack ? [activeRack] : rackLayout.racks;

  return (
    <div className="flex h-full w-full flex-col gap-4 bg-slate-900 p-6 text-slate-100 overflow-auto">
      <div className="mb-3 flex gap-2 text-xs">
        <button
          className={`px-3 py-1 rounded ${
            viewMode === "layout"
              ? "bg-slate-700 text-white"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setViewMode("layout")}
        >
          Layout
        </button>
        <button
          className={`px-3 py-1 rounded ${
            viewMode === "elevations"
              ? "bg-slate-700 text-white"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setViewMode("elevations")}
        >
          Rack elevations
        </button>
      </div>

      {rackNotice ? (
        <div
          className={`fixed right-6 top-24 z-40 rounded px-3 py-2 text-xs shadow-lg ${
            rackNotice.kind === "error" ? "bg-red-700 text-white" : "bg-emerald-700 text-white"
          }`}
        >
          {rackNotice.message}
        </div>
      ) : null}

      {netboxActivated && rackConflict && activeRack && rackConflict.rackId === activeRack.id && (
        <div className="mb-2 rounded border border-amber-500 bg-amber-900/40 p-3 text-sm text-amber-100">
          <div className="font-semibold">NetBox rack changed since last import.</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="rounded bg-slate-800 px-3 py-1 font-semibold text-white hover:bg-slate-700"
              onClick={() => {
                setRackConflict(null);
                void refreshRackFromNetbox(activeRack);
              }}
            >
              Refresh from NetBox
            </button>
            <button
              className="rounded bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-500"
              onClick={() => {
                setRackConflict(null);
                void handleSyncActiveRack(true);
              }}
            >
              Force push
            </button>
          </div>
        </div>
      )}

      {activeDeviceId && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-300">
            {selectedBayChildIds.size > 1 ? (
              <>
                Selected: <span className="font-semibold">{selectedBayChildIds.size} devices</span>
              </>
            ) : (
              <>
                Selected device:{" "}
                <span className="font-semibold">
                  {getDeviceUiName(devices.find((device) => device.id === activeDeviceId) || allDevicesById.get(activeDeviceId))}
                </span>
              </>
            )}
          </span>
          <span className="text-slate-500">Send to:</span>
          {LAYER_META.map(({ id, label, key }) => (
            <button
              key={id}
              className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600"
              onClick={() => {
                // Bay unified: when parent is a Bay, create one merged device (original logic)
                if (sotBayParentDevice && sotBayParentDevice.bay_role === "bay" && sotBayChildren.filter(Boolean).length > 0) {
                  let childSotDevices: SotDevice[];
                  if (selectedBayChildIds.size > 0) {
                    childSotDevices = sotBayChildren.filter((child): child is SotDevice => {
                      if (!child) return false;
                      const leonardoDev = devices.find((d) => (d as any).sotDbDeviceId === child.id);
                      return !!leonardoDev && selectedBayChildIds.has(leonardoDev.id);
                    });
                  } else {
                    childSotDevices = sotBayChildren.filter((c): c is SotDevice => c != null);
                  }
                  if (childSotDevices.length > 0) {
                    const unified = createBayUnifiedDevice(sotBayParentDevice, childSotDevices);
                    if (unified) {
                      onAssignDeviceToLayer?.(unified.id, id);
                      showRackNotice(`Added Bay "${sotBayParentDevice.name}" with ${childSotDevices.length} cards/modules`, "success");
                    }
                  }
                  return;
                }
                // Frame/Holder: send individual cards or just the frame
                if (sotBayParentDevice && (sotBayParentDevice.bay_role === "frame" || sotBayParentDevice.bay_role === "holder")) {
                  const totalSlots = sotBaySlotCount || sotBayChildren.filter(Boolean).length;
                  if (selectedBayChildIds.size > 0) {
                    const sentIds: string[] = [];
                    for (let i = 0; i < sotBayChildren.length; i++) {
                      const child = sotBayChildren[i];
                      if (!child) continue;
                      const leonardoDev = devices.find((d) => (d as any).sotDbDeviceId === child.id);
                      if (!leonardoDev || !selectedBayChildIds.has(leonardoDev.id)) continue;
                      const slotNumber = i + 1;
                      const cardDev = createCardDevice(sotBayParentDevice, child, slotNumber, totalSlots);
                      if (cardDev) {
                        onAssignDeviceToLayer?.(cardDev.id, id);
                        sentIds.push(cardDev.id);
                      }
                    }
                    if (sentIds.length > 0) {
                      showRackNotice(`Sent ${sentIds.length} card(s) from "${sotBayParentDevice.name}" to canvas`, "success");
                    }
                  } else {
                    // No cards selected — send just the frame
                    const frameDev = createFrameDevice(sotBayParentDevice);
                    if (frameDev) {
                      onAssignDeviceToLayer?.(frameDev.id, id);
                      showRackNotice(`Sent frame "${sotBayParentDevice.name}" to canvas`, "success");
                    }
                  }
                  return;
                }
                // Send all selected bay children (multi-select), or just the active device
                const idsToSend = selectedBayChildIds.size > 0
                  ? [...selectedBayChildIds]
                  : [activeDeviceId];
                for (const devId of idsToSend) {
                  onAssignDeviceToLayer?.(devId, id);
                }
              }}
            >
              {label} <span className="opacity-70">({key})</span>
            </button>
          ))}
        </div>
      )}

      {selectedAssignment && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-300">
            Rack: <span className="font-semibold">{selectedAssignment.rackId}</span>{" "}
            • Face: <span className="font-semibold">{selectedAssignment.face}</span>{" "}
            • U start: <span className="font-semibold">{selectedAssignment.uStart}</span>
          </span>

          <div className="flex items-center gap-1">
            <span className="text-slate-400">Color</span>
            {["#38bdf8", "#22c55e", "#f97316", "#ef4444", "#a855f7", "#64748b"].map(
              (color) => (
                <button
                  key={color}
                  type="button"
                  className="h-4 w-4 rounded border border-slate-700"
                  style={{ backgroundColor: color }}
                  onClick={() => handleChangeAssignmentColor(color)}
                />
              ),
            )}
          </div>

          <button
            type="button"
            className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600"
            onClick={handleCopyAssignmentToOppositeFace}
          >
            Copy to {selectedAssignment.face === "front" ? "rear" : "front"}
          </button>
        </div>
      )}

      {viewMode === "layout" && (
        <div className="flex flex-1 gap-6 overflow-hidden">
          <div className="w-1/2 min-w-[340px] space-y-4 overflow-y-auto">
            <div className="rounded-lg bg-slate-800 p-4 shadow">
              {/* Devices Section Header with Source Tabs */}
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-lg font-semibold">Devices</h2>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setDevicesSource("sotdb")}
                    className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                      devicesSource === "sotdb"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                    title="Leonardo SoT-DB Devices"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      SoT-DB
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDevicesSource("netbox")}
                    className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                      devicesSource === "netbox"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                    title="NetBox Devices"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-blue-400" />
                      NetBox
                    </span>
                  </button>
                </div>
              </div>

              {/* Site selection for current source */}
              {devicesSource === "sotdb" && (
                <div className="mb-2">
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={sotSelectedSiteId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      setSotSelectedSiteId(val);
                    }}
                  >
                    <option value="">Select SoT-DB site…</option>
                    {displaySotSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Multi-select action bar for Card/Module installation */}
              {devicesSource === "sotdb" && selectedCardModuleIds.size > 0 && (
                <div className="mb-2 px-2 py-1.5 bg-cyan-900/30 border border-cyan-700/50 rounded text-xs flex items-center justify-between gap-2">
                  <span className="text-cyan-300">{selectedCardModuleIds.size} card/module(s) selected</span>
                  <div className="flex items-center gap-1">
                    {sotBayParentDevice && (
                      <button
                        type="button"
                        className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold disabled:opacity-50"
                        disabled={installingToSlot}
                        onClick={() => {
                          void installCardsToFrame(sotBayParentDevice.id, [...selectedCardModuleIds]);
                        }}
                      >
                        {installingToSlot ? "Installing…" : `Install into ${sotBayParentDevice.name}`}
                      </button>
                    )}
                    <button
                      type="button"
                      className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 text-[10px]"
                      onClick={() => setSelectedCardModuleIds(new Set())}
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {/* Filter input */}
              <div className="mb-2">
                <input
                  type="text"
                  placeholder="Filter by ID, type, role…"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm placeholder-slate-500"
                  value={deviceFilterText}
                  onChange={(e) => setDeviceFilterText(e.target.value)}
                />
              </div>

              {/* Role filter chips */}
              {devicesSource === "sotdb" && sotDevices.length > 0 && (() => {
                const roleSet = new Map<string, { name: string; color: string | null }>();
                for (const d of sotDevices) {
                  const name = d.role?.name || d.device_role?.name;
                  if (!name) continue;
                  if (!roleSet.has(name)) {
                    const color = d.role?.color ? `#${d.role.color}` : (d.device_role?.color ? `#${d.device_role.color}` : null);
                    roleSet.set(name, { name, color });
                  }
                }
                if (roleSet.size === 0) return null;
                return (
                  <div className="mb-2 flex flex-wrap gap-1">
                    <button
                      type="button"
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        !selectedRoleFilter ? "bg-slate-500 text-white" : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                      }`}
                      onClick={() => setSelectedRoleFilter(null)}
                    >
                      All
                    </button>
                    {[...roleSet.values()].map((role) => {
                      const isActive = selectedRoleFilter === role.name;
                      return (
                        <button
                          key={role.name}
                          type="button"
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold border ${
                            isActive
                              ? "text-white border-transparent"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                          }`}
                          style={isActive && role.color ? { backgroundColor: role.color } : isActive ? { backgroundColor: "#475569" } : undefined}
                          onClick={() => setSelectedRoleFilter(isActive ? null : role.name)}
                        >
                          {role.name}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              <div className="max-h-[840px] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-slate-400">
                    <tr>
                      <th className="py-1">ID</th>
                      <th className="py-1">Type</th>
                      <th className="py-1">Role</th>
                      <th className="px-2 py-1 text-xs text-right text-slate-400">U</th>
                      <th className="py-1">Assignments</th>
                      <th className="py-1 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* NetBox Devices */}
                    {devicesSource === "netbox" && siteDevices
                      .filter((device) => {
                        if (!deviceFilterText.trim()) return true;
                        const q = deviceFilterText.toLowerCase();
                        const projectDevice = projectDevicesByNetboxId.get(device.id) ?? null;
                        const name = (projectDevice ? getDeviceUiName(projectDevice) : device.name || "").toLowerCase();
                        const type = (projectDevice
                          ? projectDevice.model || projectDevice.type || ""
                          : device.device_type?.model || device.device_type?.slug || "").toLowerCase();
                        const role = (device.device_role?.name || "").toLowerCase();
                        return name.includes(q) || type.includes(q) || role.includes(q);
                      })
                      .map((device) => {
                      const projectDevice = projectDevicesByNetboxId.get(device.id) ?? null;
                      const isRacked = projectDevice ? rackedDeviceIds.has(projectDevice.id) : false;
                      const displayName = projectDevice
                        ? getDeviceUiName(projectDevice)
                        : device.name || `Device ${device.id}`;
                      const displayType = projectDevice
                        ? projectDevice.model || projectDevice.type || "Device"
                        : device.device_type?.model || device.device_type?.slug || "Device";
                      const displayAssignments = projectDevice
                        ? deviceAssignments[projectDevice.id]?.join(", ")
                        : null;
                      const displayRole = device.device_role?.name || "—";
                      return (
                        <tr
                          key={device.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-device-id", projectDevice?.id ?? "");
                            e.dataTransfer.setData("application/x-netbox-device-id", String(device.id));
                            e.dataTransfer.setData("application/x-device-source", "netbox");
                          }}
                          onClick={() => {
                            if (!projectDevice) return;
                            setFocusedDeviceId(projectDevice.id);
                            setSelectedBayChildDeviceId(null);
                          }}
                          className={`border-t border-slate-700 cursor-move hover:bg-slate-800/60 ${
                            projectDevice && focusedDeviceId === projectDevice.id ? "bg-slate-800/80" : ""
                          }`}
                        >
                          <td className="py-1 pr-2">
                            <span
                              className={`mr-2 inline-block h-2 w-2 rounded-full ${
                                isRacked ? "bg-emerald-400" : "bg-slate-600"
                              }`}
                              title={
                                projectDevice
                                  ? isRacked
                                    ? "Assigned to a rack"
                                    : "Not in a rack"
                                  : "Not in project"
                              }
                            />
                            {displayName}
                          </td>
                          <td className="py-1 pr-2">{displayType}</td>
                          <td className="py-1 pr-2 text-slate-300">{displayRole}</td>
                          <td className="px-2 py-1 text-xs text-right align-middle">
                            {projectDevice ? getDeviceRuHeight(projectDevice.id) ?? 1 : "—"}
                          </td>
                          <td className="py-1 text-slate-300">{displayAssignments || "—"}</td>
                          <td className="py-1 text-right">
                            {projectDevice ? (
                              <button
                                type="button"
                                className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                                onClick={() => setConfirmDeleteId(projectDevice.id)}
                              >
                                Delete from project
                              </button>
                            ) : (
                              <span className="text-xs text-slate-500">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {/* SoT-DB Devices */}
                    {devicesSource === "sotdb" && sotDevices
                      .filter((device) => {
                        // Role filter
                        if (selectedRoleFilter) {
                          const role = device.role?.name || device.device_role?.name || "";
                          if (role !== selectedRoleFilter) return false;
                        }
                        if (!deviceFilterText.trim()) return true;
                        const q = deviceFilterText.toLowerCase();
                        const name = (device.name || "").toLowerCase();
                        const type = ((device.device_type?.manufacturer?.name || "") + " " + (device.device_type?.model || "")).toLowerCase();
                        const role = ((device.role?.name || device.device_role?.name) || "").toLowerCase();
                        return name.includes(q) || type.includes(q) || role.includes(q);
                      })
                      .map((device) => {
                      const uHeight = device.device_type?.u_height ?? 1;
                      const roleColor = device.role?.color ? `#${device.role.color}` : (device.device_role?.color ? `#${device.device_role.color}` : null);
                      const roleName = device.role?.name || device.device_role?.name || "—";
                      // Check if device is already in project
                      const inProject = devices.some((d) => (d as any).sotDbDeviceId === device.id);
                      const isCardOrModule = device.bay_role === "card" || device.bay_role === "module";
                      const isMultiSelected = selectedCardModuleIds.has(device.id);
                      return (
                        <tr
                          key={`sotdb-${device.id}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-sotdb-device-id", String(device.id));
                            e.dataTransfer.setData("application/x-device-source", "sotdb");
                            e.dataTransfer.setData("application/x-sotdb-device-name", device.name);
                            e.dataTransfer.setData("application/x-sotdb-device-u-height", String(uHeight));
                            if (roleColor) {
                              e.dataTransfer.setData("application/x-sotdb-device-role-color", roleColor);
                            }
                          }}
                          onClick={(e) => {
                            if (isCardOrModule && (e.ctrlKey || e.metaKey)) {
                              // Multi-select cards/modules with Ctrl+click
                              setSelectedCardModuleIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(device.id)) next.delete(device.id);
                                else next.add(device.id);
                                return next;
                              });
                              e.stopPropagation();
                            }
                          }}
                          className={`border-t border-slate-700 cursor-move hover:bg-slate-800/60 ${
                            isMultiSelected ? "bg-cyan-900/30 ring-1 ring-cyan-500/40" : ""
                          }`}
                        >
                          <td className="py-1 pr-2">
                            {isCardOrModule && (
                              <input
                                type="checkbox"
                                className="mr-1.5 accent-cyan-500"
                                checked={isMultiSelected}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  setSelectedCardModuleIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(device.id)) next.delete(device.id);
                                    else next.add(device.id);
                                    return next;
                                  });
                                }}
                              />
                            )}
                            <span
                              className="mr-2 inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: roleColor || "#64748b" }}
                            />
                            {device.name}
                            {device.bay_role && (
                              <span className={`ml-1.5 text-[10px] px-1 py-0.5 rounded ${
                                device.bay_role === "frame" || device.bay_role === "holder" || device.bay_role === "bay"
                                  ? "bg-emerald-900/50 text-emerald-300"
                                  : "bg-amber-900/50 text-amber-300"
                              }`}>
                                {device.bay_role}
                              </span>
                            )}
                            {device.parent_device_id && (
                              <span className="ml-1 text-[10px] text-slate-500">
                                (in {sotDevices.find((d) => d.id === device.parent_device_id)?.name || "?"})
                              </span>
                            )}
                          </td>
                          <td className="py-1 pr-2">
                            {device.device_type?.manufacturer?.name} {device.device_type?.model}
                          </td>
                          <td className="py-1 pr-2 text-slate-300">{roleName}</td>
                          <td className="px-2 py-1 text-xs text-right align-middle">{uHeight}</td>
                          <td className="py-1 text-slate-300">{device.rack?.name || "—"}</td>
                          <td className="py-1 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {inProject && (
                                <span className="text-xs text-blue-400 bg-blue-400/20 px-1.5 py-0.5 rounded">In Project</span>
                              )}
                              <span className="text-xs text-emerald-400 bg-emerald-400/20 px-1.5 py-0.5 rounded">SoT</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {/* Empty states */}
                    {devicesSource === "netbox" && !selectedSiteId && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          Select a site to see devices.
                        </td>
                      </tr>
                    )}
                    {devicesSource === "netbox" && selectedSiteId && loadingNetboxDevices && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          Loading devices…
                        </td>
                      </tr>
                    )}
                    {devicesSource === "netbox" && selectedSiteId && !loadingNetboxDevices && siteDevices.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          No devices available.
                        </td>
                      </tr>
                    )}
                    {devicesSource === "sotdb" && !sotSelectedSiteId && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          Select a SoT-DB site to see devices.
                        </td>
                      </tr>
                    )}
                    {devicesSource === "sotdb" && sotSelectedSiteId && loadingSotData && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          Loading devices…
                        </td>
                      </tr>
                    )}
                    {devicesSource === "sotdb" && sotSelectedSiteId && !loadingSotData && sotDevices.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          No SoT-DB devices available.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-lg bg-slate-800 p-4 shadow space-y-3">
              {/* Rack Source Header with Tabs */}
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">{rackSource === "sotdb" ? "Racks" : "Add Rack"}</h2>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setRackSource("sotdb")}
                    className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                      rackSource === "sotdb"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                    title="Add Rack from SoT-DB"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      SoT-DB
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRackSource("netbox")}
                    className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                      rackSource === "netbox"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                    title="Add Rack from NetBox"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-blue-400" />
                      NetBox
                    </span>
                  </button>
                </div>
              </div>

              {/* NetBox Rack Form */}
              {rackSource === "netbox" && (
              <>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Site (NetBox)</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedSiteId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      userChangedSelectionRef.current = true;
                      setSelectedSiteId(val);
                      setSelectedLocationId(null);
                      setSelectedRackId(null);
                      setRackLayout((prev) => ({
                        ...prev,
                        defaultSite: val,
                        defaultLocation: null,
                      }));
                    }}
                    onFocus={() => {
                      userChangedSelectionRef.current = true;
                      void refreshSites();
                    }}
                    onMouseDown={() => {
                      userChangedSelectionRef.current = true;
                      void refreshSites();
                    }}
                  >
                    <option value="">Select site…</option>
                    {siteOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Location (NetBox)</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedLocationId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      userChangedSelectionRef.current = true;
                      setSelectedLocationId(val);
                      setSelectedRackId(null);
                      setRackLayout((prev) => ({ ...prev, defaultLocation: val }));
                    }}
                    disabled={!locationOptions.length}
                    onFocus={() => {
                      userChangedSelectionRef.current = true;
                      if (selectedSiteSlug) void refreshLocations(selectedSiteSlug);
                    }}
                    onMouseDown={() => {
                      userChangedSelectionRef.current = true;
                      if (selectedSiteSlug) void refreshLocations(selectedSiteSlug);
                    }}
                  >
                    <option value="">Select location…</option>
                    {locationOptions.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Rack</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedRackId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      userChangedSelectionRef.current = true;
                      setSelectedRackId(val);
                      if (val) {
                        const existing = rackLayout.racks.find(
                          (r) => r.netboxRackId != null && String(r.netboxRackId) === val,
                        );
                        if (existing) {
                          setActiveRackId(existing.id);
                        }
                      }
                    }}
                    disabled={!rackOptions.length}
                    onFocus={() => {
                      if (selectedSiteSlug && selectedLocationId) {
                        void refreshRacks(selectedSiteSlug, Number(selectedLocationId));
                      }
                    }}
                    onMouseDown={() => {
                      if (selectedSiteSlug && selectedLocationId) {
                        void refreshRacks(selectedSiteSlug, Number(selectedLocationId));
                      }
                    }}
                  >
                    <option value="">Select rack…</option>
                    {rackOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="col-span-2 text-xs text-slate-400 mt-1">
                  Leave the NetBox rack empty to add a manual rack (name required).
                </div>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Custom name (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.name}
                    onChange={(e) => setRackForm({ ...rackForm, name: e.target.value })}
                    placeholder="Rack name"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Custom site (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.site}
                    onChange={(e) => setRackForm({ ...rackForm, site: e.target.value })}
                    placeholder="Site"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Custom location (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.location}
                    onChange={(e) => setRackForm({ ...rackForm, location: e.target.value })}
                    placeholder="Location"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Height (U)
                  </div>
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={selectedNetboxRack?.u_height ?? rackForm.uHeight}
                    onChange={(e) => setRackForm({ ...rackForm, uHeight: parseInt(e.target.value, 10) || 42 })}
                    disabled={!!selectedRackId}
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  void addRack();
                }}
                className="w-full rounded bg-blue-600 hover:bg-blue-500 px-3 py-2 text-sm font-semibold"
              >
                Add Rack (NetBox)
              </button>
              </>
              )}

              {/* SoT-DB Rack Selection */}
              {rackSource === "sotdb" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <label className="col-span-2">
                    <div className="text-slate-400 text-xs mb-1">Site (SoT-DB)</div>
                    <select
                      className="w-full rounded border border-emerald-700/50 bg-slate-900 px-2 py-1 text-sm"
                      value={sotSelectedSiteId ?? ""}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        setSotSelectedSiteId(val);
                        setSotSelectedLocationId(null);
                        setSotSelectedRackId(null);
                        setShowAllSiteRacks(false);
                      }}
                    >
                      <option value="">Select site…</option>
                      {displaySotSites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="col-span-2">
                    <div className="text-slate-400 text-xs mb-1">Location (SoT-DB)</div>
                    <select
                      className="w-full rounded border border-emerald-700/50 bg-slate-900 px-2 py-1 text-sm"
                      value={sotSelectedLocationId ?? ""}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        setSotSelectedLocationId(val);
                        setSotSelectedRackId(null);
                        setShowAllSiteRacks(false);
                      }}
                      disabled={!sotSelectedSiteId}
                    >
                      <option value="">Select location…</option>
                      {sotLocations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}{l.display_order ? ` (#${l.display_order})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {sotSelectedLocationId && sotRacks.length > 0 && (
                  <div className="text-xs text-emerald-400">
                    {sotRacks.length} rack(s) loaded from location
                  </div>
                )}
                {sotSelectedLocationId && sotRacks.length === 0 && (
                  <div className="text-xs text-slate-400">
                    No racks found for this location.
                  </div>
                )}
                {sotSelectedSiteId && (
                  <button
                    type="button"
                    onClick={() => void handleShowAllSiteRacks()}
                    className={`w-full rounded px-3 py-2 text-sm font-semibold ${
                      showAllSiteRacks
                        ? "bg-emerald-700 text-white"
                        : "bg-slate-700 hover:bg-slate-600 text-slate-200"
                    }`}
                  >
                    {showAllSiteRacks ? "Showing All Site Racks" : "Show All Racks in Site"}
                  </button>
                )}
              </div>
              )}

              {/* NetBox Rack: keep existing add button for NetBox source */}
              {rackSource === "netbox" && rackLayout.racks.length === 0 && (
                <div className="text-xs text-slate-400 mt-2">Select a NetBox rack above and click Add Rack.</div>
              )}

              {/* Rack Selection Tool */}
              {rackLayout.racks.length > 0 && (
                <div className="mt-3">
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-xs text-slate-400">{rackLayout.racks.length} rack(s) loaded</div>
                    {rackLayout.racks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          // Select all racks: switch to elevations view to show all
                          setViewMode("elevations");
                        }}
                        className="text-[10px] text-emerald-400 hover:text-emerald-300"
                      >
                        View All (Elevations)
                      </button>
                    )}
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {rackLayout.racks.map((rack) => {
                      const isActive = activeRackId === rack.id;
                      const locationName = rack.locationId
                        ? sotLocations.find((l) => String(l.id) === String(rack.locationId))?.name
                        : null;
                      const deviceCount = rack.devices.filter((d) => !d.isGhost).length;
                      return (
                        <button
                          key={rack.id}
                          type="button"
                          onClick={() => {
                            selectRack(rack.id);
                            if (viewMode !== "elevations") setViewMode("layout");
                          }}
                          className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                            isActive
                              ? "border border-indigo-400/60 bg-indigo-900/40 ring-1 ring-indigo-500/50"
                              : "bg-slate-700 hover:bg-slate-600"
                          }`}
                          aria-pressed={isActive}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-100">{rack.name}</span>
                            <span className="text-[10px] text-slate-400">{rack.uHeight}U</span>
                          </div>
                          {(locationName || deviceCount > 0) && (
                            <div className="flex items-center gap-2 mt-0.5">
                              {locationName && (
                                <span className="text-[10px] text-slate-400">{locationName}</span>
                              )}
                              {deviceCount > 0 && (
                                <span className="text-[10px] text-emerald-400">{deviceCount} device(s)</span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="w-1/2 space-y-4 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Racks</h2>
              {rackLayout.racks.length > 0 && (
                <div className="flex items-center gap-2 text-sm flex-wrap justify-end">
                  <label className="text-slate-300">Choose Rack</label>
                  <select
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    value={activeRackId ?? rackLayout.selectedRackId ?? rackLayout.racks[0]?.id ?? ""}
                    onChange={(e) => selectRack(e.target.value || null)}
                  >
                    <option value="" disabled>
                      Select rack…
                    </option>
                    {rackLayout.racks.map((rack) => (
                      <option key={rack.id} value={rack.id}>
                        {rack.name}
                      </option>
                    ))}
                  </select>
                  {activeRack && (
                    <input
                      type="number"
                      min={1}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      value={activeRack.uHeight}
                      onChange={(e) => handleRackHeightChange(activeRack.id, Number(e.target.value) || 1)}
                      title="Rack height (U)"
                    />
                  )}
                  {netboxActivated && (
                    <button
                      type="button"
                      className="rounded bg-slate-700 px-2 py-1 text-white hover:bg-slate-600 disabled:opacity-60"
                      onClick={() => activeRack && void refreshRackFromNetbox(activeRack)}
                      disabled={
                        !activeRackId ||
                        !activeRack?.netboxRackId ||
                        refreshingRackId === activeRackId ||
                        syncingRackId === activeRackId
                      }
                    >
                      {refreshingRackId === activeRackId ? "Refreshing…" : "Refresh from NetBox"}
                    </button>
                  )}
                  {netboxActivated && (
                    <button
                      type="button"
                      className="rounded bg-amber-600 px-2 py-1 text-white hover:bg-amber-500 disabled:opacity-60"
                      onClick={() => void handleSyncActiveRack(false)}
                      disabled={!activeRackId || syncingRackId === activeRackId}
                    >
                      {syncingRackId === activeRackId ? "Syncing…" : "Update Rack"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded bg-rose-700 px-2 py-1 text-white hover:bg-rose-600 disabled:opacity-60"
                    onClick={removeRack}
                    disabled={!activeRackId}
                  >
                    Remove Rack
                  </button>
                </div>
              )}
            </div>
            {rackLayout.racks.length === 0 && (
              <div className="rounded-lg bg-slate-800 p-4 text-slate-300">No racks yet. Add one to begin.</div>
            )}
            <div className="space-y-4">
              {racksToRender.map((rack) => {
                const siteLabel =
                  (rack.netboxSiteId != null
                    ? netboxSites.find((s) => String(s.id) === String(rack.netboxSiteId))?.name
                    : null) ||
                  (rack.siteId != null
                    ? netboxSites.find((s) => String(s.id) === String(rack.siteId))?.name
                    : null) ||
                  rack.site;
                const locationLabel =
                  (rack.netboxLocationId != null
                    ? netboxLocations.find((l) => String(l.id) === String(rack.netboxLocationId))?.name
                    : null) ||
                  (rack.locationId != null
                    ? netboxLocations.find((l) => String(l.id) === String(rack.locationId))?.name
                    : null) ||
                  rack.location;
                const displayRackId = rack.netboxRackName ?? rack.id;
                const isManualRack = (rack.source ?? "manual") === "manual" && !rack.netboxRackId;
                const isActiveRack = activeRackId === rack.id;
                const realSlots = getRealSlotsForRack(rack);
                return (
                  <div
                    key={rack.id}
                    className={`rounded-lg bg-slate-800 p-4 shadow space-y-3 ${
                      isActiveRack ? "ring-2 ring-indigo-500" : ""
                    }`}
                    ref={(el) => {
                      rackRefs.current[rack.id] = el;
                    }}
                    onClick={() => selectRack(rack.id)}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-lg font-semibold">{rack.name}</div>
                        <div className="text-xs text-slate-400">
                          <span className="mr-3">Rack: {displayRackId}</span>
                          <span className="mr-3">U: {rack.uHeight}</span>
                          {siteLabel && <span className="mr-3">Site: {siteLabel}</span>}
                          {locationLabel && <span>Location: {locationLabel}</span>}
                          <span className="ml-3 rounded bg-slate-700 px-2 py-0.5 text-[10px] uppercase tracking-wide text-slate-200">
                            {rack.source === "netbox" || rack.netboxRackId ? "NetBox" : "Manual"}
                          </span>
                        </div>
                      </div>
                      {/* Rack reorder buttons */}
                      {rackLayout.racks.length > 1 && (
                        <div className="flex flex-col gap-0.5 ml-2">
                          <button
                            type="button"
                            className="rounded px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-600 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                            title="Move rack up"
                            disabled={rackLayout.racks.findIndex((r) => r.id === rack.id) === 0}
                            onClick={(e) => { e.stopPropagation(); moveRack(rack.id, "up"); }}
                          >
                            &#9650;
                          </button>
                          <button
                            type="button"
                            className="rounded px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-600 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                            title="Move rack down"
                            disabled={rackLayout.racks.findIndex((r) => r.id === rack.id) === rackLayout.racks.length - 1}
                            onClick={(e) => { e.stopPropagation(); moveRack(rack.id, "down"); }}
                          >
                            &#9660;
                          </button>
                        </div>
                      )}
                    </div>

                    {isActiveRack && isManualRack && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                        {/* Sync SoT-DB button: shown for racks with a SoT-DB rack link */}
                        {rack.sotDbRackId && (
                          <button
                            type="button"
                            className="rounded bg-blue-600 px-2 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                            onClick={() => void handleSyncSotDbRack()}
                            disabled={syncingSotDbRackId === rack.id}
                          >
                            {syncingSotDbRackId === rack.id ? "Syncing…" : "Sync SoT-DB"}
                          </button>
                        )}
                        {/* Register in NetBox: only shown if rack already has a netbox sync (netboxRackId exists on any rack in layout) */}
                        {rackLayout.racks.some((r) => r.netboxRackId || r.source === "netbox") && (
                          <>
                            <button
                              type="button"
                              className="rounded bg-emerald-700 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-600"
                              onClick={handleRegisterActiveRack}
                            >
                              Register in NetBox
                            </button>
                            <span className="text-xs text-slate-400">
                              Only manual racks can be registered in NetBox.
                            </span>
                          </>
                        )}
                        {!rack.sotDbRackId && !rackLayout.racks.some((r) => r.netboxRackId || r.source === "netbox") && (
                          <span className="text-xs text-slate-400">
                            Manual rack — add from SoT-DB or register in NetBox to enable sync.
                          </span>
                        )}
                      </div>
                    )}

                    {/* Simple / Real view toggle */}
                    <div className="mt-2 mb-1 flex items-center gap-2">
                      <span className="text-xs text-slate-400 mr-1">View:</span>
                      <button
                        type="button"
                        className={`rounded px-2 py-1 text-xs font-semibold ${
                          rackViewMode === "simple"
                            ? "bg-slate-600 text-white"
                            : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                        }`}
                        onClick={() => setRackViewMode("simple")}
                      >
                        Simple
                      </button>
                      <button
                        type="button"
                        className={`rounded px-2 py-1 text-xs font-semibold ${
                          rackViewMode === "real"
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                        }`}
                        onClick={() => setRackViewMode("real")}
                      >
                        Real
                      </button>
                    </div>

                    <div className="rounded border border-slate-700 bg-slate-900/80 p-4 overflow-x-auto">
                      <div className="flex gap-4">
                        <div className="w-[280px] flex-none flex flex-col">
                          <div className="font-semibold mb-2">Front</div>
                          {renderFace(rack, "front")}
                        </div>
                        <div className="w-[280px] flex-none flex flex-col">
                          <div className="font-semibold mb-2">Rear</div>
                          {renderFace(rack, "rear")}
                        </div>
                      </div>
                    </div>

                    {/* SoT-DB Bay Children for Frame/Holder */}
                    {sotBayParentDevice && selectedDeviceId && (
                      <div className="mt-4 border border-emerald-800 rounded bg-slate-950">
                        <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-emerald-400 flex items-center justify-between">
                          <span>
                            {sotBayParentDevice.bay_role === "frame" ? "Frame" : sotBayParentDevice.bay_role === "bay" ? "Bay" : "Holder"}: {sotBayParentDevice.name}
                            {" "}({sotBayChildren.filter(Boolean).length}/{sotBaySlotCount || "?"})
                          </span>
                          <span className="text-emerald-400/60 text-[10px] normal-case">SoT-DB</span>
                        </div>
                        <div className="divide-y divide-slate-800">
                          {sotBaySlotCount > 0 && Array.from({ length: sotBaySlotCount }, (_, i) => {
                            const slotNum = i + 1;
                            const child = sotBayChildren[i] ?? null;
                            const leonardoChildDevice = child
                              ? devices.find((d) => (d as any).sotDbDeviceId === child.id) ?? null
                              : null;
                            const roleColor = child?.role?.color
                              ? `#${child.role.color}`
                              : child?.device_role?.color
                                ? `#${child.device_role.color}`
                                : null;
                            const childDeviceId = leonardoChildDevice?.id ?? null;
                            const isSelected = childDeviceId != null && (selectedBayChildDeviceId === childDeviceId || selectedBayChildIds.has(childDeviceId));
                            const isDragOver = draggedSlotIndex != null && draggedSlotIndex !== i;
                            return (
                              <div
                                key={`sot-bay-${slotNum}`}
                                draggable={!!child}
                                onDragStart={(e) => child && handleSlotDragStart(e, i)}
                                onDragEnd={() => setDraggedSlotIndex(null)}
                                onDragOver={(e) => { if (draggedSlotIndex != null) e.preventDefault(); }}
                                onDrop={(e) => void handleSlotDrop(e, i)}
                                className={`flex items-center justify-between px-3 py-2 text-xs ${
                                  isSelected ? "ring-2 ring-cyan-400" : ""
                                } ${child ? "cursor-grab hover:bg-slate-800/60" : "opacity-50"} ${
                                  isDragOver ? "border-t-2 border-cyan-400" : ""
                                }`}
                                style={child && roleColor ? { backgroundColor: roleColor + "33" } : undefined}
                                onClick={(e) => {
                                  if (!child) return;
                                  let targetDevice = leonardoChildDevice;
                                  // If card/module not in project, add it first
                                  if (!targetDevice) {
                                    targetDevice = addSotDeviceToProject(child);
                                    if (!targetDevice) return;
                                    showRackNotice(`Added "${child.name}" to project`, "success");
                                  }
                                  const devId = targetDevice.id;
                                  // Multi-select with Ctrl/Cmd
                                  if (e.ctrlKey || e.metaKey) {
                                    setSelectedBayChildIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(devId)) {
                                        next.delete(devId);
                                      } else {
                                        next.add(devId);
                                      }
                                      return next;
                                    });
                                  } else {
                                    setSelectedBayChildIds(new Set([devId]));
                                  }
                                  // Set single selection for control tab display
                                  setSelectedBayChildDeviceId(devId);
                                }}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-500 font-mono w-5">{slotNum}</span>
                                  {roleColor && (
                                    <span
                                      className="inline-block w-2 h-2 rounded-full"
                                      style={{ backgroundColor: roleColor }}
                                    />
                                  )}
                                  {child ? (
                                    <div className="flex flex-col">
                                      <span className="font-semibold text-slate-100">{child.name}</span>
                                      <span className="text-[10px] text-slate-400">
                                        {[
                                          child.bay_role ? child.bay_role.toUpperCase() : null,
                                          child.device_type?.manufacturer?.name,
                                          child.device_type?.model,
                                          child.role?.name || child.device_role?.name,
                                        ].filter(Boolean).join(" \u2022 ")}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-500 italic">
                                      Empty slot
                                      {selectedCardModuleIds.size > 0 && " — click to install"}
                                    </span>
                                  )}
                                </div>
                                {!child && selectedCardModuleIds.size > 0 && sotBayParentDevice && (
                                  <button
                                    type="button"
                                    className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-[10px] text-white font-semibold disabled:opacity-50"
                                    disabled={installingToSlot}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      // Take the first selected card/module and install it at this slot
                                      const firstId = [...selectedCardModuleIds][0];
                                      if (firstId != null) {
                                        void installCardsToFrame(sotBayParentDevice.id, [firstId], i);
                                      }
                                    }}
                                  >
                                    Install
                                  </button>
                                )}
                                {child && !leonardoChildDevice && (
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] text-slate-500">Not in project</span>
                                    <button
                                      type="button"
                                      className="px-1.5 py-0.5 rounded bg-rose-700 hover:bg-rose-600 text-[9px] text-white"
                                      title="Remove from frame"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void uninstallFromFrame(child.id);
                                      }}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                )}
                                {leonardoChildDevice && (
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] text-emerald-400 bg-emerald-400/20 px-1.5 py-0.5 rounded">In Project</span>
                                    {child && (
                                      <button
                                        type="button"
                                        className="px-1.5 py-0.5 rounded bg-rose-700 hover:bg-rose-600 text-[9px] text-white"
                                        title="Remove from frame"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void uninstallFromFrame(child.id);
                                        }}
                                      >
                                        Remove
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {sotBaySlotCount === 0 && sotBayChildren.filter(Boolean).length > 0 && sotBayChildren.filter((c): c is SotDevice => c != null).map((child, i) => {
                            const leonardoChildDevice = devices.find((d) => (d as any).sotDbDeviceId === child.id) ?? null;
                            const roleColor = child.role?.color
                              ? `#${child.role.color}`
                              : child.device_role?.color
                                ? `#${child.device_role.color}`
                                : null;
                            return (
                              <div
                                key={`sot-child-${child.id}`}
                                className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-slate-800/60"
                                style={roleColor ? { backgroundColor: roleColor + "33" } : undefined}
                                onClick={() => {
                                  if (leonardoChildDevice) {
                                    setFocusedDeviceId(leonardoChildDevice.id);
                                    setSelectedBayChildDeviceId(leonardoChildDevice.id);
                                  }
                                }}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-500 font-mono w-5">{i + 1}</span>
                                  {roleColor && (
                                    <span
                                      className="inline-block w-2 h-2 rounded-full"
                                      style={{ backgroundColor: roleColor }}
                                    />
                                  )}
                                  <div className="flex flex-col">
                                    <span className="font-semibold text-slate-100">{child.name}</span>
                                    <span className="text-[10px] text-slate-400">
                                      {[
                                        child.bay_role ? child.bay_role.toUpperCase() : null,
                                        child.device_type?.manufacturer?.name,
                                        child.device_type?.model,
                                        child.role?.name || child.device_role?.name,
                                      ].filter(Boolean).join(" \u2022 ")}
                                    </span>
                                  </div>
                                </div>
                                {leonardoChildDevice ? (
                                  <span className="text-[10px] text-emerald-400 bg-emerald-400/20 px-1.5 py-0.5 rounded">In Project</span>
                                ) : (
                                  <span className="text-[10px] text-slate-500">Not in project</span>
                                )}
                              </div>
                            );
                          })}
                          {sotBayChildren.filter(Boolean).length === 0 && sotBaySlotCount === 0 && (
                            <div className="px-3 py-2 text-xs text-slate-500 italic">
                              No slots configured. Set device bays on the device type.
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {selectedBayParentDevice && selectedBayChildren.length > 0 && (
                      <div className="mt-4 border border-slate-800 rounded bg-slate-950">
                        <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Installed devices in selected bay parent
                        </div>
                        <div className="divide-y divide-slate-800">
                          {selectedBayChildren.map((child) => {
                            const childNetboxId =
                              child.netboxDeviceId ?? (child as any).device_id ?? (child as any).id ?? null;
                            const leonardoChildDevice = childNetboxId
                              ? findLeonardoDeviceByNetboxId(devices, childNetboxId)
                              : null;
                            const isSelected =
                              leonardoChildDevice && selectedBayChildDeviceId === leonardoChildDevice.id;
                            const roleColor = leonardoChildDevice
                              ? resolveSlotColor(leonardoChildDevice.id, undefined)
                              : resolveRoleColorFromRegistry(
                                  child.occupantRoleSlug || child.occupantRoleName || null,
                                );
                            const {
                              manufacturerName,
                              modelName,
                              deviceTypeName,
                              roleName,
                            } = getDeviceDisplayMeta(leonardoChildDevice);
                            const displayRole =
                              roleName ?? child.occupantRoleName ?? child.occupantRoleSlug ?? null;
                            const displayManufacturer =
                              manufacturerName ?? child.occupantManufacturerName ?? null;
                            const displayModel = modelName ?? child.occupantModel ?? null;
                            const displayDeviceType =
                              typeof deviceTypeName === "string" &&
                              deviceTypeName.trim().toLowerCase() === "device"
                                ? ""
                                : deviceTypeName;
                            const metaParts = [
                              displayRole ? safeUpper(displayRole) : null,
                              displayManufacturer,
                              displayDeviceType,
                              displayModel,
                            ].filter(Boolean);
                            const metaLine = metaParts.join(" • ");
                            const rowStyles =
                              leonardoChildDevice && roleColor
                                ? ({ backgroundColor: roleColor } as React.CSSProperties)
                                : undefined;

                            if (!leonardoChildDevice) {
                              return (
                                <div
                                  key={`${childNetboxId ?? child.bayName}-missing`}
                                  className="w-full flex items-center justify-between px-3 py-2 text-left text-xs opacity-70"
                                >
                                  <div className="flex flex-col">
                                    <div className="flex items-center gap-2">
                                      {roleColor && (
                                        <span
                                          className="inline-block w-2 h-2 rounded-full"
                                          style={{ backgroundColor: roleColor }}
                                        />
                                      )}
                                      <span className="font-semibold text-slate-100">
                                        {child.occupantName || "(not imported)"}
                                      </span>
                                      <span className="text-slate-400">— {child.bayName}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {metaLine || "Not imported in Leonardo"}
                                    </div>
                                  </div>

                                  <div className="ml-4">
                                    <button
                                      type="button"
                                      className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-[10px] font-semibold disabled:opacity-60"
                                      onClick={() => void importBayChildDevice(child)}
                                      disabled={
                                        childNetboxId == null || importingBayChildId === childNetboxId
                                      }
                                    >
                                      {importingBayChildId === childNetboxId
                                        ? "Importing…"
                                        : "Import into Leonardo"}
                                    </button>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <button
                                key={`${childNetboxId ?? leonardoChildDevice.id}-${child.bayName}`}
                                type="button"
                                className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:opacity-90 ${
                                  isSelected ? "ring-2 ring-cyan-400" : ""
                                }`}
                                style={rowStyles}
                                onClick={() => {
                                  setSelectedAssignment(null);
                                  setFocusedDeviceId(leonardoChildDevice.id);
                                  setSelectedBayChildDeviceId(leonardoChildDevice.id);
                                }}
                              >
                                <div className="flex flex-col">
                                  <div className="flex items-center gap-2">
                                    {roleColor && (
                                      <span
                                        className="inline-block w-2 h-2 rounded-full"
                                        style={{ backgroundColor: roleColor }}
                                      />
                                    )}
                                    <span className="font-semibold text-slate-100">
                                      {getDeviceUiName(leonardoChildDevice)}
                                    </span>
                                    <span className="text-slate-400">— {child.bayName}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-200">
                                    {metaLine || "Imported from NetBox"}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {viewMode === "elevations" && (
        <div className="flex-1 rounded border border-slate-700 bg-slate-900/80 p-4 overflow-x-auto">
          <div className="flex gap-6">
            {racksToRender.map((rack, rackIdx) => (
              <div key={rack.id} className="min-w-[320px] space-y-2">
                <div className="flex items-center gap-2 mb-1">
                  {rackLayout.racks.length > 1 && (
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 text-[10px] text-slate-300 hover:bg-slate-600 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Move rack left"
                      disabled={rackIdx === 0}
                      onClick={() => moveRack(rack.id, "up")}
                    >
                      &#9664;
                    </button>
                  )}
                  <span className="text-xs font-semibold">{rack.name}</span>
                  {rackLayout.racks.length > 1 && (
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 text-[10px] text-slate-300 hover:bg-slate-600 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Move rack right"
                      disabled={rackIdx === racksToRender.length - 1}
                      onClick={() => moveRack(rack.id, "down")}
                    >
                      &#9654;
                    </button>
                  )}
                </div>
                <div className="flex gap-4">
                  <div className="w-[320px] flex-none flex flex-col">
                    <div className="text-[11px] uppercase tracking-wide text-slate-400 mb-1">front</div>
                    {renderFace(rack, "front")}
                  </div>
                  <div className="w-[320px] flex-none flex flex-col">
                    <div className="text-[11px] uppercase tracking-wide text-slate-400 mb-1">rear</div>
                    {renderFace(rack, "rear")}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-xl">
            <h3 className="text-lg font-semibold mb-3">Delete device?</h3>
            <p className="text-sm text-slate-300 mb-4">
              Are you sure you want to delete <span className="font-semibold">{confirmDeleteId}</span>{" "}
              from this project? This will remove it from the master canvas, all layers, and rack assignments.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded bg-slate-800 px-3 py-1.5 text-sm font-semibold text-slate-100 hover:bg-slate-700"
                onClick={() => setConfirmDeleteId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-500"
                onClick={() => {
                  if (!confirmDeleteId) return;
                  handleDeleteDeviceEverywhere(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
              >
                Delete everywhere
              </button>
            </div>
          </div>
        </div>
      )}

      <RegistryRackModal
        open={showRegisterRackModal}
        onClose={() => setShowRegisterRackModal(false)}
        onCreated={(rack, selection) => {
          setShowRegisterRackModal(false);
          void completeRackRegistration(rack, selection);
        }}
        defaultSiteSlug={
          activeRack?.netboxSiteSlug ||
          netboxSites.find((s) => String(s.id) === String(activeRack?.siteId))?.slug ||
          activeRack?.site ||
          selectedSiteSlug ||
          null
        }
        defaultLocationId={
          activeRack?.netboxLocationId?.toString() ||
          activeRack?.locationId?.toString() ||
          selectedLocationId ||
          null
        }
        defaultRackName={activeRack?.name || activeRack?.id || null}
        defaultRackSlug={activeRack?.id || null}
        rackDevices={activeRack?.devices?.filter((d) => !(d as any).isGhost).map((d) => ({
          deviceId: d.deviceId,
          uStart: d.uStart,
          height: d.height,
          face: d.face,
          netboxDeviceId: d.netboxDeviceId,
        }))}
        projectDevices={devices.map((d) => ({
          id: d.id,
          name: d.name,
          manufacturer: (d as any).manufacturer,
          model: (d as any).model,
          role: (d as any).role,
          uHeight: (d as any).uHeight,
          color: (d as any).color,
          source: (d as any).source,
          sotDbMeta: (d as any).sotDbMeta,
          netbox: (d as any).netbox,
        }))}
      />
    </div>
  );
};

const MasterCanvas: React.FC<Props> = (props) => {
  const debugDevices = props.graphs?.master?.devices ?? [];
  return (
    <RackViewErrorBoundary debug={{ rackLayout: props.rackLayout, devices: debugDevices }}>
      <MasterCanvasInner {...props} />
    </RackViewErrorBoundary>
  );
};

export default MasterCanvas;
