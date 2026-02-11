import React, { useEffect, useState } from "react";
import { fetchMcpHealth, fetchMcpTools } from "../lib/api";

export default function McpHealth() {
  const [health, setHealth] = useState<any>(null);
  const [tools, setTools] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function load(isAlive: () => boolean) {
    setLoading(true);
    setErr(null);
    try {
      const h = await fetchMcpHealth();
      if (!isAlive()) return;
      setHealth(h);
      try {
        const t = await fetchMcpTools();
        if (!isAlive()) return;
        const names = (t?.tools || []).map((x: any) => x?.name).filter(Boolean);
        setTools(names);
      } catch { /* fine */ }
    } catch (e: any) {
      if (isAlive()) setErr(e?.message || String(e));
    } finally {
      if (isAlive()) setLoading(false);
    }
  }

  useEffect(() => {
    let alive = true;
    load(() => alive);
    return () => { alive = false; };
  }, []);

  return (
    <div style={{ border: "1px solid #334155", background: "#0b1220", color: "#e5e7eb",
                  borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <strong>MCP NetBox</strong>
        {loading ? <span>⏳</span> : health?.ok ? <span>🟢</span> : <span>🔴</span>}
        <button onClick={() => load(() => true)} style={{ marginLeft: "auto" }}>Refresh</button>
      </div>
      {err && <div style={{ color: "#fca5a5", marginTop: 8 }}>Error: {err}</div>}

      {health && (
        <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.4 }}>
          <div>Server: {health.server?.name} v{health.server?.version}</div>
          <div>NetBox URL: {health.server?.netbox_base_url}</div>
          <div>Tools: {health.tools_count}</div>
          {health.sample?.length ? (
            <div style={{ marginTop: 6 }}>
              Sample: {health.sample.join(", ")}
            </div>
          ) : null}
          {tools.length ? (
            <details style={{ marginTop: 6 }}>
              <summary>All tools</summary>
              <ul style={{ marginTop: 6 }}>
                {tools.map(n => <li key={n}>{n}</li>)}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </div>
  );
}
