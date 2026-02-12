import { useEffect, useRef, useState } from "react";

type Mode = "studio" | "server";

interface ServerModeState {
  mode: Mode | null;
  isServer: boolean;
  isStudio: boolean;
  loading: boolean;
}

let cachedMode: Mode | null = null;

export function useServerMode(): ServerModeState {
  const [mode, setMode] = useState<Mode | null>(cachedMode);
  const [loading, setLoading] = useState(cachedMode === null);
  const fetched = useRef(cachedMode !== null);

  useEffect(() => {
    if (fetched.current) return;
    fetched.current = true;

    fetch("/api/mode")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { mode: Mode }) => {
        cachedMode = data.mode;
        sessionStorage.setItem("leonardo_mode", data.mode);
        setMode(data.mode);
      })
      .catch(() => {
        // Graceful degradation: default to studio
        cachedMode = "studio";
        setMode("studio");
      })
      .finally(() => setLoading(false));
  }, []);

  return {
    mode,
    isServer: mode === "server",
    isStudio: mode === "studio",
    loading,
  };
}
