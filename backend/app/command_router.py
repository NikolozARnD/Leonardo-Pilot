"""Command router for server-authoritative mode.

In Phase 1 this only validates and acknowledges incoming commands.
Actual command processing will be added in Phase 2+.
"""

from __future__ import annotations

import logging

logger = logging.getLogger("leonardo.command_router")

SUPPORTED_ACTIONS: set[str] = {
    "DEVICE_ADD",
    "DEVICE_MOVE",
    "DEVICE_DELETE",
    "DEVICE_UPDATE",
    "CONNECTION_ADD",
    "CONNECTION_DELETE",
    "PORT_ADD",
    "PORT_DELETE",
    "PORT_UPDATE",
    "GRAPH_REPLACE",
}


class CommandRouter:
    """Routes commands to the appropriate handler (Phase 2+)."""

    async def handle_command(
        self, command: dict, user_id: str, project_id: str
    ) -> dict:
        action = command.get("action")
        if not isinstance(action, str):
            return {"status": "rejected", "reason": "missing_or_invalid_action"}

        payload = command.get("payload")
        if not isinstance(payload, dict):
            return {"status": "rejected", "reason": "missing_or_invalid_payload"}

        if action not in SUPPORTED_ACTIONS:
            return {"status": "rejected", "reason": "unknown_action"}

        logger.info(
            "Command received: %s (user=%s, project=%s)",
            action,
            user_id,
            project_id,
        )

        return {"status": "accepted", "action": action}


command_router = CommandRouter()
