import { useEffect, useRef } from "react";
import { fetchPresence, heartbeatPresence } from "../lib/projects";

type Options = {
  projectId: string | null;
  enabled: boolean;
  intervalMs?: number;
  onPresence?: (ids: string[]) => void;
  onProjectRefresh?: () => Promise<void> | void;
  projectRefreshIntervalMs?: number;
  userId?: string | null | undefined;
};

export function useProjectPresence({
  projectId,
  enabled,
  intervalMs = 4500,
  onPresence,
  onProjectRefresh,
  projectRefreshIntervalMs = 15000,
  userId,
}: Options) {
  const presenceRef = useRef(onPresence);
  const refreshRef = useRef(onProjectRefresh);
  const lastRefreshRef = useRef(0);
  const projectRef = useRef(projectId);

  useEffect(() => {
    presenceRef.current = onPresence;
  }, [onPresence]);

  useEffect(() => {
    refreshRef.current = onProjectRefresh;
  }, [onProjectRefresh]);

  useEffect(() => {
    projectRef.current = projectId;
  }, [projectId]);

  useEffect(() => {
    if (!enabled || !projectId) return;

    let cancelled = false;
    const tick = async () => {
      if (cancelled || !projectRef.current) return;
      try {
        await heartbeatPresence(projectRef.current);
        const list = await fetchPresence(projectRef.current);
        if (!cancelled && presenceRef.current) {
          presenceRef.current(list.map((p) => p.userId));
        }
      } catch {
        /* swallow presence errors */
      }

      if (cancelled || !refreshRef.current) return;
      const now = Date.now();
      if (now - lastRefreshRef.current >= projectRefreshIntervalMs) {
        lastRefreshRef.current = now;
        await refreshRef.current();
      }
    };

    const handle = window.setInterval(tick, intervalMs);
    // run once immediately for responsiveness
    void tick();

    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [enabled, intervalMs, projectId, projectRefreshIntervalMs, userId]);
}
