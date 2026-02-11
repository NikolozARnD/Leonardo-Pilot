/**
 * Network Switch Configuration Persistence
 *
 * Provides localStorage + API persistence for Network Switch configurator.
 * Saves immediately to localStorage (primary) and debounced to backend (secondary).
 * Auto-restores on app load.
 *
 * Schema version: 1.0.0
 */

import type {
  VLAN,
  SwitchConfig,
  NetworkConfigState,
} from "../types/network";
import { API_ROOT, authHeaders } from "../components/lib/auth";

// ============================================================================
// Types
// ============================================================================

export interface IPAddressConfig {
  id: string;
  address: string;
  vlanId: number;
  deviceId?: string;
  deviceName?: string;
  interfaceId?: string;
  interface?: string;
  dnsName?: string;
  description?: string;
  status: "assigned" | "available";
}

export interface PrefixConfig {
  id: string;
  prefix: string;
  vlanId?: number;
  siteId?: number;
  description?: string;
  isPool: boolean;
  status: "active" | "reserved" | "deprecated";
}

export interface AggregateConfig {
  id: string;
  prefix: string;
  rir?: string;
  description?: string;
  dateAdded?: string;
}

export interface ASNConfig {
  id: string;
  asn: number;
  rir?: string;
  description?: string;
}

export interface VRFConfig {
  id: string;
  name: string;
  rd?: string;
  description?: string;
  enforceUnique: boolean;
}

export interface DeviceNetworkConfig {
  managementIP?: string;
  subnet?: string;
  gateway?: string;
  hostname?: string;
}

export interface NetworkSwitchPersistedState {
  version: "1.0.0";
  lastSaved: number;
  vlans: VLAN[];
  switches: Record<string, SwitchConfig>;
  networkSwitchIds: string[];
  deviceNetworkConfigs: Record<string, DeviceNetworkConfig>;
  ipAddresses: IPAddressConfig[];
  prefixes: PrefixConfig[];
  aggregates: AggregateConfig[];
  asns: ASNConfig[];
  vrfs: VRFConfig[];
}

// ============================================================================
// Constants
// ============================================================================

const SCHEMA_VERSION = "1.0.0";
const STORAGE_KEY_PREFIX = "leonardo.networkConfig";
const DEBOUNCE_MS = 2000;

// ============================================================================
// State
// ============================================================================

let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSaveProjectId: string | null = null;
let lastSavedHash: string | null = null;

// ============================================================================
// Helpers
// ============================================================================

function getStorageKey(projectId: string): string {
  return `${STORAGE_KEY_PREFIX}.${projectId}`;
}

function computeHash(state: Omit<NetworkSwitchPersistedState, "lastSaved" | "version">): string {
  return JSON.stringify({
    vlans: state.vlans,
    switches: state.switches,
    networkSwitchIds: state.networkSwitchIds,
    deviceNetworkConfigs: state.deviceNetworkConfigs,
    ipAddresses: state.ipAddresses,
    prefixes: state.prefixes,
    aggregates: state.aggregates,
    asns: state.asns,
    vrfs: state.vrfs,
  });
}

// ============================================================================
// LocalStorage Operations
// ============================================================================

export function loadNetworkConfigFromStorage(projectId: string | null): NetworkSwitchPersistedState | null {
  if (!projectId) return null;

  try {
    const key = getStorageKey(projectId);
    const raw = localStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as NetworkSwitchPersistedState;

    // Version migration if needed
    if (parsed.version !== SCHEMA_VERSION) {
      console.warn(`[NetworkConfig] Schema version mismatch: ${parsed.version} !== ${SCHEMA_VERSION}`);
      // For now, accept any version - add migration logic here if schema changes
    }

    console.info(`[NetworkConfig] Loaded from localStorage for project ${projectId}`, {
      vlans: parsed.vlans?.length ?? 0,
      switches: Object.keys(parsed.switches ?? {}).length,
      lastSaved: parsed.lastSaved ? new Date(parsed.lastSaved).toISOString() : "never",
    });

    return parsed;
  } catch (error) {
    console.error("[NetworkConfig] Failed to load from localStorage:", error);
    return null;
  }
}

export function saveNetworkConfigToStorage(
  projectId: string | null,
  state: Omit<NetworkSwitchPersistedState, "version" | "lastSaved">
): boolean {
  if (!projectId) return false;

  try {
    const key = getStorageKey(projectId);
    const persistedState: NetworkSwitchPersistedState = {
      version: SCHEMA_VERSION,
      lastSaved: Date.now(),
      ...state,
    };

    localStorage.setItem(key, JSON.stringify(persistedState));
    lastSavedHash = computeHash(state);

    console.debug(`[NetworkConfig] Saved to localStorage for project ${projectId}`);
    return true;
  } catch (error) {
    console.error("[NetworkConfig] Failed to save to localStorage:", error);
    return false;
  }
}

export function clearNetworkConfigStorage(projectId: string | null): void {
  if (!projectId) return;

  try {
    const key = getStorageKey(projectId);
    localStorage.removeItem(key);
    console.info(`[NetworkConfig] Cleared localStorage for project ${projectId}`);
  } catch (error) {
    console.error("[NetworkConfig] Failed to clear localStorage:", error);
  }
}

// ============================================================================
// Backend API Operations
// ============================================================================

async function saveNetworkConfigToBackend(
  projectId: string,
  state: Omit<NetworkSwitchPersistedState, "version" | "lastSaved">
): Promise<boolean> {
  try {
    const response = await fetch(`${API_ROOT}/projects/${projectId}/network-config`, {
      method: "PUT",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        version: SCHEMA_VERSION,
        ...state,
      }),
    });

    if (!response.ok) {
      // If endpoint doesn't exist (404), that's OK - we fall back to localStorage only
      if (response.status === 404) {
        console.debug("[NetworkConfig] Backend endpoint not available, using localStorage only");
        return true;
      }
      throw new Error(`Request failed (${response.status})`);
    }

    console.debug(`[NetworkConfig] Saved to backend for project ${projectId}`);
    return true;
  } catch (error) {
    console.warn("[NetworkConfig] Failed to save to backend (localStorage will be used):", error);
    return false;
  }
}

export async function loadNetworkConfigFromBackend(projectId: string | null): Promise<NetworkSwitchPersistedState | null> {
  if (!projectId) return null;

  try {
    const response = await fetch(`${API_ROOT}/projects/${projectId}/network-config`, {
      headers: authHeaders(),
    });

    if (!response.ok) {
      if (response.status === 404) {
        return null; // No saved config
      }
      throw new Error(`Request failed (${response.status})`);
    }

    const data = await response.json();
    console.info(`[NetworkConfig] Loaded from backend for project ${projectId}`);
    return data as NetworkSwitchPersistedState;
  } catch (error) {
    console.debug("[NetworkConfig] Backend load failed, will use localStorage:", error);
    return null;
  }
}

// ============================================================================
// Debounced Save
// ============================================================================

export function saveNetworkConfigDebounced(
  projectId: string | null,
  state: Omit<NetworkSwitchPersistedState, "version" | "lastSaved">,
  options?: { flush?: boolean }
): void {
  if (!projectId) return;

  // Check if state actually changed
  const currentHash = computeHash(state);
  if (currentHash === lastSavedHash && !options?.flush) {
    return; // No changes
  }

  // Always save to localStorage immediately
  saveNetworkConfigToStorage(projectId, state);

  // Cancel any pending backend save
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }

  // Schedule backend save
  if (options?.flush) {
    // Immediate save
    void saveNetworkConfigToBackend(projectId, state);
  } else {
    pendingSaveProjectId = projectId;
    pendingSaveTimer = setTimeout(() => {
      if (pendingSaveProjectId === projectId) {
        void saveNetworkConfigToBackend(projectId, state);
      }
      pendingSaveTimer = null;
      pendingSaveProjectId = null;
    }, DEBOUNCE_MS);
  }
}

export function flushPendingNetworkConfigSave(): void {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
}

// ============================================================================
// Load with Priority (Backend > LocalStorage)
// ============================================================================

export async function loadNetworkConfig(projectId: string | null): Promise<NetworkSwitchPersistedState | null> {
  if (!projectId) return null;

  // Try backend first
  const backendState = await loadNetworkConfigFromBackend(projectId);
  const localState = loadNetworkConfigFromStorage(projectId);

  if (backendState && localState) {
    // Use whichever is newer
    if (backendState.lastSaved >= localState.lastSaved) {
      // Sync local with backend
      saveNetworkConfigToStorage(projectId, backendState);
      return backendState;
    } else {
      // Local is newer - sync to backend
      void saveNetworkConfigToBackend(projectId, localState);
      return localState;
    }
  }

  if (backendState) {
    // Sync to local
    saveNetworkConfigToStorage(projectId, backendState);
    return backendState;
  }

  if (localState) {
    // Sync to backend
    void saveNetworkConfigToBackend(projectId, localState);
    return localState;
  }

  return null;
}

// ============================================================================
// Default State
// ============================================================================

export function getDefaultNetworkConfigState(): Omit<NetworkSwitchPersistedState, "version" | "lastSaved"> {
  return {
    vlans: [{ id: 1, name: "Default", description: "Default VLAN" }],
    switches: {},
    networkSwitchIds: [],
    deviceNetworkConfigs: {},
    ipAddresses: [],
    prefixes: [],
    aggregates: [],
    asns: [],
    vrfs: [],
  };
}
