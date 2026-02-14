import { wsClient } from "./websocket";

/** Max time (ms) to wait for WebSocket to become connected before rejecting. */
const CONNECTION_WAIT_TIMEOUT_MS = 5000;

class CommandBus {
  private pendingCallbacks: Map<string, {
    resolve: (result: any) => void;
    reject: (error: any) => void;
    timeout: ReturnType<typeof setTimeout>;
  }> = new Map();

  /**
   * Wait for the WebSocket to reach "connected" status.
   * Resolves immediately if already connected, or waits up to
   * CONNECTION_WAIT_TIMEOUT_MS for the status to change.
   * Rejects if the status becomes "disconnected" or if it times out.
   */
  private waitForConnection(): Promise<void> {
    if (wsClient.isConnected()) return Promise.resolve();

    const status = wsClient.connectionStatus;
    // Only wait if the socket is actively trying to connect
    if (status !== "connecting" && status !== "reconnecting") {
      return Promise.reject(new Error("WebSocket not connected"));
    }

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        unsubscribe();
        reject(new Error("Timed out waiting for WebSocket connection"));
      }, CONNECTION_WAIT_TIMEOUT_MS);

      const unsubscribe = wsClient.subscribeStatus((newStatus) => {
        if (newStatus === "connected") {
          clearTimeout(timeout);
          unsubscribe();
          resolve();
        } else if (newStatus === "disconnected") {
          clearTimeout(timeout);
          unsubscribe();
          reject(new Error("WebSocket disconnected while waiting"));
        }
      });
    });
  }

  /**
   * Send a command to the server via WebSocket.
   * Returns a promise that resolves when the server acknowledges.
   * If the WebSocket is still connecting, waits for it to become ready.
   */
  async sendCommand(action: string, payload: object): Promise<any> {
    await this.waitForConnection();

    const commandId = `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingCallbacks.delete(commandId);
        reject(new Error(`Command ${action} timed out`));
      }, 10000); // 10 second timeout

      this.pendingCallbacks.set(commandId, { resolve, reject, timeout });

      const message = {
        type: "command",
        commandId,
        action,
        payload,
      };

      wsClient.sendRaw(JSON.stringify(message));
    });
  }

  /**
   * Handle a command_result message from the server.
   * Called by the WebSocket message handler in App.tsx.
   */
  handleResult(result: any): void {
    const commandId = result.commandId;
    const pending = this.pendingCallbacks.get(commandId);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingCallbacks.delete(commandId);
      if (result.status === "accepted") {
        pending.resolve(result);
      } else {
        pending.reject(new Error(result.reason || "Command rejected"));
      }
    }
  }

  /** Clear all pending callbacks (e.g., on disconnect). */
  clearPending(): void {
    for (const [, cb] of this.pendingCallbacks) {
      clearTimeout(cb.timeout);
      cb.reject(new Error("Connection lost"));
    }
    this.pendingCallbacks.clear();
  }
}

export const commandBus = new CommandBus();
