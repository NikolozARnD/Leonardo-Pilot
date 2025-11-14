// frontend/src/lib/userId.ts
const KEY = "leonardo:userId";
export function getUserId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      // @ts-ignore
      id = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2);
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch { return Math.random().toString(36).slice(2); }
}
