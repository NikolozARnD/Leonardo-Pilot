/**
 * Performance Monitor for Leonardo
 *
 * Tracks API fetch sizes, durations, and cache hit rates.
 * Outputs to console in development mode.
 *
 * Usage:
 *   import { perfMonitor } from './performanceMonitor';
 *
 *   // Track a fetch
 *   const result = await perfMonitor.trackFetch('catalog', async () => {
 *     return fetch('/api/catalog').then(r => r.json());
 *   });
 *
 *   // Log summary
 *   perfMonitor.logSummary();
 */

// ============================================================================
// Types
// ============================================================================

export interface FetchMetric {
  endpoint: string;
  size: number;
  duration: number;
  cached: boolean;
  timestamp: number;
}

export interface CacheMetric {
  key: string;
  hits: number;
  misses: number;
  lastHit?: number;
  lastMiss?: number;
}

export interface PerformanceSummary {
  totalFetches: number;
  totalBytes: number;
  totalDuration: number;
  averageSize: number;
  averageDuration: number;
  largestFetch: FetchMetric | null;
  slowestFetch: FetchMetric | null;
  cacheHitRate: number;
  byEndpoint: Record<string, {
    count: number;
    totalSize: number;
    totalDuration: number;
    avgSize: number;
    avgDuration: number;
    cached: number;
  }>;
}

// ============================================================================
// Constants
// ============================================================================

const DEV_MODE = typeof process !== "undefined" && process.env?.NODE_ENV !== "production";
const MAX_METRICS_HISTORY = 100;
const LARGE_PAYLOAD_THRESHOLD = 1024 * 1024; // 1MB warning threshold
const SLOW_FETCH_THRESHOLD = 2000; // 2s warning threshold

// ============================================================================
// State
// ============================================================================

const fetchMetrics: FetchMetric[] = [];
const cacheMetrics: Map<string, CacheMetric> = new Map();
let enabled = DEV_MODE;

// ============================================================================
// Helpers
// ============================================================================

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function getPayloadSize(data: unknown): number {
  try {
    return new Blob([JSON.stringify(data)]).size;
  } catch {
    return 0;
  }
}

function trimMetrics(): void {
  while (fetchMetrics.length > MAX_METRICS_HISTORY) {
    fetchMetrics.shift();
  }
}

// ============================================================================
// Core API
// ============================================================================

export const perfMonitor = {
  /**
   * Enable or disable performance monitoring
   */
  setEnabled(value: boolean): void {
    enabled = value;
    if (value) {
      console.info("[LEONARDO PERF] Performance monitoring enabled");
    }
  },

  /**
   * Track a fetch operation
   */
  async trackFetch<T>(
    endpoint: string,
    fetchFn: () => Promise<T>,
    options?: { cached?: boolean }
  ): Promise<T> {
    if (!enabled) {
      return fetchFn();
    }

    const startTime = performance.now();
    let result: T;
    let size = 0;

    try {
      result = await fetchFn();
      size = getPayloadSize(result);
    } catch (error) {
      const duration = performance.now() - startTime;
      console.error(`[LEONARDO PERF] ${endpoint}: FAILED (${formatDuration(duration)})`);
      throw error;
    }

    const duration = performance.now() - startTime;
    const cached = options?.cached ?? false;

    const metric: FetchMetric = {
      endpoint,
      size,
      duration,
      cached,
      timestamp: Date.now(),
    };

    fetchMetrics.push(metric);
    trimMetrics();

    // Log individual fetch
    const status = cached ? "CACHED" : "FRESH";
    const sizeStr = formatBytes(size);
    const durationStr = formatDuration(duration);

    console.info(`[LEONARDO PERF] ${endpoint}: ${sizeStr} (${durationStr}) - ${status}`);

    // Warnings for large/slow fetches
    if (size > LARGE_PAYLOAD_THRESHOLD) {
      console.warn(`[LEONARDO PERF] WARNING: Large payload from ${endpoint}: ${sizeStr}`);
    }
    if (duration > SLOW_FETCH_THRESHOLD && !cached) {
      console.warn(`[LEONARDO PERF] WARNING: Slow fetch from ${endpoint}: ${durationStr}`);
    }

    return result;
  },

  /**
   * Record a cache hit
   */
  recordCacheHit(key: string): void {
    if (!enabled) return;

    const existing = cacheMetrics.get(key) || { key, hits: 0, misses: 0 };
    existing.hits++;
    existing.lastHit = Date.now();
    cacheMetrics.set(key, existing);
  },

  /**
   * Record a cache miss
   */
  recordCacheMiss(key: string): void {
    if (!enabled) return;

    const existing = cacheMetrics.get(key) || { key, hits: 0, misses: 0 };
    existing.misses++;
    existing.lastMiss = Date.now();
    cacheMetrics.set(key, existing);
  },

  /**
   * Get performance summary
   */
  getSummary(): PerformanceSummary {
    const byEndpoint: PerformanceSummary["byEndpoint"] = {};
    let totalBytes = 0;
    let totalDuration = 0;
    let cachedCount = 0;
    let largestFetch: FetchMetric | null = null;
    let slowestFetch: FetchMetric | null = null;

    for (const metric of fetchMetrics) {
      totalBytes += metric.size;
      totalDuration += metric.duration;
      if (metric.cached) cachedCount++;

      if (!largestFetch || metric.size > largestFetch.size) {
        largestFetch = metric;
      }
      if (!slowestFetch || metric.duration > slowestFetch.duration) {
        slowestFetch = metric;
      }

      if (!byEndpoint[metric.endpoint]) {
        byEndpoint[metric.endpoint] = {
          count: 0,
          totalSize: 0,
          totalDuration: 0,
          avgSize: 0,
          avgDuration: 0,
          cached: 0,
        };
      }
      const entry = byEndpoint[metric.endpoint];
      entry.count++;
      entry.totalSize += metric.size;
      entry.totalDuration += metric.duration;
      if (metric.cached) entry.cached++;
    }

    // Calculate averages
    for (const entry of Object.values(byEndpoint)) {
      entry.avgSize = entry.count > 0 ? entry.totalSize / entry.count : 0;
      entry.avgDuration = entry.count > 0 ? entry.totalDuration / entry.count : 0;
    }

    // Cache hit rate from cache metrics
    let totalHits = 0;
    let totalMisses = 0;
    for (const metric of cacheMetrics.values()) {
      totalHits += metric.hits;
      totalMisses += metric.misses;
    }
    const cacheHitRate = (totalHits + totalMisses) > 0
      ? totalHits / (totalHits + totalMisses)
      : 0;

    return {
      totalFetches: fetchMetrics.length,
      totalBytes,
      totalDuration,
      averageSize: fetchMetrics.length > 0 ? totalBytes / fetchMetrics.length : 0,
      averageDuration: fetchMetrics.length > 0 ? totalDuration / fetchMetrics.length : 0,
      largestFetch,
      slowestFetch,
      cacheHitRate,
      byEndpoint,
    };
  },

  /**
   * Log summary to console
   */
  logSummary(): void {
    const summary = this.getSummary();

    console.info("\n[LEONARDO PERF] ========== Performance Summary ==========");
    console.info(`Total Fetches: ${summary.totalFetches}`);
    console.info(`Total Data: ${formatBytes(summary.totalBytes)}`);
    console.info(`Total Time: ${formatDuration(summary.totalDuration)}`);
    console.info(`Avg Size: ${formatBytes(summary.averageSize)}`);
    console.info(`Avg Duration: ${formatDuration(summary.averageDuration)}`);
    console.info(`Cache Hit Rate: ${(summary.cacheHitRate * 100).toFixed(1)}%`);

    if (summary.largestFetch) {
      console.info(`Largest: ${summary.largestFetch.endpoint} (${formatBytes(summary.largestFetch.size)})`);
    }
    if (summary.slowestFetch) {
      console.info(`Slowest: ${summary.slowestFetch.endpoint} (${formatDuration(summary.slowestFetch.duration)})`);
    }

    console.info("\n[LEONARDO PERF] By Endpoint:");
    console.table(
      Object.entries(summary.byEndpoint).map(([endpoint, data]) => ({
        Endpoint: endpoint,
        Count: data.count,
        "Total Size": formatBytes(data.totalSize),
        "Avg Size": formatBytes(data.avgSize),
        "Avg Duration": formatDuration(data.avgDuration),
        Cached: `${data.cached}/${data.count}`,
      }))
    );
    console.info("[LEONARDO PERF] ===========================================\n");
  },

  /**
   * Log warning if total payload exceeds threshold
   */
  warnIfLargeTotal(thresholdBytes: number = 1024 * 1024): void {
    const summary = this.getSummary();
    if (summary.totalBytes > thresholdBytes) {
      console.warn(
        `[LEONARDO PERF] WARNING: Total data loaded exceeds ${formatBytes(thresholdBytes)}: ` +
        `${formatBytes(summary.totalBytes)} across ${summary.totalFetches} fetches`
      );
    }
  },

  /**
   * Get localStorage usage info
   */
  getStorageUsage(): { used: number; available: number; items: { key: string; size: number }[] } {
    const items: { key: string; size: number }[] = [];
    let totalUsed = 0;

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key) {
          const value = localStorage.getItem(key) || "";
          const size = new Blob([key + value]).size;
          items.push({ key, size });
          totalUsed += size;
        }
      }
    } catch {
      // localStorage not available
    }

    // Sort by size descending
    items.sort((a, b) => b.size - a.size);

    // Estimate available (usually 5-10MB depending on browser)
    const estimatedLimit = 5 * 1024 * 1024; // 5MB conservative estimate

    return {
      used: totalUsed,
      available: Math.max(0, estimatedLimit - totalUsed),
      items,
    };
  },

  /**
   * Log localStorage usage
   */
  logStorageUsage(): void {
    const usage = this.getStorageUsage();

    console.info("\n[LEONARDO PERF] ========== Storage Usage ==========");
    console.info(`Total Used: ${formatBytes(usage.used)}`);
    console.info(`Est. Available: ${formatBytes(usage.available)}`);
    console.info("\nTop 10 largest items:");
    console.table(
      usage.items.slice(0, 10).map((item) => ({
        Key: item.key.length > 50 ? item.key.slice(0, 47) + "..." : item.key,
        Size: formatBytes(item.size),
      }))
    );
    console.info("[LEONARDO PERF] ====================================\n");
  },

  /**
   * Clear all metrics
   */
  clear(): void {
    fetchMetrics.length = 0;
    cacheMetrics.clear();
    console.info("[LEONARDO PERF] Metrics cleared");
  },
};

// ============================================================================
// Auto-log on page load (dev mode only)
// ============================================================================

if (DEV_MODE && typeof window !== "undefined") {
  // Log summary after initial load
  window.addEventListener("load", () => {
    setTimeout(() => {
      if (fetchMetrics.length > 0) {
        perfMonitor.logSummary();
        perfMonitor.warnIfLargeTotal();
      }
    }, 3000); // Wait for async loads to complete
  });

  // Expose to window for debugging
  (window as any).leonardoPerf = perfMonitor;
}
