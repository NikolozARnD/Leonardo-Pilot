import React, { useState } from "react";
import {
  type CurrentUser,
  registerUser,
  setCurrentUser,
  loginUser,
} from "./lib/auth";
import LeonardoLogo from "./LeonardoLogo";

type Props = {
  onLoggedIn: (user: CurrentUser) => void;
};

function BackgroundSchematics() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden">
      {/* Circuit/schematic pattern - top left */}
      <svg
        className="absolute -top-20 -left-20 opacity-[0.04]"
        width="600"
        height="600"
        viewBox="0 0 600 600"
      >
        <defs>
          <linearGradient id="schematicGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="50%" stopColor="#22C55E" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
        </defs>
        {/* Grid lines */}
        {Array.from({ length: 12 }).map((_, i) => (
          <line key={`h${i}`} x1="0" y1={i * 50} x2="600" y2={i * 50} stroke="url(#schematicGrad1)" strokeWidth="1" />
        ))}
        {Array.from({ length: 12 }).map((_, i) => (
          <line key={`v${i}`} x1={i * 50} y1="0" x2={i * 50} y2="600" stroke="url(#schematicGrad1)" strokeWidth="1" />
        ))}
        {/* Circuit nodes */}
        <circle cx="100" cy="100" r="8" fill="none" stroke="#EF4444" strokeWidth="2" />
        <circle cx="200" cy="150" r="6" fill="none" stroke="#22C55E" strokeWidth="2" />
        <circle cx="150" cy="250" r="10" fill="none" stroke="#3B82F6" strokeWidth="2" />
        <circle cx="300" cy="200" r="5" fill="none" stroke="#EF4444" strokeWidth="2" />
        {/* Circuit paths */}
        <path d="M 100 100 L 200 100 L 200 150" fill="none" stroke="#22C55E" strokeWidth="1.5" />
        <path d="M 200 150 L 300 150 L 300 200" fill="none" stroke="#3B82F6" strokeWidth="1.5" />
        <path d="M 150 250 L 150 300 L 250 300" fill="none" stroke="#EF4444" strokeWidth="1.5" />
        {/* Resistor symbol */}
        <path d="M 350 100 L 360 100 L 365 90 L 375 110 L 385 90 L 395 110 L 405 90 L 410 100 L 420 100" fill="none" stroke="#22C55E" strokeWidth="1.5" />
        {/* Capacitor symbol */}
        <line x1="450" y1="80" x2="450" y2="120" stroke="#3B82F6" strokeWidth="2" />
        <line x1="460" y1="80" x2="460" y2="120" stroke="#3B82F6" strokeWidth="2" />
      </svg>

      {/* Network topology - bottom right */}
      <svg
        className="absolute -bottom-20 -right-20 opacity-[0.04]"
        width="700"
        height="700"
        viewBox="0 0 700 700"
      >
        {/* Hexagonal network pattern */}
        <g transform="translate(350, 350)">
          {Array.from({ length: 6 }).map((_, i) => {
            const angle = (i * 60 * Math.PI) / 180;
            const x = Math.cos(angle) * 150;
            const y = Math.sin(angle) * 150;
            return (
              <g key={i}>
                <line x1="0" y1="0" x2={x} y2={y} stroke={i % 3 === 0 ? "#EF4444" : i % 3 === 1 ? "#22C55E" : "#3B82F6"} strokeWidth="2" />
                <circle cx={x} cy={y} r="12" fill="none" stroke={i % 3 === 0 ? "#EF4444" : i % 3 === 1 ? "#22C55E" : "#3B82F6"} strokeWidth="2" />
                <circle cx={x * 0.5} cy={y * 0.5} r="4" fill={i % 3 === 0 ? "#EF4444" : i % 3 === 1 ? "#22C55E" : "#3B82F6"} opacity="0.5" />
              </g>
            );
          })}
          <circle cx="0" cy="0" r="20" fill="none" stroke="#22C55E" strokeWidth="2" />
          <circle cx="0" cy="0" r="80" fill="none" stroke="#3B82F6" strokeWidth="1" strokeDasharray="5,5" />
          <circle cx="0" cy="0" r="200" fill="none" stroke="#EF4444" strokeWidth="1" strokeDasharray="10,10" />
        </g>
        {/* Additional network nodes */}
        <circle cx="100" cy="600" r="6" fill="none" stroke="#22C55E" strokeWidth="1.5" />
        <circle cx="600" cy="100" r="8" fill="none" stroke="#EF4444" strokeWidth="1.5" />
        <line x1="100" y1="600" x2="200" y2="500" stroke="#22C55E" strokeWidth="1" />
        <line x1="600" y1="100" x2="500" y2="200" stroke="#EF4444" strokeWidth="1" />
      </svg>

      {/* Blueprint measurements - top right */}
      <svg
        className="absolute top-20 right-10 opacity-[0.03]"
        width="300"
        height="400"
        viewBox="0 0 300 400"
      >
        {/* Technical drawing */}
        <rect x="50" y="50" width="200" height="150" fill="none" stroke="#3B82F6" strokeWidth="1.5" />
        <line x1="50" y1="50" x2="250" y2="200" stroke="#EF4444" strokeWidth="0.5" strokeDasharray="4,4" />
        <line x1="250" y1="50" x2="50" y2="200" stroke="#EF4444" strokeWidth="0.5" strokeDasharray="4,4" />
        {/* Dimension lines */}
        <line x1="50" y1="220" x2="250" y2="220" stroke="#22C55E" strokeWidth="1" />
        <line x1="50" y1="215" x2="50" y2="225" stroke="#22C55E" strokeWidth="1" />
        <line x1="250" y1="215" x2="250" y2="225" stroke="#22C55E" strokeWidth="1" />
        <line x1="270" y1="50" x2="270" y2="200" stroke="#22C55E" strokeWidth="1" />
        <line x1="265" y1="50" x2="275" y2="50" stroke="#22C55E" strokeWidth="1" />
        <line x1="265" y1="200" x2="275" y2="200" stroke="#22C55E" strokeWidth="1" />
        {/* Corner details */}
        <path d="M 50 70 L 70 50" fill="none" stroke="#3B82F6" strokeWidth="1" />
        <path d="M 230 50 L 250 70" fill="none" stroke="#3B82F6" strokeWidth="1" />
        <path d="M 50 180 L 70 200" fill="none" stroke="#3B82F6" strokeWidth="1" />
        <path d="M 230 200 L 250 180" fill="none" stroke="#3B82F6" strokeWidth="1" />
      </svg>

      {/* Data flow lines - left side */}
      <svg
        className="absolute left-0 top-1/3 opacity-[0.03]"
        width="200"
        height="400"
        viewBox="0 0 200 400"
      >
        {/* Vertical data streams */}
        <line x1="30" y1="0" x2="30" y2="400" stroke="#EF4444" strokeWidth="2" />
        <line x1="60" y1="0" x2="60" y2="400" stroke="#22C55E" strokeWidth="1.5" />
        <line x1="90" y1="0" x2="90" y2="400" stroke="#3B82F6" strokeWidth="1" />
        {/* Data packets */}
        {Array.from({ length: 8 }).map((_, i) => (
          <rect key={i} x={25 + (i % 3) * 30} y={50 * i} width="10" height="20" fill={i % 3 === 0 ? "#EF4444" : i % 3 === 1 ? "#22C55E" : "#3B82F6"} opacity="0.3" />
        ))}
        {/* Connection nodes */}
        <circle cx="30" cy="100" r="5" fill="#EF4444" />
        <circle cx="60" cy="200" r="5" fill="#22C55E" />
        <circle cx="90" cy="300" r="5" fill="#3B82F6" />
        <line x1="30" y1="100" x2="60" y2="200" stroke="#22C55E" strokeWidth="1" strokeDasharray="3,3" />
        <line x1="60" y1="200" x2="90" y2="300" stroke="#3B82F6" strokeWidth="1" strokeDasharray="3,3" />
      </svg>
    </div>
  );
}

export default function LoginScreen({ onLoggedIn }: Props) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [idOrEmail, setIdOrEmail] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"admin" | "engineer" | "guest">("engineer");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!idOrEmail.trim() || !password) {
      setError("Username/email and password are required");
      return;
    }

    setLoading(true);
    try {
      const me = await loginUser({
        idOrEmail: idOrEmail.trim(),
        password,
      });
      setCurrentUser(me);
      setSuccess("Welcome back!");
      setTimeout(() => onLoggedIn(me), 500);
    } catch (err: any) {
      if (err?.status === 404) {
        setError("User not found. Please sign up first.");
      } else if (err?.status === 401) {
        setError("Incorrect password");
      } else {
        setError(err?.message || "Sign-in failed");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!username.trim() || !email.trim() || !password) {
      setError("Username, email, and password are required");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    setLoading(true);
    try {
      const created = await registerUser({
        id: username.trim(),
        email: email.trim(),
        name: name.trim() || undefined,
        role,
        password,
      });
      setCurrentUser(created);
      setSuccess("Account created successfully!");
      setTimeout(() => onLoggedIn(created), 500);
    } catch (err: any) {
      setError(err?.message || "Sign-up failed");
    } finally {
      setLoading(false);
    }
  }

  const switchMode = (newMode: "sign-in" | "sign-up") => {
    setMode(newMode);
    setError(null);
    setSuccess(null);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-white px-4 relative">
      <BackgroundSchematics />

      {/* Logo */}
      <div className="mb-8 relative z-10">
        <LeonardoLogo size="md" showText={true} />
      </div>

      {/* Auth Card */}
      <div className="relative z-10 w-full max-w-md">
        {/* Tabs */}
        <div className="flex border-b border-slate-700">
          <button
            type="button"
            onClick={() => switchMode("sign-in")}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              mode === "sign-in"
                ? "text-sky-400 border-b-2 border-sky-400"
                : "text-slate-400 hover:text-slate-300"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode("sign-up")}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              mode === "sign-up"
                ? "text-sky-400 border-b-2 border-sky-400"
                : "text-slate-400 hover:text-slate-300"
            }`}
          >
            Sign Up
          </button>
        </div>

        {/* Form */}
        <div className="bg-slate-900/80 backdrop-blur-sm border border-slate-800 border-t-0 rounded-b-lg p-6 shadow-xl">
          {mode === "sign-in" ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <p className="text-sm text-slate-400 mb-4">
                  Enter your credentials to access your account.
                </p>
              </div>

              <label className="block text-sm">
                <span className="text-slate-300">Username or Email</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  value={idOrEmail}
                  onChange={(e) => setIdOrEmail(e.target.value)}
                  placeholder="admin or admin@example.com"
                  autoComplete="username"
                  required
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Password</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
              </label>

              {error && <div className="text-sm text-red-400">{error}</div>}
              {success && <div className="text-sm text-emerald-400">{success}</div>}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2.5 rounded transition-colors"
              >
                {loading ? "Signing in…" : "Sign In"}
              </button>

              <p className="text-xs text-slate-500 text-center mt-4">
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("sign-up")}
                  className="text-sky-400 hover:text-sky-300"
                >
                  Sign up
                </button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleSignUp} className="space-y-4">
              <div>
                <p className="text-sm text-slate-400 mb-4">
                  Create a new account to get started.
                </p>
              </div>

              <label className="block text-sm">
                <span className="text-slate-300">Username</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="johndoe"
                  autoComplete="username"
                  required
                />
                <span className="text-xs text-slate-500 mt-1 block">
                  No spaces or @ symbol allowed
                </span>
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Email</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="john@example.com"
                  autoComplete="email"
                  required
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Password</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  required
                />
                <span className="text-xs text-slate-500 mt-1 block">
                  Minimum 8 characters
                </span>
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Confirm Password</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  required
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Name (optional)</span>
                <input
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="John Doe"
                  autoComplete="name"
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Role</span>
                <select
                  className="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:border-sky-500 transition-colors"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "admin" | "engineer" | "guest")}
                >
                  <option value="admin">Admin</option>
                  <option value="engineer">Engineer</option>
                  <option value="guest">Guest</option>
                </select>
              </label>

              {error && <div className="text-sm text-red-400">{error}</div>}
              {success && <div className="text-sm text-emerald-400">{success}</div>}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2.5 rounded transition-colors"
              >
                {loading ? "Creating account…" : "Create Account"}
              </button>

              <p className="text-xs text-slate-500 text-center mt-4">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("sign-in")}
                  className="text-sky-400 hover:text-sky-300"
                >
                  Sign in
                </button>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
