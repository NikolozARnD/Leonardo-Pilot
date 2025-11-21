import React, { useState } from "react";
import {
  type CurrentUser,
  fetchCurrentUser,
  registerUser,
  setCurrentUser,
} from "./lib/auth";

type Props = {
  onLoggedIn: (user: CurrentUser) => void;
};

export default function LoginScreen({ onLoggedIn }: Props) {
  const [id, setId] = useState("admin");
  const [email, setEmail] = useState("admin@example.com");
  const [name, setName] = useState("Administrator");
  const [role, setRole] = useState<"engineer" | "guest">("engineer");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const payload = {
      id: (id || "").trim(),
      email: (email || "").trim(),
      name: name.trim() || undefined,
      role,
    };

    if (!payload.id || !payload.email) {
      setError("User ID and email are required");
      return;
    }

    const optimistic: CurrentUser = {
      id: payload.id,
      email: payload.email,
      name: payload.name,
      role,
      is_admin: false,
    };

    setLoading(true);
    setCurrentUser(optimistic);

    try {
      const me = await fetchCurrentUser();
      setCurrentUser(me);
      onLoggedIn(me);
      return;
    } catch (err: any) {
      if (err?.status !== 401) {
        setCurrentUser(null);
        setError(err?.message || "Sign-in failed");
        setLoading(false);
        return;
      }
    }

    try {
      const created = await registerUser(payload);
      setCurrentUser(created);
      onLoggedIn(created);
    } catch (err: any) {
      setCurrentUser(null);
      setError(err?.message || "Sign-up failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white px-4">
      <form
        onSubmit={handleSubmit}
        className="bg-slate-900 border border-slate-800 rounded-lg p-6 shadow-xl w-full max-w-md space-y-4"
      >
        <div>
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-sm text-slate-300">Enter a user identity to call the API.</p>
        </div>

        <label className="block text-sm">
          <span className="text-slate-300">User ID</span>
          <input
            className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2"
            value={id}
            onChange={(e) => setId(e.target.value)}
            required
          />
        </label>

        <label className="block text-sm">
          <span className="text-slate-300">Email</span>
          <input
            className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>

        <label className="block text-sm">
          <span className="text-slate-300">Name (optional)</span>
          <input
            className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Administrator"
          />
        </label>

        <label className="block text-sm">
          <span className="text-slate-300">Role</span>
          <select
            className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2"
            value={role}
            onChange={(e) => setRole(e.target.value as "engineer" | "guest")}
          >
            <option value="engineer">Engineer</option>
            <option value="guest">Guest</option>
          </select>
        </label>

        {error ? <div className="text-sm text-red-400">{error}</div> : null}

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded"
        >
          {loading ? "Working…" : "Continue"}
        </button>
      </form>
    </div>
  );
}
