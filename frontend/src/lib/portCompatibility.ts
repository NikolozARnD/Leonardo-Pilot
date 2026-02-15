// frontend/src/lib/portCompatibility.ts
/**
 * Port physical connector compatibility rules for Leonardo.
 *
 * Defines which port types can physically connect to each other.
 * Ports that share a connector group CAN be connected.
 * Ports from different connector groups CANNOT be physically connected.
 */

import type { Port } from "./editor";

/**
 * Connector groups: each group lists port type keywords that share a physical
 * connector form-factor and can therefore be cabled together.
 */
const CONNECTOR_GROUPS: Record<string, string[]> = {
  // Coaxial BNC family (SDI, genlock, analog video, word clock, LTC)
  BNC_COAX: [
    "BNC", "MICRO-BNC", "MICROBNC", "BNCLOOP",
    "SDI", "HDSDI", "12GSDI", "6GSDI", "3GSDI", "ASI",
    "CVBS", "ANALOGVIDEO", "VIDEO",
    "SYNC", "GENLOCK", "BBREF", "BLACKBURST",
    "WORDCLOCK", "LTC", "TIMECODE",
    "COAX", "COAXIAL",
    "DIN1023",
  ],

  // RCA / phono connectors
  RCA: ["RCA"],

  // RF connectors (F, N, SMA — physically distinct from BNC)
  RF_F: ["FCONNECTOR"],
  RF_N: ["NCONNECTOR"],
  RF_SMA: ["SMA"],
  RF: ["RF"],

  // HDMI
  HDMI: ["HDMI", "MINIHDMI", "MICROHDMI"],

  // DVI
  DVI: ["DVI", "DVII", "DVID"],

  // DisplayPort
  DISPLAYPORT: ["DISPLAYPORT", "DP", "MINIDP", "MINIDISPLAYPORT"],

  // VGA / D-Sub 15
  VGA: ["VGA", "DSUB15"],

  // SCART (legacy European AV connector)
  SCART: ["SCART"],

  // SMPTE hybrid fiber
  SMPTE: ["SMPTE", "SMPTE311"],

  // XLR family (analog audio, AES/EBU, intercom)
  XLR: ["XLR", "XLR3", "XLR5", "AES", "AESEBU", "ANALOGAUDIO", "ANALOG", "INTERCOM"],

  // 1/4" / 3.5mm jack
  JACK: ["JACK", "TRS", "TS", "MINIJACK", "3.5MM"],

  // S/PDIF (coaxial RCA digital audio)
  SPDIF: ["SPDIF"],

  // TOSLINK (optical digital audio)
  TOSLINK: ["TOSLINK", "ADAT"],

  // Speakon (speaker connections)
  SPEAKON: ["SPEAKON"],

  // RJ45 / Ethernet family
  RJ45: [
    "RJ45", "RJ12", "8P8C", "8P6C", "8P4C", "8P2C",
    "6P6C", "6P4C", "6P2C", "4P4C", "4P2C",
    "ETHERNET", "NETWORK",
    "BASET", "100BASET", "1000BASET", "10GBASET",
  ],

  // USB family
  USB: ["USB", "USBA", "USBB", "USBC", "USB3", "MINIUSB", "MICROUSB"],

  // Serial / RS-232/422/485
  SERIAL: ["SERIAL", "RS232", "RS422", "RS485", "DB9", "DB25"],

  // MIDI (DIN 5-pin)
  MIDI: ["MIDI"],

  // GPI/GPIO
  GPI: ["GPI", "GPIO", "TALLY"],

  // PS/2
  PS2: ["PS2"],

  // FireWire / IEEE 1394
  FIREWIRE: ["FIREWIRE", "IEEE1394"],

  // Thunderbolt
  THUNDERBOLT: ["THUNDERBOLT", "TB3", "TB4"],

  // PCIe
  PCIE: ["PCIE"],

  // SAS / eSATA
  SAS: ["SAS", "ESATA"],

  // Fiber LC
  FIBER_LC: ["LC", "LCPC", "LCUPC", "LCAPC"],

  // Fiber SC
  FIBER_SC: ["SC", "SCPC", "SCUPC", "SCAPC"],

  // Fiber ST
  FIBER_ST: ["ST"],

  // Fiber MTRJ
  FIBER_MTRJ: ["MTRJ"],

  // Fiber E2000
  FIBER_E2000: ["E2000"],

  // SFP / SFP+ modules
  SFP: ["SFP", "SFP+", "SFPPLUS", "SFP28"],

  // QSFP modules
  QSFP: ["QSFP", "QSFP+", "QSFPPLUS", "QSFP28", "QSFPDD"],

  // MPO/MTP fiber
  MPO: ["MPO", "MTP"],

  // Power connectors
  POWER_IEC: ["IEC", "IECC13", "IECC14", "IECC19", "IECC20"],
  POWER_CEE: ["CEE"],
  POWER_POWERCON: ["POWERCON", "PWRCON"],
  POWER_WAGO: ["WAGO"],
  POWER_GENERIC: ["POWER", "PSU", "PWR"],

  // KVM
  KVM: ["KVM"],

  // Phoenix / terminal block
  PHOENIX: ["PHOENIX"],

  // MultiPin / Camera connectors
  MULTIPIN: ["MULTIPIN", "DHI", "DHCAM"],

  // Sub-D connectors
  SUBD: ["SUBD", "DSUB"],

  // CNA (Converged Network Adapter)
  CNA: ["CNA"],

  // Y/C (S-Video)
  YC: ["YCVIDEO", "Y/C", "SVIDEO"],

  // Loudspeaker
  LOUDSPEAKER: ["LOUDSPEAKER"],
};

/**
 * Signal family groups - which connector groups carry compatible signal types.
 * Used for warnings (not hard blocks) when connecting ports from the same
 * connector family but potentially incompatible signal domains.
 */
export const SIGNAL_FAMILIES: Record<string, string[]> = {
  VIDEO: ["BNC_COAX", "HDMI", "DVI", "DISPLAYPORT", "VGA", "SCART", "SMPTE", "RCA", "YC", "RF"],
  AUDIO: ["XLR", "JACK", "SPDIF", "TOSLINK", "SPEAKON", "RCA", "LOUDSPEAKER"],
  NETWORK: ["RJ45", "SFP", "QSFP", "MPO"],
  CONTROL: ["USB", "SERIAL", "MIDI", "GPI", "PS2", "FIREWIRE", "THUNDERBOLT", "PCIE", "SAS", "KVM", "PHOENIX", "CNA", "SUBD"],
  FIBER: ["FIBER_LC", "FIBER_SC", "FIBER_ST", "FIBER_MTRJ", "FIBER_E2000", "SFP", "QSFP", "MPO"],
  POWER: ["POWER_IEC", "POWER_CEE", "POWER_POWERCON", "POWER_WAGO", "POWER_GENERIC"],
  SYNC: ["BNC_COAX"],
};

function normalizeType(type: string): string {
  return type.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Returns true when the port type represents a locked (administratively disabled) port.
 * Locked ports cannot participate in any connection.
 */
export function isPortLocked(port: Port | null | undefined): boolean {
  if (!port?.type) return false;
  const t = normalizeType(String(port.type));
  return t === "LOCK" || t === "LOCKED";
}

/**
 * Determine which connector group a port type belongs to.
 * Returns the group key, or null if no match is found.
 */
export function getConnectorGroup(portType: string | null | undefined): string | null {
  if (!portType) return null;
  const normalized = normalizeType(portType);
  if (!normalized) return null;

  for (const [group, keywords] of Object.entries(CONNECTOR_GROUPS)) {
    for (const keyword of keywords) {
      const normKeyword = normalizeType(keyword);
      if (normalized === normKeyword || normalized.includes(normKeyword)) {
        return group;
      }
    }
  }
  return null;
}

/**
 * Get the signal family for a connector group.
 */
export function getSignalFamily(connectorGroup: string | null): string | null {
  if (!connectorGroup) return null;
  for (const [family, groups] of Object.entries(SIGNAL_FAMILIES)) {
    if (groups.includes(connectorGroup)) return family;
  }
  return null;
}

export type CompatibilityResult = {
  compatible: boolean;
  reason?: string;
  warning?: string;
};

/**
 * Check if two ports are physically compatible for connection.
 *
 * Returns:
 * - compatible: true if they CAN be connected
 * - reason: why they can't (if incompatible)
 * - warning: informational note (e.g., signal family mismatch within a shared connector)
 */
export function checkPortCompatibility(
  fromPort: Port | null | undefined,
  toPort: Port | null | undefined,
): CompatibilityResult {
  if (!fromPort || !toPort) {
    return { compatible: true }; // Can't validate without port info
  }

  // Rule 0: Locked ports cannot connect to anything
  if (isPortLocked(fromPort)) {
    return { compatible: false, reason: `Port "${fromPort.name}" is locked and cannot be connected.` };
  }
  if (isPortLocked(toPort)) {
    return { compatible: false, reason: `Port "${toPort.name}" is locked and cannot be connected.` };
  }

  // Rule 1: Direction check
  if (fromPort.direction === toPort.direction) {
    return {
      compatible: false,
      reason: `Both ports have direction "${fromPort.direction}". One must be OUT and the other IN.`,
    };
  }

  // If either port has no type info, allow (can't validate)
  if (!fromPort.type || !toPort.type) {
    return { compatible: true };
  }

  const fromGroup = getConnectorGroup(fromPort.type);
  const toGroup = getConnectorGroup(toPort.type);

  // If we can't determine the connector group for either port, allow
  if (!fromGroup || !toGroup) {
    return { compatible: true };
  }

  // Rule 2: Connector group must match
  if (fromGroup !== toGroup) {
    const fromFamily = getSignalFamily(fromGroup);
    const toFamily = getSignalFamily(toGroup);

    // Special case: some groups within the same signal family can cross-connect
    // via adapters, but we still warn
    if (fromFamily && fromFamily === toFamily) {
      return {
        compatible: false,
        reason: `Incompatible connector types: "${fromPort.type}" (${fromGroup}) cannot physically connect to "${toPort.type}" (${toGroup}). They carry ${fromFamily} signals but use different connectors.`,
      };
    }

    return {
      compatible: false,
      reason: `Incompatible port types: "${fromPort.type}" (${fromFamily || fromGroup}) cannot connect to "${toPort.type}" (${toFamily || toGroup}). Different physical connectors.`,
    };
  }

  // Rule 3: Signal family check (within same connector group)
  if (fromPort.family && toPort.family && fromPort.family !== toPort.family) {
    return {
      compatible: true,
      warning: `Ports share the same connector (${fromGroup}) but different signal families: "${fromPort.family}" vs "${toPort.family}".`,
    };
  }

  return { compatible: true };
}

/**
 * Get a human-readable description of a port's connector type.
 */
export function getPortConnectorDescription(port: Port | null | undefined): string {
  if (!port?.type) return "Unknown";
  const group = getConnectorGroup(port.type);
  if (!group) return port.type;
  const family = getSignalFamily(group);
  return family ? `${port.type} (${family})` : port.type;
}
