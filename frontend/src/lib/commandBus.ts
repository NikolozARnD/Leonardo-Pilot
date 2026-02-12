import { wsClient } from "./websocket";

class CommandBus {
  private pendingCallbacks: Map<string, {
    resolve: (result: any) => void;
    reject: (error: any) => void;
    timeout: ReturnType<typeof setTimeout>;
  }> = new Map();

  /**
   * Send a command to the server via WebSocket.
   * Returns a promise that resolves when the server acknowledges.
   */
  sendCommand(action: string, payload: object): Promise<any> {
    if (!wsClient.isConnected()) {
      console.warn("[CommandBus] WebSocket not connected, cannot send command");
      return Promise.reject(new Error("WebSocket not connected"));
    }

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
