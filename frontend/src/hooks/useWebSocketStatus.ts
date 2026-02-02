import { useEffect, useState } from "react";
import { wsClient, ConnectionStatus } from "../lib/websocket";

/**
 * React hook to subscribe to WebSocket connection status changes.
 * Returns the current connection status.
 *
 * Usage:
 *   const status = useWebSocketStatus();
 *   // status is "connected" | "connecting" | "disconnected" | "reconnecting"
 */
export function useWebSocketStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(wsClient.connectionStatus);

  useEffect(() => {
    const unsubscribe = wsClient.subscribeStatus(setStatus);
    return unsubscribe;
  }, []);

  return status;
}

/**
 * Returns true if the WebSocket is connected and ready for real-time sync.
 */
export function useIsWebSocketConnected(): boolean {
  const status = useWebSocketStatus();
  return status === "connected";
}
