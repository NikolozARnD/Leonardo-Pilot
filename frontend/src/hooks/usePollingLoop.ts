import { useEffect, useRef } from "react";

type UsePollingLoopOptions = {
  enabled: boolean;
  intervalMs: number;
  callback: (shouldContinue: () => boolean) => void | Promise<void>;
  immediate?: boolean;
};

/**
 * Runs a single polling loop for a concern and guarantees cleanup on unmount.
 */
export function usePollingLoop({
  enabled,
  intervalMs,
  callback,
  immediate = true,
}: UsePollingLoopOptions) {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    const shouldContinue = () => !cancelled;

    const tick = () => {
      const result = callbackRef.current(shouldContinue);
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>);
      }
    };

    if (immediate) tick();
    const handle = window.setInterval(tick, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [enabled, immediate, intervalMs]);
}
