export type AuthUser = {
  id: string;
  email: string;
  name?: string;
};

const STORAGE_KEY = "leonardo.currentUser";

let cachedUser: AuthUser | null | undefined;

export function loadAuthUser(): AuthUser | null {
  if (cachedUser !== undefined) return cachedUser;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cachedUser = raw ? (JSON.parse(raw) as AuthUser) : null;
    return cachedUser;
  } catch {
    cachedUser = null;
    return null;
  }
}

export function saveAuthUser(user: AuthUser | null) {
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

export const API_ROOT =
  (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_BACKEND_URL) ||
  (typeof import.meta !== "undefined" && (import.meta as any).env?.NEXT_PUBLIC_BACKEND_URL) ||
  "/api";

export function authHeaders(extraHeaders?: HeadersInit): HeadersInit {
  const headers = new Headers(extraHeaders || undefined);
  headers.set("Content-Type", "application/json");

  const user = loadAuthUser();
  if (user?.id) headers.set("X-User-Id", user.id);

  return Object.fromEntries(headers.entries());
}
