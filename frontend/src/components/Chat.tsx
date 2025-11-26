import React, { useMemo, useState } from "react";
import { generate } from "../lib/api";
import type { AuthUser } from "./lib/auth";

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

type ChatProps = {
  currentUser?: AuthUser | null;
};

export default function Chat({ currentUser }: ChatProps) {
  const [input, setInput] = useState("");
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [rawOutput, setRawOutput] = useState<string | null>(null);
  const [showRawOutput, setShowRawOutput] = useState(false);

  const isAdmin = useMemo(
    () => Boolean(currentUser?.is_admin || currentUser?.role === "admin"),
    [currentUser]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isWorking) return;

    setError(null);
    setLastPrompt(trimmed);
    setStatus("Working…");
    setIsWorking(true);
    setShowRawOutput(false);

    try {
      const data = await generate(trimmed);
      console.log("AI response", data);
      setRawOutput(data.rawModelOutput ?? null);
      setStatus("Done");
    } catch (err) {
      console.error("AI generate failed", err);
      const msg = err instanceof Error ? err.message : String(err);
      setError(friendlyErrorMessage(msg));
      setStatus("Error");
      setRawOutput(null);
    } finally {
      setIsWorking(false);
    }
  }

  const buttonDisabled = isWorking || !input.trim();
  const canToggleRawOutput = Boolean(rawOutput && (!currentUser || isAdmin));

  return (
    <div className="border-t border-slate-800 bg-slate-950 px-4 py-3 text-slate-100">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-slate-100">AI Assistant</div>
        {canToggleRawOutput && (
          <button
            type="button"
            onClick={() => setShowRawOutput((prev) => !prev)}
            className="rounded-md border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-100 transition hover:border-slate-500 hover:text-white"
          >
            {showRawOutput ? "Hide model output" : "Show model output"}
          </button>
        )}
      </div>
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

      {showRawOutput && rawOutput && (
        <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-100">
          {rawOutput}
        </pre>
      )}
    </div>
  );
}
