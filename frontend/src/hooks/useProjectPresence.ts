import { useEffect, useRef } from "react";
import { heartbeatPresence } from "../lib/projects";

type Options = {
  projectId: string | null;
  enabled: boolean;
  intervalMs?: number;
  onPresence?: (ids: string[]) => void;
};

export function useProjectPresence({
  projectId,
  enabled,
  intervalMs = 30000,
  onPresence,
}: Options) {
  const presenceRef = useRef(onPresence);
  const intervalRef = useRef(intervalMs);

  useEffect(() => {
    presenceRef.current = onPresence;
  }, [onPresence]);

  intervalRef.current = intervalMs;

  useEffect(() => {
    if (!enabled || !projectId) return;

    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState !== "visible") return;
      try {
        // Single POST call now returns presence list (optimized from 2 calls to 1)
        const list = await heartbeatPresence(projectId);
        if (!cancelled && presenceRef.current) {
          presenceRef.current(list.map((p) => p.userId));
        }
      } catch {
        /* swallow presence errors */
      }
    };

    const handle = window.setInterval(() => {
      void tick();
    }, intervalRef.current);
    // run once immediately for responsiveness
    void tick();

    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [enabled, projectId]);
}
