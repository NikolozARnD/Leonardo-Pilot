import { useCallback, useEffect, useRef } from "react";

/**
 * Returns a function `isAlive()` that stays true until the component unmounts.
 * Example:
 *   const isAlive = useSafeAsync();
 *   useEffect(() => {
 *     (async () => {
 *       const res = await fetch(...);
 *       if (!isAlive()) return;
 *       setData(res);
 *     })();
 *   }, []);
 */
export function useSafeAsync() {
  const alive = useRef(true);
  useEffect(() => {
    return () => {
      alive.current = false;
    };
  }, []);

  // stable identity across renders
  return useCallback(() => alive.current, []);
}
