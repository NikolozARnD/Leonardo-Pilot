import React, { useState } from "react";
import { generate } from "../lib/api";

type Props = {
  onApplyGraph: (graph: any) => void;
};

export default function Chat({ onApplyGraph }: Props) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uiMessage, setUiMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;
    setLoading(true);
    setError(null);
    setUiMessage(null);
    try {
      const res: any = await generate(input.trim());
      setUiMessage(res.uiMessage || null);
      if (res.ok && res.graph) {
        onApplyGraph(res.graph);
      } else if (res.errors?.length) {
        setError(res.errors.map((e: any) => e.message).join("; "));
      } else {
        setError("Generation failed. See console for details.");
        console.warn("Unexpected /generate response", res);
      }
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ borderTop: "1px solid #1f2937", padding: 8, background: "#020617", color: "#e5e7eb" }}>
      <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='e.g. "add 3 cameras and connect them to the router"'
          style={{
            flex: 1,
            padding: "6px 8px",
            borderRadius: 6,
            border: "1px solid #334155",
            background: "#020617",
            color: "#e5e7eb",
          }}
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          style={{
            padding: "6px 12px",
            borderRadius: 6,
            border: "1px solid #0ea5e9",
            background: loading ? "#075985" : "#0ea5e9",
            color: "#0b1120",
            fontWeight: 600,
            cursor: loading ? "default" : "pointer",
          }}
        >
          {loading ? "Working…" : "Ask AI"}
        </button>
      </form>
      {uiMessage && (
        <div style={{ marginTop: 4, fontSize: 12, opacity: 0.8 }}>
          {uiMessage}
        </div>
      )}
      {error && (
        <div style={{ marginTop: 4, fontSize: 12, color: "#fca5a5" }}>
          {error}
        </div>
      )}
    </div>
  );
}
