import React, { useState } from "react";
import {
  type CurrentUser,
  registerUser,
  setCurrentUser,
  loginUser,
} from "./lib/auth";

type Props = {
  onLoggedIn: (user: CurrentUser) => void;
};

export default function LoginScreen({ onLoggedIn }: Props) {
  const [id, setId] = useState("admin");
  const [email, setEmail] = useState("admin@example.com");
  const [name, setName] = useState("Administrator");
  const [role, setRole] = useState<"engineer" | "guest">("engineer");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"sign-in" | "sign-up" | null>(null);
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
      password: password,
    };

    if (!payload.id || !payload.email || !payload.password) {
      setError("Username, email, and password are required");
      return;
    }

    setLoading(true);
    setCurrentUser(null);
    setMode(null);

    try {
      const me = await loginUser({
        idOrEmail: payload.id || payload.email,
        password: payload.password,
      });
      setCurrentUser(me);
      setMode("sign-in");
      onLoggedIn(me);
      return;
    } catch (err: any) {
      if (err?.status && err.status !== 404) {
        if (err.status === 401) {
          setError("Incorrect password");
        } else {
          setError(err?.message || "Sign-in failed");
        }
        setLoading(false);
        return;
      }
    }

    try {
      const created = await registerUser(payload);
      setCurrentUser(created);
      setMode("sign-up");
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
      <div
        style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
        className="absolute top-8 left-1/2 -translate-x-1/2 text-3xl tracking-wide"
      >
        Leonardo
      </div>
      <form
        onSubmit={handleSubmit}
        className="bg-slate-900 border border-slate-800 rounded-lg p-6 shadow-xl w-full max-w-md space-y-4"
      >
        <div>
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-sm text-slate-300">Enter a user identity to call the API.</p>
        </div>

        <label className="block text-sm">
          <span className="text-slate-300">Username</span>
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
          <span className="text-slate-300">Password</span>
          <input
            className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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

        {mode === "sign-in" && (
          <p className="text-xs text-emerald-400">Welcome back!</p>
        )}
        {mode === "sign-up" && (
          <p className="text-xs text-emerald-400">Account created.</p>
        )}
      </form>
    </div>
  );
}
