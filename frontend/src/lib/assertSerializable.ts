// frontend/src/lib/assertSerializable.ts
type SerializableGuardOpts = { label?: string };

const DEV_MODE = typeof process !== "undefined" && process.env?.NODE_ENV !== "production";

function isHTMLElement(value: any): boolean {
  return typeof HTMLElement !== "undefined" && value instanceof HTMLElement;
}

function isEvent(value: any): boolean {
  return typeof Event !== "undefined" && value instanceof Event;
}

/**
 * Best-effort guard to catch accidental DOM nodes, events, or functions before we try to serialize.
 * In production we avoid throwing and instead fall back to a safe JSON replacer.
 */
export function assertSerializable(value: any, opts: SerializableGuardOpts = {}): void {
  if (!DEV_MODE) return;

  const { label = "value" } = opts;
  const seen = new WeakSet();

  const visit = (node: any, path: string) => {
    if (node === null || node === undefined) return;
    const t = typeof node;
    if (t === "function") {
      throw new Error(`Non-serializable function at ${path}`);
    }
    if (t !== "object") return;
    if (isHTMLElement(node)) {
      throw new Error(`Non-serializable DOM element at ${path}`);
    }
    if (isEvent(node)) {
      throw new Error(`Non-serializable Event at ${path}`);
    }
    if (seen.has(node)) {
      throw new Error(`Circular reference detected at ${path}`);
    }
    seen.add(node);

    if (Array.isArray(node)) {
      node.forEach((child, idx) => visit(child, `${path}[${idx}]`));
      return;
    }
    Object.entries(node).forEach(([k, v]) => visit(v, `${path}.${k}`));
  };

  try {
    visit(value, label);
  } catch (err: any) {
    // Surface a clear console warning during development without breaking the UI flow.
    // eslint-disable-next-line no-console
    console.warn(`[assertSerializable] ${label}: ${err?.message || err}`);
    throw err;
  }
}

/**
 * JSON.stringify wrapper that drops functions, replaces DOM/events with placeholders,
 * and guards against circular refs so we don't crash persistence or network calls.
 */
export function safeJsonStringify(value: any, label = "value"): string {
  const seen = new WeakSet();
  const replacer = (_key: string, val: any) => {
    if (typeof val === "function") return undefined;
    if (val && typeof val === "object") {
      if (isHTMLElement(val)) {
        if (DEV_MODE) {
          // eslint-disable-next-line no-console
          console.warn(`[safeJsonStringify] Stripping DOM element from ${label}`);
        }
        return `[non-serializable:element:${(val as HTMLElement).tagName?.toLowerCase() || "node"}]`;
      }
      if (isEvent(val)) {
        if (DEV_MODE) {
          // eslint-disable-next-line no-console
          console.warn(`[safeJsonStringify] Stripping Event from ${label}`);
        }
        return `[non-serializable:event:${(val as Event).type || "unknown"}]`;
      }
      if (seen.has(val)) return "[circular]";
      seen.add(val);
    }
    return val;
  };

  if (DEV_MODE) {
    try {
      assertSerializable(value, { label });
    } catch {
      // ignore to allow replacer to continue
    }
  }

  return JSON.stringify(value, replacer);
}
