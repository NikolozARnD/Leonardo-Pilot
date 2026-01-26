/**
 * Network Switch Configuration Types
 *
 * TypeScript interfaces for network switch configuration,
 * VLAN management, and Ansible playbook generation.
 */

// ============================================================================
// VLAN Configuration
// ============================================================================

export interface VLAN {
  id: number;
  name: string;
  subnet?: string;
  gateway?: string;
  description?: string;
}

// ============================================================================
// Port Configuration
// ============================================================================

export type VlanMode = "access" | "trunk" | "hybrid";
export type PortSpeed = "auto" | "10M" | "100M" | "1G" | "10G" | "25G" | "40G" | "100G";
export type DuplexMode = "auto" | "half" | "full";
export type ChannelGroupMode = "active" | "passive" | "on";
export type ViolationMode = "protect" | "restrict" | "shutdown";

export interface PoEConfig {
  enabled: boolean;
  watts?: number;
}

export interface ChannelGroupConfig {
  id: number;
  mode: ChannelGroupMode;
}

export interface PortSecurityConfig {
  enabled: boolean;
  maxMacs?: number;
  violation?: ViolationMode;
}

export interface NetworkPortConfig {
  portId: string;
  description?: string;

  // Layer 2 config
  vlanMode: VlanMode;
  accessVLAN?: number;
  allowedVLANs?: number[];
  nativeVLAN?: number;

  // Layer 3 config (for SVI/routed ports)
  ipAddress?: string;
  subnet?: string;

  // Physical config
  speed?: PortSpeed;
  duplex?: DuplexMode;
  poe?: PoEConfig;

  // Port-channel / LAG
  channelGroup?: ChannelGroupConfig;

  // Security
  portSecurity?: PortSecurityConfig;
}

// ============================================================================
// Switch Configuration
// ============================================================================

export interface StackConfig {
  stackId: number;
  priority: number;
  members: string[];
}

export interface SwitchConfig {
  deviceId: string;
  managementIP?: string;
  gateway?: string;
  subnet?: string;
  hostname?: string;
  loopbackIP?: string;
  stackConfig?: StackConfig;
  ports: Record<string, NetworkPortConfig>;
}

// ============================================================================
// Network Configuration State (Project-level)
// ============================================================================

export interface NetworkConfigState {
  vlans: VLAN[];
  switches: Record<string, SwitchConfig>;
}

// ============================================================================
// API Request/Response Types
// ============================================================================

export interface GenerateAnsibleRequest {
  projectId?: string;
  vlans: VLAN[];
  switchConfigs: Record<string, SwitchConfig>;
}

export interface GenerateAnsibleResponse {
  downloadUrl?: string;
  files?: Record<string, string>;
}

export interface NetworkValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ============================================================================
// Device Capabilities (for device catalog extension)
// ============================================================================

export interface NetworkSwitchCapabilities {
  maxVLANs?: number;
  routing?: boolean;
  stacking?: boolean;
  poeWatts?: number;
  layer3?: boolean;
}
