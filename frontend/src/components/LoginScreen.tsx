import React, { useState } from "react";
import { AuthUser, saveAuthUser } from "./lib/auth";

type Props = {
  onLoggedIn: (user: AuthUser) => void;
};

export default function LoginScreen({ onLoggedIn }: Props) {
  const [id, setId] = useState("admin");
  const [email, setEmail] = useState("admin@example.com");
  const [name, setName] = useState("Administrator");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const user: AuthUser = {
      id: (id || "admin").trim(),
      email: (email || "admin@example.com").trim(),
      name: name.trim() || undefined,
    };
    saveAuthUser(user);
    onLoggedIn(user);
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

        <button
          type="submit"
          className="w-full bg-sky-600 hover:bg-sky-500 text-white font-medium py-2 rounded"
        >
          Continue
        </button>
      </form>
    </div>
  );
}
