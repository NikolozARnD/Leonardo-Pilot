import { useSyncExternalStore } from 'react';
import type { CanvasLayerId, UiState } from "../state/editorSlice";
import { defaultUiState } from "../state/editorSlice";
import type {
  NetboxDeviceType,
  NetboxLocation,
  NetboxManufacturer,
  NetboxRack,
  NetboxRole,
  NetboxSite,
} from "../lib/api";
import { loadUiState, saveUiState } from "../state/uiPersistence";
import { loadNetboxState, saveNetboxState } from "../state/netboxPersistence";
import { getSessionProjectId } from "../lib/projectSession";

type Listener = () => void;

function create<T>(
  initializer: (
    set: (partial: Partial<T> | ((state: T) => Partial<T>), replace?: boolean) => void,
    get: () => T,
  ) => T,
) {
  let state: T;
  const listeners = new Set<Listener>();

  const getState = () => state;
  const setState = (
    partial: Partial<T> | ((state: T) => Partial<T>),
    replace = false,
  ) => {
    const nextState = typeof partial === 'function'
      ? (partial as (state: T) => Partial<T>)(state)
      : partial;
    state = replace ? (nextState as T) : { ...state, ...nextState };
    listeners.forEach((listener) => listener());
  };

  state = initializer(setState, getState);

  const subscribe = (listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const useStore = <U>(selector: (state: T) => U): U =>
    useSyncExternalStore(subscribe, () => selector(state), () => selector(state));

  (useStore as any).getState = getState;
  (useStore as any).setState = setState;
  (useStore as any).subscribe = subscribe;

  return useStore as unknown as {
    <U>(selector: (state: T) => U): U;
    getState: () => T;
    setState: typeof setState;
    subscribe: typeof subscribe;
  };
}

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

export type NetboxState = {
  sites: NetboxSite[];
  locations: NetboxLocation[];
  racks: NetboxRack[];
  roles: NetboxRole[];
  manufacturers: NetboxManufacturer[];
  deviceTypes: NetboxDeviceType[];
  locationsLoadedForSiteSlug: string | null;
  racksLoadedForKey: string | null;
};

interface State {
  devices: any[];
  addDevice: (device: any) => void;
  messages: ChatMessage[];
  addMessage: (msg: ChatMessage) => void;
  clearMessages: () => void;
  isLeftPanelCollapsed: boolean;
  isRightPanelCollapsed: boolean;
  setLeftPanelCollapsed: (collapsed: boolean) => void;
  setRightPanelCollapsed: (collapsed: boolean) => void;
  ui: UiState;
  setActiveLayer: (layer: CanvasLayerId) => void;
  setRightSidebarTab: (tab: UiState["rightSidebarTab"]) => void;
  setAiExpanded: (expanded: boolean) => void;
  setShowModelOutput: (show: boolean) => void;
  setHideVertexLines: (hide: boolean) => void;
  setHideVertexStems: (hide: boolean) => void;
  setNetboxActivated: (activated: boolean) => void;
  netbox: NetboxState;
  setNetboxSites: (sites: NetboxSite[]) => void;
  setNetboxLocations: (locations: NetboxLocation[]) => void;
  setNetboxRacks: (racks: NetboxRack[]) => void;
  setNetboxRoles: (roles: NetboxRole[]) => void;
  setNetboxManufacturers: (rows: NetboxManufacturer[]) => void;
  setNetboxDeviceTypes: (rows: NetboxDeviceType[]) => void;
  setNetboxLocationsLoadedForSiteSlug: (siteSlug: string | null) => void;
  setNetboxRacksLoadedForKey: (key: string | null) => void;
}

const persistedUi = typeof window !== "undefined" ? loadUiState() : null;
const persistedNetbox = typeof window !== "undefined" ? loadNetboxState(getSessionProjectId()) : null;
const initialUiState: UiState = { ...defaultUiState, ...(persistedUi ?? {}) };
const initialNetboxState: NetboxState =
  persistedNetbox?.netbox ?? {
    sites: [],
    locations: [],
    racks: [],
    roles: [],
    manufacturers: [],
    deviceTypes: [],
    locationsLoadedForSiteSlug: null,
    racksLoadedForKey: null,
  };
export const initialNetboxSavedAt = persistedNetbox?.savedAt ?? 0;

export const useStore = create<State>((set) => ({
  devices: [],
  addDevice: (device) => set((state) => ({ devices: [...state.devices, device] })),
  messages: [],
  addMessage: (msg) => set((state) => ({ messages: [...state.messages, msg] })),
  clearMessages: () => set(() => ({ messages: [] })),
  isLeftPanelCollapsed: initialUiState.isLeftPanelCollapsed ?? false,
  isRightPanelCollapsed: initialUiState.isRightPanelCollapsed ?? false,
  setLeftPanelCollapsed: (collapsed) => set((state) => ({
    isLeftPanelCollapsed: collapsed,
    ui: { ...state.ui, isLeftPanelCollapsed: collapsed },
  })),
  setRightPanelCollapsed: (collapsed) => set((state) => ({
    isRightPanelCollapsed: collapsed,
    ui: { ...state.ui, isRightPanelCollapsed: collapsed },
  })),
  ui: initialUiState,
  setActiveLayer: (layer) =>
    set((state) => ({ ui: { ...state.ui, activeLayer: layer } })),
  setRightSidebarTab: (tab) =>
    set((state) => ({ ui: { ...state.ui, rightSidebarTab: tab } })),
  setAiExpanded: (expanded) =>
    set((state) => ({ ui: { ...state.ui, aiExpanded: expanded } })),
  setShowModelOutput: (show) =>
    set((state) => ({ ui: { ...state.ui, showModelOutput: show } })),
  setHideVertexLines: (hide) =>
    set((state) => ({ ui: { ...state.ui, hideVertexLines: hide } })),
  setHideVertexStems: (hide) =>
    set((state) => ({ ui: { ...state.ui, hideVertexStems: hide } })),
  setNetboxActivated: (activated) =>
    set((state) => ({ ui: { ...state.ui, netboxActivated: activated } })),
  netbox: initialNetboxState,
  setNetboxSites: (sites) => set((state) => ({ netbox: { ...state.netbox, sites } })),
  setNetboxLocations: (rows: NetboxLocation[]) =>
    set((state) => {
      const seen = new Set<string>();
      const deduped = rows.filter((loc) => {
        const key = String(loc.id ?? loc.slug ?? loc.name);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      return {
        ...state,
        netbox: {
          ...state.netbox,
          locations: deduped, // REPLACE existing list, not append
        },
      };
    }),
  setNetboxRacks: (racks) => set((state) => ({ netbox: { ...state.netbox, racks } })),
  setNetboxRoles: (roles) => set((state) => ({ netbox: { ...state.netbox, roles } })),
  setNetboxManufacturers: (rows) =>
    set((state) => ({ netbox: { ...state.netbox, manufacturers: rows } })),
  setNetboxDeviceTypes: (rows) =>
    set((state) => ({ netbox: { ...state.netbox, deviceTypes: rows } })),
  setNetboxLocationsLoadedForSiteSlug: (siteSlug) =>
    set((state) => ({ netbox: { ...state.netbox, locationsLoadedForSiteSlug: siteSlug } })),
  setNetboxRacksLoadedForKey: (key) =>
    set((state) => ({ netbox: { ...state.netbox, racksLoadedForKey: key } })),
}));

if (typeof window !== "undefined") {
  useStore.subscribe(() => {
    const state = useStore.getState();
    saveUiState(state.ui);
    saveNetboxState(state.netbox, getSessionProjectId());
  });
}
