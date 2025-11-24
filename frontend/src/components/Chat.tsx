import React, { useState } from "react";
import { generate } from "../lib/api";

function friendlyErrorMessage(msg: string): string {
  if (msg.includes("504") || msg.toLowerCase().includes("gateway time-out")) {
    return "Backend timed out while talking to the AI model. It might still be loading or is too slow. Please try again in a bit.";
  }

  const withoutHtml = msg.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!withoutHtml) return "AI request failed. See console for details.";

  const firstLine = withoutHtml.split(/\r?\n/)[0]?.trim() || withoutHtml;
  if (!firstLine) return "AI request failed. See console for details.";

  return firstLine.length > 200 ? `${firstLine.slice(0, 200).trim()}…` : firstLine;
}

export default function Chat() {
  const [input, setInput] = useState("");
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isWorking) return;

    setError(null);
    setLastPrompt(trimmed);
    setStatus("Working…");
    setIsWorking(true);

    try {
      const data = await generate(trimmed);
      console.log("AI response", data);
      setStatus("Done");
    } catch (err) {
      console.error("AI generate failed", err);
      const msg = err instanceof Error ? err.message : String(err);
      setError(friendlyErrorMessage(msg));
      setStatus("Error");
    } finally {
      setIsWorking(false);
    }
  }

  const buttonDisabled = isWorking || !input.trim();

  return (
    <div className="border-t border-slate-800 bg-slate-950 px-4 py-3 text-slate-100">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Ask AI to modify the canvas, e.g. "add 3 cameras"'
          className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-600"
        />
        <button
          type="submit"
          disabled={buttonDisabled}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-slate-50 transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isWorking ? "Working…" : "Ask AI"}
        </button>
      </form>

      {lastPrompt && status && (
        <div className="mt-2 text-xs text-slate-400">
          AI: '{lastPrompt}' — {status}
        </div>
      )}

      {error && (
        <div className="mt-1 text-xs text-red-400">
          {error}
        </div>
      )}
    </div>
  );
}
