export type CurrentUser = {
  id: string;
  email: string;
  name?: string | null;
  role?: "admin" | "engineer" | "guest" | null;
  is_admin?: boolean;
};

export type AuthUser = CurrentUser;

const STORAGE_KEY = "leonardo.currentUser";

let cachedUser: CurrentUser | null | undefined;

function normalizeUser(data: any): CurrentUser | null {
  if (!data || typeof data !== "object") return null;
  if (!data.id || !data.email) return null;
  return {
    id: String(data.id),
    email: String(data.email),
    name: typeof data.name === "string" ? data.name : null,
    role: data.role ?? null,
    is_admin: Boolean(data.is_admin),
  };
}

export function loadAuthUser(): CurrentUser | null {
  if (cachedUser !== undefined) return cachedUser;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cachedUser = raw ? normalizeUser(JSON.parse(raw)) : null;
    return cachedUser;
  } catch {
    cachedUser = null;
    return null;
  }
}

export function setCurrentUser(user: CurrentUser | null) {
  cachedUser = user;
  try {
    if (user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

// backward compatibility for older callers
export function saveAuthUser(user: CurrentUser | null) {
  setCurrentUser(user);
}

export const API_ROOT =
  (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_BACKEND_URL) ||
  (typeof import.meta !== "undefined" && (import.meta as any).env?.NEXT_PUBLIC_BACKEND_URL) ||
  "/api";

export function authHeaders(extraHeaders?: HeadersInit): HeadersInit {
  const headers = new Headers(extraHeaders || undefined);

  const user = loadAuthUser();
  if (user?.id) headers.set("X-User-Id", user.id);

  return Object.fromEntries(headers.entries());
}

export async function fetchCurrentUser(): Promise<CurrentUser> {
  const res = await fetch(`${API_ROOT}/users/me`, { headers: authHeaders() });
  if (!res.ok) {
    const err: any = new Error(`Failed to fetch current user: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const normalized = normalizeUser(data);
  if (!normalized) throw new Error("Invalid user payload");
  return normalized;
}

export async function registerUser(data: {
  id: string;
  email: string;
  password: string;
  name?: string;
  role?: "admin" | "engineer" | "guest";
}): Promise<CurrentUser> {
  const res = await fetch(`${API_ROOT}/users/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(text || `Registration failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const payload = await res.json();
  const normalized = normalizeUser(payload);
  if (!normalized) throw new Error("Invalid user payload");
  return normalized;
}

export async function loginUser(data: {
  idOrEmail: string;
  password: string;
}): Promise<CurrentUser> {
  const res = await fetch(`${API_ROOT}/users/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_or_email: data.idOrEmail, password: data.password }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(text || `Login failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const payload = await res.json();
  const normalized = normalizeUser(payload);
  if (!normalized) throw new Error("Invalid user payload");
  return normalized;
}
