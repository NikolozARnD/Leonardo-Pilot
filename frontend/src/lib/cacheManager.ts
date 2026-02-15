/**
 * Smart Cache Manager for Leonardo
 *
 * Implements intelligent caching using IndexedDB for large/static data
 * and localStorage for smaller/session data.
 *
 * Cache TTLs:
 * - Device catalog: 7 days (rarely changes)
 * - Manufacturer list: 7 days
 * - Device types: 7 days (with invalidation on sync)
 * - Device specs: 7 days
 * - User preferences: persistent
 * - Canvas state: session only (memory)
 */

import { perfMonitor } from "./performanceMonitor";

// ============================================================================
// Types
// ============================================================================

export interface CacheEntry<T = unknown> {
  data: T;
  cachedAt: number;
  version: string;
  ttl: number;
}

export interface CacheConfig {
  ttl: number; // TTL in milliseconds
  version: string;
  storage: "indexeddb" | "localStorage" | "memory";
}

export type CacheKey =
  | "deviceCatalog"
  | "manufacturers"
  | "deviceTypes"
  | "deviceSpecs"
  | "roles"
  | "sites"
  | `locations:${string}`
  | `racks:${string}`
  | "userPreferences";

// ============================================================================
// Constants
// ============================================================================

const DB_NAME = "leonardo_cache";
const DB_VERSION = 1;
const STORE_NAME = "cache";

// TTLs in milliseconds
const TTL = {
  CATALOG: 7 * 24 * 60 * 60 * 1000,      // 7 days
  STATIC_DATA: 7 * 24 * 60 * 60 * 1000,  // 7 days
  METADATA: 30 * 24 * 60 * 60 * 1000,    // 30 days
  DYNAMIC: 5 * 60 * 1000,                 // 5 minutes (was 30 seconds)
  SESSION: 0,                             // No TTL (memory only)
};

// Default cache configurations
const CACHE_CONFIGS: Record<string, CacheConfig> = {
  deviceCatalog: { ttl: TTL.CATALOG, version: "1.0", storage: "indexeddb" },
  manufacturers: { ttl: TTL.STATIC_DATA, version: "1.0", storage: "indexeddb" },
  deviceTypes: { ttl: TTL.STATIC_DATA, version: "1.0", storage: "indexeddb" },
  deviceSpecs: { ttl: TTL.STATIC_DATA, version: "1.0", storage: "indexeddb" },
  roles: { ttl: TTL.STATIC_DATA, version: "1.0", storage: "localStorage" },
  sites: { ttl: TTL.DYNAMIC, version: "1.0", storage: "localStorage" },
  userPreferences: { ttl: TTL.METADATA, version: "1.0", storage: "localStorage" },
};

// ============================================================================
// IndexedDB Helper
// ============================================================================

let dbPromise: Promise<IDBDatabase> | null = null;

function getDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB not available"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error("[CacheManager] IndexedDB open error:", request.error);
      reject(request.error);
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
  });

  return dbPromise;
}

async function idbGet<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(key);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const result = request.result;
        if (result) {
          resolve({ ...result, data: result.data } as CacheEntry<T>);
        } else {
          resolve(null);
        }
      };
    });
  } catch (error) {
    console.warn("[CacheManager] IndexedDB get error:", error);
    return null;
  }
}

async function idbSet<T>(key: string, entry: CacheEntry<T>): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.put({ key, ...entry });

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  } catch (error) {
    console.warn("[CacheManager] IndexedDB set error:", error);
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.delete(key);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  } catch (error) {
    console.warn("[CacheManager] IndexedDB delete error:", error);
  }
}

async function idbClear(): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.clear();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  } catch (error) {
    console.warn("[CacheManager] IndexedDB clear error:", error);
  }
}

// ============================================================================
// Memory Cache
// ============================================================================

const memoryCache = new Map<string, CacheEntry<unknown>>();

// ============================================================================
// Cache Manager
// ============================================================================

export const cacheManager = {
  /**
   * Get a value from cache
   */
  async get<T>(key: CacheKey | string, projectId?: string): Promise<T | null> {
    const fullKey = projectId ? `${key}:${projectId}` : key;
    const config = CACHE_CONFIGS[key] || { ttl: TTL.DYNAMIC, version: "1.0", storage: "localStorage" };

    let entry: CacheEntry<T> | null = null;

    // Try memory first
    if (memoryCache.has(fullKey)) {
      entry = memoryCache.get(fullKey) as CacheEntry<T>;
    } else if (config.storage === "indexeddb") {
      entry = await idbGet<T>(fullKey);
    } else if (config.storage === "localStorage") {
      try {
        const raw = localStorage.getItem(`leonardo.cache.${fullKey}`);
        if (raw) {
          entry = JSON.parse(raw) as CacheEntry<T>;
        }
      } catch {
        // Ignore parse errors
      }
    }

    if (!entry) {
      perfMonitor.recordCacheMiss(fullKey);
      return null;
    }

    // Check version
    if (entry.version !== config.version) {
      console.debug(`[CacheManager] Version mismatch for ${fullKey}: ${entry.version} !== ${config.version}`);
      await this.delete(key, projectId);
      perfMonitor.recordCacheMiss(fullKey);
      return null;
    }

    // Check TTL
    if (config.ttl > 0 && Date.now() - entry.cachedAt > entry.ttl) {
      console.debug(`[CacheManager] TTL expired for ${fullKey}`);
      await this.delete(key, projectId);
      perfMonitor.recordCacheMiss(fullKey);
      return null;
    }

    perfMonitor.recordCacheHit(fullKey);
    return entry.data;
  },

  /**
   * Set a value in cache
   */
  async set<T>(key: CacheKey | string, data: T, projectId?: string, customTtl?: number): Promise<void> {
    const fullKey = projectId ? `${key}:${projectId}` : key;
    const config = CACHE_CONFIGS[key] || { ttl: TTL.DYNAMIC, version: "1.0", storage: "localStorage" };
    const ttl = customTtl ?? config.ttl;

    const entry: CacheEntry<T> = {
      data,
      cachedAt: Date.now(),
      version: config.version,
      ttl,
    };

    // Always cache in memory
    memoryCache.set(fullKey, entry as CacheEntry<unknown>);

    // Persist based on storage type
    if (config.storage === "indexeddb") {
      await idbSet(fullKey, entry);
    } else if (config.storage === "localStorage") {
      try {
        localStorage.setItem(`leonardo.cache.${fullKey}`, JSON.stringify(entry));
      } catch (error) {
        console.warn(`[CacheManager] localStorage set failed for ${fullKey}:`, error);
      }
    }

    console.debug(`[CacheManager] Cached ${fullKey} (TTL: ${ttl}ms)`);
  },

  /**
   * Delete a cache entry
   */
  async delete(key: CacheKey | string, projectId?: string): Promise<void> {
    const fullKey = projectId ? `${key}:${projectId}` : key;
    const config = CACHE_CONFIGS[key] || { storage: "localStorage" };

    memoryCache.delete(fullKey);

    if (config.storage === "indexeddb") {
      await idbDelete(fullKey);
    } else if (config.storage === "localStorage") {
      try {
        localStorage.removeItem(`leonardo.cache.${fullKey}`);
      } catch {
        // Ignore
      }
    }

    console.debug(`[CacheManager] Deleted ${fullKey}`);
  },

  /**
   * Clear all cache entries
   */
  async clear(): Promise<void> {
    memoryCache.clear();
    await idbClear();

    // Clear localStorage cache entries
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("leonardo.cache.")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Ignore
    }

    console.info("[CacheManager] All cache cleared");
  },

  /**
   * Invalidate cache by pattern (e.g., "deviceTypes" invalidates all device type caches)
   */
  async invalidateByPattern(pattern: string, projectId?: string): Promise<void> {
    const keysToDelete = new Set<string>();

    // Memory cache
    for (const key of memoryCache.keys()) {
      if (key.includes(pattern) && (!projectId || key.includes(projectId))) {
        keysToDelete.add(key);
      }
    }

    // Also scan localStorage for matching keys (entries may exist there
    // but not in memoryCache, e.g. after a page refresh)
    try {
      const prefix = "leonardo.cache.";
      for (let i = 0; i < localStorage.length; i++) {
        const lsKey = localStorage.key(i);
        if (lsKey && lsKey.startsWith(prefix)) {
          const cacheKey = lsKey.slice(prefix.length);
          if (cacheKey.includes(pattern) && (!projectId || cacheKey.includes(projectId))) {
            keysToDelete.add(cacheKey);
          }
        }
      }
    } catch {
      // Ignore localStorage access errors
    }

    // Delete all matching keys
    for (const key of keysToDelete) {
      memoryCache.delete(key);
      await idbDelete(key);
      try {
        localStorage.removeItem(`leonardo.cache.${key}`);
      } catch {
        // Ignore
      }
    }

    console.debug(`[CacheManager] Invalidated ${keysToDelete.size} entries matching "${pattern}"`);
  },

  /**
   * Get cache statistics
   */
  async getStats(): Promise<{
    memoryEntries: number;
    indexedDBEntries: number;
    localStorageEntries: number;
    totalSizeEstimate: number;
  }> {
    let indexedDBEntries = 0;
    let localStorageEntries = 0;
    let totalSizeEstimate = 0;

    // Count IndexedDB entries
    try {
      const db = await getDB();
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const countRequest = store.count();
      indexedDBEntries = await new Promise<number>((resolve) => {
        countRequest.onsuccess = () => resolve(countRequest.result);
        countRequest.onerror = () => resolve(0);
      });
    } catch {
      // Ignore
    }

    // Count localStorage entries
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("leonardo.cache.")) {
          localStorageEntries++;
          const value = localStorage.getItem(key);
          if (value) {
            totalSizeEstimate += value.length;
          }
        }
      }
    } catch {
      // Ignore
    }

    // Memory cache size estimate
    for (const entry of memoryCache.values()) {
      try {
        totalSizeEstimate += JSON.stringify(entry).length;
      } catch {
        // Ignore
      }
    }

    return {
      memoryEntries: memoryCache.size,
      indexedDBEntries,
      localStorageEntries,
      totalSizeEstimate,
    };
  },

  /**
   * Preload commonly used cache entries
   */
  async preload(projectId: string | null): Promise<void> {
    console.debug("[CacheManager] Preloading cache...");

    // Load from IndexedDB to memory
    const keysToPreload = ["deviceCatalog", "manufacturers", "deviceTypes"];

    for (const key of keysToPreload) {
      const fullKey = projectId ? `${key}:${projectId}` : key;
      if (!memoryCache.has(fullKey)) {
        const entry = await idbGet(fullKey);
        if (entry) {
          memoryCache.set(fullKey, entry);
        }
      }
    }
  },

  /**
   * Get TTL constant for external use
   */
  TTL,
};

// ============================================================================
// Auto-cleanup on page unload
// ============================================================================

if (typeof window !== "undefined") {
  // Clear memory cache on unload to prevent memory leaks
  window.addEventListener("unload", () => {
    memoryCache.clear();
  });

  // Expose to window for debugging
  (window as any).leonardoCache = cacheManager;
}
