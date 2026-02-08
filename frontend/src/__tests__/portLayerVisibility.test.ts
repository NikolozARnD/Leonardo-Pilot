/**
 * Unit tests for port-to-layer visibility logic.
 *
 * Tests the isFamilyInLayer function from editor.ts and
 * the extra-visible-layers filtering used in Canvas.tsx.
 *
 * Run with:
 *   npx vitest run src/__tests__/portLayerVisibility.test.ts
 */
import { describe, it, expect } from "vitest";
import { isFamilyInLayer } from "../lib/editor";
import type { LayerId } from "../state/editorSlice";
import type { Port } from "../lib/editor";

describe("isFamilyInLayer", () => {
  it("shows SDI ports on video layer", () => {
    expect(isFamilyInLayer("SDI", "video")).toBe(true);
  });

  it("shows BNC ports on video layer", () => {
    expect(isFamilyInLayer("BNC", "video")).toBe(true);
  });

  it("shows HDMI ports on video layer", () => {
    expect(isFamilyInLayer("HDMI", "video")).toBe(true);
  });

  it("hides Ethernet ports on video layer", () => {
    expect(isFamilyInLayer("ETHERNET", "video")).toBe(false);
  });

  it("hides SDI ports on network layer", () => {
    expect(isFamilyInLayer("SDI", "network")).toBe(false);
  });

  it("shows Ethernet ports on network layer", () => {
    expect(isFamilyInLayer("ETHERNET", "network")).toBe(true);
  });

  it("shows ETH ports on network layer", () => {
    expect(isFamilyInLayer("ETH", "network")).toBe(true);
  });

  it("shows AES ports on audio layer", () => {
    expect(isFamilyInLayer("AES", "audio")).toBe(true);
  });

  it("shows MADI ports on audio layer", () => {
    expect(isFamilyInLayer("MADI", "audio")).toBe(true);
  });

  it("hides audio ports on video layer", () => {
    expect(isFamilyInLayer("AES", "video")).toBe(false);
  });

  it("shows FIBER on fiber layer", () => {
    expect(isFamilyInLayer("FIBER", "fiber")).toBe(true);
  });

  it("shows FIBRE on fiber layer", () => {
    expect(isFamilyInLayer("FIBRE", "fiber")).toBe(true);
  });

  it("shows POWER on power layer", () => {
    expect(isFamilyInLayer("POWER", "power")).toBe(true);
  });

  it("shows SYNC on sync layer", () => {
    expect(isFamilyInLayer("SYNC", "sync")).toBe(true);
  });

  it("shows GENLOCK on sync layer", () => {
    expect(isFamilyInLayer("GENLOCK", "sync")).toBe(true);
  });

  it("shows IP on ip layer", () => {
    expect(isFamilyInLayer("IP", "ip")).toBe(true);
  });

  it("shows CONTROL on control layer", () => {
    expect(isFamilyInLayer("CONTROL", "control")).toBe(true);
  });

  it("shows GPI on control layer", () => {
    expect(isFamilyInLayer("GPI", "control")).toBe(true);
  });

  it("shows RS422 on control layer", () => {
    expect(isFamilyInLayer("RS422", "control")).toBe(true);
  });

  it("shows MONITOR on monitoring layer", () => {
    expect(isFamilyInLayer("MONITOR", "monitoring")).toBe(true);
  });

  it("shows null family on all layers (generic)", () => {
    expect(isFamilyInLayer(null, "video")).toBe(true);
    expect(isFamilyInLayer(null, "audio")).toBe(true);
    expect(isFamilyInLayer(null, "network")).toBe(true);
    expect(isFamilyInLayer(null, "control")).toBe(true);
  });

  it("shows undefined family on all layers (generic)", () => {
    expect(isFamilyInLayer(undefined, "video")).toBe(true);
    expect(isFamilyInLayer(undefined, "network")).toBe(true);
  });

  it("shows unrecognized family on all layers (generic fallback)", () => {
    expect(isFamilyInLayer("FOOBAR", "video")).toBe(true);
    expect(isFamilyInLayer("FOOBAR", "network")).toBe(true);
    expect(isFamilyInLayer("FOOBAR", "audio")).toBe(true);
  });

  it("always shows ROUTE family on every layer", () => {
    expect(isFamilyInLayer("ROUTE", "video")).toBe(true);
    expect(isFamilyInLayer("ROUTE", "audio")).toBe(true);
    expect(isFamilyInLayer("ROUTE", "network")).toBe(true);
  });

  it("always shows RIVER family on every layer", () => {
    expect(isFamilyInLayer("RIVER", "video")).toBe(true);
    expect(isFamilyInLayer("RIVER", "audio")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isFamilyInLayer("sdi", "video")).toBe(true);
    expect(isFamilyInLayer("ethernet", "network")).toBe(true);
    expect(isFamilyInLayer("Aes", "audio")).toBe(true);
  });
});

describe("extra visible layers filtering", () => {
  /**
   * Simulates the port filtering logic from Canvas.tsx visiblePortsByDevice.
   * This is the same logic used in production.
   */
  function filterVisiblePorts(
    ports: Port[],
    activeLayer: LayerId,
    extraVisibleLayers?: Set<LayerId>
  ): Port[] {
    return ports.filter((p) => {
      const family = p.family || p.type || p.name;
      if (isFamilyInLayer(family, activeLayer)) return true;
      if (extraVisibleLayers && extraVisibleLayers.size > 0) {
        for (const layer of extraVisibleLayers) {
          if (isFamilyInLayer(family, layer)) return true;
        }
      }
      return false;
    });
  }

  function makePort(overrides: Partial<Port> & { name: string }): Port {
    return {
      id: overrides.id || `port_${overrides.name}`,
      name: overrides.name,
      type: overrides.type || "GEN",
      direction: overrides.direction || "IN",
      family: overrides.family ?? null,
    };
  }

  const sdiPort = makePort({ name: "SDI Out 1", family: "SDI", direction: "OUT" });
  const ethPort = makePort({ name: "Ethernet", family: "ETHERNET", direction: "IN" });
  const aesPort = makePort({ name: "AES Out", family: "AES", direction: "OUT" });
  const fiberPort = makePort({ name: "Fiber 1", family: "FIBER", direction: "IN" });
  const powerPort = makePort({ name: "Power In", family: "POWER", direction: "IN" });

  const allPorts = [sdiPort, ethPort, aesPort, fiberPort, powerPort];

  it("on video canvas, only shows video ports by default", () => {
    const visible = filterVisiblePorts(allPorts, "video");
    expect(visible).toEqual([sdiPort]);
  });

  it("on video canvas with network extra layer, shows video + network ports", () => {
    const visible = filterVisiblePorts(allPorts, "video", new Set(["network"] as LayerId[]));
    expect(visible).toEqual([sdiPort, ethPort]);
  });

  it("on video canvas with audio extra layer, shows video + audio ports", () => {
    const visible = filterVisiblePorts(allPorts, "video", new Set(["audio"] as LayerId[]));
    expect(visible).toEqual([sdiPort, aesPort]);
  });

  it("on video canvas with multiple extra layers, shows combined ports", () => {
    const extras = new Set(["network", "audio", "fiber"] as LayerId[]);
    const visible = filterVisiblePorts(allPorts, "video", extras);
    expect(visible).toEqual([sdiPort, ethPort, aesPort, fiberPort]);
  });

  it("on video canvas with all extra layers, shows all ports", () => {
    const allLayers = new Set([
      "audio", "network", "fiber", "power", "sync", "ip", "control", "monitoring",
    ] as LayerId[]);
    const visible = filterVisiblePorts(allPorts, "video", allLayers);
    expect(visible).toEqual(allPorts);
  });

  it("on network canvas, only shows network ports by default", () => {
    const visible = filterVisiblePorts(allPorts, "network");
    expect(visible).toEqual([ethPort]);
  });

  it("on network canvas with video extra, shows network + video ports", () => {
    const visible = filterVisiblePorts(allPorts, "network", new Set(["video"] as LayerId[]));
    expect(visible).toEqual([sdiPort, ethPort]);
  });

  it("empty extraVisibleLayers has no effect", () => {
    const visible = filterVisiblePorts(allPorts, "video", new Set());
    expect(visible).toEqual([sdiPort]);
  });

  it("ports with null family are always visible regardless of extra layers", () => {
    const genericPort = makePort({ name: "Generic", family: null });
    const ports = [sdiPort, ethPort, genericPort];
    const visible = filterVisiblePorts(ports, "video");
    expect(visible).toEqual([sdiPort, genericPort]);
  });
});
