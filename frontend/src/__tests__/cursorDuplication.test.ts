/**
 * Unit tests for remote cursor handling.
 *
 * Tests that own-user cursor messages are filtered to prevent
 * cursor duplication (the user seeing their own remote cursor).
 *
 * Run with:
 *   npx vitest run src/__tests__/cursorDuplication.test.ts
 */
import { describe, it, expect } from "vitest";

type CursorPosition = { x: number; y: number; lastSeen: number };

/**
 * Simulates the cursor message handling logic from App.tsx.
 * Returns the updated remote cursors map after processing a cursor message.
 */
function handleCursorMessage(
  currentUserId: string | undefined,
  remoteCursors: Map<string, CursorPosition>,
  messageUserId: string,
  position: { x: number; y: number }
): Map<string, CursorPosition> {
  // Same guard as in App.tsx: skip own cursor
  if (messageUserId === currentUserId) return remoteCursors;

  const next = new Map(remoteCursors);
  next.set(messageUserId, {
    x: position.x,
    y: position.y,
    lastSeen: Date.now(),
  });
  return next;
}

describe("cursor duplication prevention", () => {
  it("filters out the current user's own cursor message", () => {
    const cursors = new Map<string, CursorPosition>();
    const result = handleCursorMessage("user-123", cursors, "user-123", { x: 100, y: 200 });
    expect(result.size).toBe(0);
    expect(result.has("user-123")).toBe(false);
  });

  it("accepts cursor messages from other users", () => {
    const cursors = new Map<string, CursorPosition>();
    const result = handleCursorMessage("user-123", cursors, "user-456", { x: 100, y: 200 });
    expect(result.size).toBe(1);
    expect(result.has("user-456")).toBe(true);
    expect(result.get("user-456")!.x).toBe(100);
    expect(result.get("user-456")!.y).toBe(200);
  });

  it("preserves existing cursors when filtering own cursor", () => {
    const cursors = new Map<string, CursorPosition>([
      ["other-user", { x: 50, y: 75, lastSeen: Date.now() }],
    ]);
    const result = handleCursorMessage("user-123", cursors, "user-123", { x: 100, y: 200 });
    expect(result.size).toBe(1);
    expect(result.has("other-user")).toBe(true);
    expect(result.has("user-123")).toBe(false);
  });

  it("handles undefined currentUserId gracefully", () => {
    const cursors = new Map<string, CursorPosition>();
    const result = handleCursorMessage(undefined, cursors, "user-456", { x: 100, y: 200 });
    // When user is undefined, all cursor messages should be accepted
    expect(result.size).toBe(1);
    expect(result.has("user-456")).toBe(true);
  });

  it("updates position for existing remote cursor", () => {
    const cursors = new Map<string, CursorPosition>([
      ["user-456", { x: 50, y: 75, lastSeen: Date.now() - 1000 }],
    ]);
    const result = handleCursorMessage("user-123", cursors, "user-456", { x: 200, y: 300 });
    expect(result.size).toBe(1);
    expect(result.get("user-456")!.x).toBe(200);
    expect(result.get("user-456")!.y).toBe(300);
  });

  it("supports multiple remote cursors from different users", () => {
    let cursors = new Map<string, CursorPosition>();
    cursors = handleCursorMessage("user-123", cursors, "user-A", { x: 10, y: 20 });
    cursors = handleCursorMessage("user-123", cursors, "user-B", { x: 30, y: 40 });
    cursors = handleCursorMessage("user-123", cursors, "user-123", { x: 50, y: 60 }); // own - filtered
    expect(cursors.size).toBe(2);
    expect(cursors.has("user-A")).toBe(true);
    expect(cursors.has("user-B")).toBe(true);
    expect(cursors.has("user-123")).toBe(false);
  });
});

describe("stale cursor cleanup", () => {
  /**
   * Simulates the stale cursor cleanup logic from App.tsx.
   * Removes cursors that haven't been updated within the timeout.
   */
  function cleanupStaleCursors(
    cursors: Map<string, CursorPosition>,
    timeoutMs: number = 5000
  ): Map<string, CursorPosition> {
    const now = Date.now();
    const next = new Map(cursors);
    let changed = false;
    for (const [uid, cursor] of next) {
      if (now - cursor.lastSeen > timeoutMs) {
        next.delete(uid);
        changed = true;
      }
    }
    return changed ? next : cursors;
  }

  it("removes cursors older than timeout", () => {
    const oldTime = Date.now() - 10000; // 10 seconds ago
    const cursors = new Map<string, CursorPosition>([
      ["stale-user", { x: 0, y: 0, lastSeen: oldTime }],
    ]);
    const result = cleanupStaleCursors(cursors, 5000);
    expect(result.size).toBe(0);
  });

  it("keeps recent cursors", () => {
    const cursors = new Map<string, CursorPosition>([
      ["active-user", { x: 0, y: 0, lastSeen: Date.now() }],
    ]);
    const result = cleanupStaleCursors(cursors, 5000);
    expect(result.size).toBe(1);
    expect(result.has("active-user")).toBe(true);
  });

  it("removes only stale cursors, keeps active ones", () => {
    const oldTime = Date.now() - 10000;
    const cursors = new Map<string, CursorPosition>([
      ["stale-user", { x: 0, y: 0, lastSeen: oldTime }],
      ["active-user", { x: 100, y: 100, lastSeen: Date.now() }],
    ]);
    const result = cleanupStaleCursors(cursors, 5000);
    expect(result.size).toBe(1);
    expect(result.has("active-user")).toBe(true);
    expect(result.has("stale-user")).toBe(false);
  });

  it("returns same reference if nothing changed", () => {
    const cursors = new Map<string, CursorPosition>([
      ["active-user", { x: 0, y: 0, lastSeen: Date.now() }],
    ]);
    const result = cleanupStaleCursors(cursors, 5000);
    expect(result).toBe(cursors); // same reference
  });
});
