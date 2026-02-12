// Phase 2: Will send commands via WebSocket to server

class CommandBus {
  sendCommand(action: string, payload: object): void {
    console.debug("[CommandBus] Would send:", action, payload);
  }
}

export const commandBus = new CommandBus();
