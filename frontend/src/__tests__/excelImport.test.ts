/**
 * Frontend unit tests for Excel import API functions.
 * Tests the API client functions in sotdb.ts.
 *
 * Requires vitest to be configured. Run with:
 *   npx vitest run src/__tests__/excelImport.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

describe("parseEquipmentExcel", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("should send file as FormData and return parsed result", async () => {
    const { parseEquipmentExcel } = await import("../lib/sotdb");
    const mockResult = {
      ok: true,
      total_rows: 2,
      products: [],
      errors: [],
      unique_manufacturers: [],
      unique_suppliers: [],
    };
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockResult),
    });

    const file = new File(["test"], "equipment.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const result = await parseEquipmentExcel(file);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    // Verify FormData was used (not JSON)
    const callArgs = mockFetch.mock.calls[0];
    expect(callArgs[1].body).toBeInstanceOf(FormData);
  });
});

describe("aiEnrichProducts", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("should send products as JSON and return enriched data", async () => {
    const { aiEnrichProducts } = await import("../lib/sotdb");
    const mockResult = { enriched: [{ ai_role: "camera" }], total: 1 };
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockResult),
    });

    const result = await aiEnrichProducts([
      { row_number: 1, manufacturer: "Sony", model_code: "HDC-3500" },
    ]);
    expect(result.enriched.length).toBe(1);
    expect(result.enriched[0].ai_role).toBe("camera");
  });
});

describe("commitImport", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("should send enriched products with site_id and return commit stats", async () => {
    const { commitImport } = await import("../lib/sotdb");
    const mockResult = {
      created: { manufacturers: 1, roles: 1, device_types: 2, devices: 0 },
      errors: [],
    };
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockResult),
    });

    const result = await commitImport([], null, false);
    expect(result.created).toBeDefined();
  });
});
