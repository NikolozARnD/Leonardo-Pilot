"""
WebSocket Connection Manager for Real-Time Collaboration (Phase 3)

This module provides:
1. WebSocket connection management per project
2. Redis pub/sub for multi-instance coordination
3. Event broadcasting to connected clients
4. Heartbeat/presence tracking

Architecture:
- Each project has a set of connected WebSocket clients
- Redis pub/sub enables cross-instance communication
- Messages are broadcast to all clients in a project
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Set

from fastapi import WebSocket, WebSocketDisconnect

from .ws_message_optimizer import optimize_message, optimize_operation, compute_bandwidth_savings

logger = logging.getLogger("leonardo.websocket")

# Redis is optional - falls back to local-only mode if not available
try:
    import redis.asyncio as redis
    REDIS_AVAILABLE = True
except ImportError:
    REDIS_AVAILABLE = False
    logger.warning("Redis not available - WebSocket will work in local-only mode")


class ConnectionManager:
    """
    Manages WebSocket connections for real-time collaboration.
    Uses Redis pub/sub for multi-instance coordination when available.
    """

    def __init__(self):
        # Map of project_id -> set of WebSocket connections
        self.active_connections: Dict[str, Set[WebSocket]] = defaultdict(set)
        # Map of WebSocket -> (project_id, user_id)
        self.connection_info: Dict[WebSocket, tuple[str, str]] = {}
        # Map of project_id -> set of user_ids (for presence tracking)
        self.project_users: Dict[str, Set[str]] = defaultdict(set)

        # Redis connection (optional)
        self.redis_url = os.getenv("REDIS_URL", "redis://localhost:6379")
        self.redis_client: Optional[Any] = None
        self.pubsub: Optional[Any] = None
        self.listener_task: Optional[asyncio.Task] = None
        self._initialized = False
        self._shutting_down = False

    async def initialize(self):
        """Initialize Redis connection and start pub/sub listener."""
        if self._initialized:
            return

        if not REDIS_AVAILABLE:
            logger.info("WebSocket manager initialized (local-only mode, no Redis)")
            self._initialized = True
            return

        try:
            self.redis_client = await redis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True
            )
            # Test connection
            await self.redis_client.ping()

            self.pubsub = self.redis_client.pubsub()
            await self.pubsub.psubscribe("leonardo:project:*")

            # Start background listener
            self.listener_task = asyncio.create_task(self._listen_redis())
            logger.info("WebSocket manager initialized with Redis pub/sub")
        except Exception as e:
            logger.warning(f"Redis connection failed, running in local-only mode: {e}")
            self.redis_client = None
            self.pubsub = None

        self._initialized = True

    async def shutdown(self):
        """Cleanup Redis connections."""
        self._shutting_down = True

        if self.listener_task:
            self.listener_task.cancel()
            try:
                await self.listener_task
            except asyncio.CancelledError:
                pass

        if self.pubsub:
            try:
                await self.pubsub.unsubscribe()
                await self.pubsub.close()
            except Exception as e:
                logger.warning(f"Error closing pubsub: {e}")

        if self.redis_client:
            try:
                await self.redis_client.close()
            except Exception as e:
                logger.warning(f"Error closing Redis: {e}")

        # Close all active WebSocket connections
        for project_id, connections in list(self.active_connections.items()):
            for ws in list(connections):
                try:
                    await ws.close(code=1001, reason="Server shutting down")
                except Exception:
                    pass

        self.active_connections.clear()
        self.connection_info.clear()
        self.project_users.clear()

        logger.info("WebSocket manager shut down")

    async def connect(self, websocket: WebSocket, project_id: str, user_id: str):
        """Register a new WebSocket connection for a project (accepts the WebSocket)."""
        await websocket.accept()
        await self._register_connection(websocket, project_id, user_id)

    async def connect_accepted(self, websocket: WebSocket, project_id: str, user_id: str):
        """Register an already-accepted WebSocket connection for a project.

        Use this when the WebSocket has already been accepted (e.g., for validation
        before registration). This avoids the "WebSocket already accepted" error.
        """
        await self._register_connection(websocket, project_id, user_id)

    async def _register_connection(self, websocket: WebSocket, project_id: str, user_id: str):
        """Internal method to register a WebSocket connection after it's accepted."""
        # Close stale connections from the SAME user to the SAME project.
        # This can happen when the browser reconnects (e.g. after sleep/visibility
        # change) before the server detects the old connection as dead.  Without
        # this, the user accumulates phantom connections that receive broadcasts
        # meant for other users, causing issues like snap-back during drag.
        stale = [
            ws for ws, (pid, uid) in self.connection_info.items()
            if pid == project_id and uid == user_id
        ]
        for ws in stale:
            logger.info(f"Closing stale connection for user {user_id} in project {project_id}")
            self.active_connections[project_id].discard(ws)
            del self.connection_info[ws]
            try:
                await ws.close(code=1000, reason="Replaced by new connection")
            except Exception:
                pass  # Already closed / broken

        self.active_connections[project_id].add(websocket)
        self.connection_info[websocket] = (project_id, user_id)
        self.project_users[project_id].add(user_id)

        logger.info(f"User {user_id} connected to project {project_id} "
                   f"(total connections: {len(self.active_connections[project_id])})")

        # Send initial connection confirmation including the list of users
        # already connected to this project.  Without this, the new client
        # never learns about existing users because the user_joined broadcast
        # excludes the new client's own websocket.
        # If the client disconnects before we can send, clean up immediately
        # to avoid leaving a dead connection in the tracking structures.
        try:
            existing_users = list(self.project_users.get(project_id, set()))
            await websocket.send_json({
                "type": "connected",
                "projectId": project_id,
                "userId": user_id,
                "connectedUsers": existing_users,
                "timestamp": datetime.now(timezone.utc).isoformat()
            })
        except Exception as e:
            logger.warning(f"Client disconnected during registration: {user_id} in project {project_id}: {e}")
            await self.disconnect(websocket)
            raise WebSocketDisconnect(code=1006) from e

        # Notify other users about new connection
        await self.broadcast_to_project(
            project_id,
            {
                "type": "user_joined",
                "userId": user_id,
                "timestamp": datetime.now(timezone.utc).isoformat()
            },
            exclude=websocket
        )

    async def disconnect(self, websocket: WebSocket):
        """Unregister a WebSocket connection."""
        info = self.connection_info.get(websocket)
        if not info:
            return

        project_id, user_id = info

        self.active_connections[project_id].discard(websocket)
        del self.connection_info[websocket]

        # Only remove user from presence if no other connections
        has_other_connection = any(
            conn_info[1] == user_id
            for ws, conn_info in self.connection_info.items()
            if conn_info[0] == project_id
        )
        if not has_other_connection:
            self.project_users[project_id].discard(user_id)

        # Clean up empty project entries
        if not self.active_connections[project_id]:
            del self.active_connections[project_id]
        if not self.project_users[project_id]:
            del self.project_users[project_id]

        logger.info(f"User {user_id} disconnected from project {project_id}")

        # Notify other users about disconnection (only if user fully left)
        if not has_other_connection:
            await self.broadcast_to_project(
                project_id,
                {
                    "type": "user_left",
                    "userId": user_id,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                }
            )

    async def broadcast_to_project(
        self,
        project_id: str,
        message: Dict[str, Any],
        exclude: Optional[WebSocket] = None,
        exclude_set: Optional[Set[WebSocket]] = None,
        local_only: bool = False
    ):
        """
        Send message to all clients in a project.
        Uses both local connections and Redis pub/sub for multi-instance.

        Messages are automatically optimized to strip None values for bandwidth savings.

        Args:
            exclude: Single WebSocket to exclude (backwards-compatible).
            exclude_set: Set of WebSockets to exclude (for multi-connection users).
        """
        # Optimize message by stripping None values
        optimized_message = optimize_message(message)

        # Log bandwidth savings in debug mode
        if logger.isEnabledFor(logging.DEBUG):
            savings = compute_bandwidth_savings(message, optimized_message)
            if savings["savedBytes"] > 0:
                logger.debug(
                    f"[WebSocket] Bandwidth saved: {savings['savedBytes']} bytes "
                    f"({savings['savingsPercent']}%) for message type: {message.get('type')}"
                )

        # Local broadcast
        connections = self.active_connections.get(project_id, set())
        disconnected = []

        for connection in connections:
            if connection == exclude:
                continue
            if exclude_set and connection in exclude_set:
                continue

            try:
                await connection.send_json(optimized_message)
            except WebSocketDisconnect:
                disconnected.append(connection)
            except Exception as e:
                logger.error(f"Error broadcasting to websocket: {e}")
                disconnected.append(connection)

        # Clean up disconnected clients
        for ws in disconnected:
            await self.disconnect(ws)

        # Redis pub/sub for other instances (if available and not local_only)
        if self.redis_client and not local_only:
            try:
                channel = f"leonardo:project:{project_id}"
                # Add a marker to prevent echo
                message_with_marker = {**optimized_message, "_from_instance": id(self)}
                await self.redis_client.publish(
                    channel,
                    json.dumps(message_with_marker)
                )
            except Exception as e:
                logger.warning(f"Failed to publish to Redis: {e}")

    async def broadcast_operation(
        self,
        project_id: str,
        operation: Dict[str, Any],
        new_version: int,
        user_id: str,
        server_seq: int
    ):
        """
        Broadcast an applied operation to all connected clients.
        Called from the operations endpoint after successfully applying an operation.

        The operation payload is optimized to strip None values for bandwidth savings.
        All connections belonging to the sender are excluded (not just the first).
        """
        # Optimize the operation payload
        optimized_operation = optimize_operation(operation)

        message = {
            "type": "operation",
            "operation": {
                **optimized_operation,
                "serverSeq": server_seq,
                "userId": user_id,
                "timestamp": datetime.now(timezone.utc).isoformat()
            },
            "newVersion": new_version
        }

        # Find ALL WebSocket connections for the user who made the operation
        # to exclude them from receiving their own operation
        exclude_ws_set: Set[WebSocket] = set()
        for ws, (pid, uid) in self.connection_info.items():
            if pid == project_id and uid == user_id:
                exclude_ws_set.add(ws)

        await self.broadcast_to_project(project_id, message, exclude_set=exclude_ws_set)

    async def broadcast_state_sync(
        self,
        project_id: str,
        state: Dict[str, Any],
        new_version: int,
        user_id: str
    ):
        """
        Broadcast a full state sync to all connected clients.
        Called from the PATCH endpoint after successfully saving project state.
        This enables cross-tab synchronization when a tab saves changes.

        All connections belonging to the sender are excluded to prevent
        overwriting their own local state.  Previously only the first
        connection was excluded, which caused snap-back glitches when a
        user had multiple WebSocket connections (e.g. stale reconnections).
        """
        message = {
            "type": "state_sync",
            "state": state,
            "newVersion": new_version,
            "userId": user_id,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }

        # Find ALL WebSocket connections for the user who made the save
        # to exclude them from receiving their own state update.
        # A user can have multiple connections (stale tabs, reconnections).
        exclude_ws_set: Set[WebSocket] = set()
        for ws, (pid, uid) in self.connection_info.items():
            if pid == project_id and uid == user_id:
                exclude_ws_set.add(ws)

        await self.broadcast_to_project(project_id, message, exclude_set=exclude_ws_set)
        logger.info(f"Broadcast state_sync for project {project_id} (version {new_version}) from user {user_id}")

    def get_project_users(self, project_id: str) -> Set[str]:
        """Get the set of user IDs currently connected to a project."""
        return self.project_users.get(project_id, set()).copy()

    def get_connection_count(self, project_id: Optional[str] = None) -> int:
        """Get the number of active connections, optionally for a specific project."""
        if project_id:
            return len(self.active_connections.get(project_id, set()))
        return sum(len(conns) for conns in self.active_connections.values())

    async def _listen_redis(self):
        """Background task listening to Redis pub/sub."""
        if not self.pubsub:
            return

        try:
            async for message in self.pubsub.listen():
                if self._shutting_down:
                    break

                if message["type"] != "pmessage":
                    continue

                channel = message["channel"]
                project_id = channel.split(":")[-1]

                try:
                    data = json.loads(message["data"])

                    # Skip messages from this instance (prevent echo)
                    if data.get("_from_instance") == id(self):
                        continue

                    # Remove the marker before forwarding
                    data.pop("_from_instance", None)

                    # Broadcast to local connections
                    await self.broadcast_to_project(
                        project_id,
                        data,
                        local_only=True  # Don't re-publish to Redis
                    )

                except json.JSONDecodeError:
                    logger.error(f"Invalid JSON from Redis: {message['data']}")

        except asyncio.CancelledError:
            logger.info("Redis listener task cancelled")
        except Exception as e:
            if not self._shutting_down:
                logger.error(f"Redis listener error: {e}")


# Global manager instance
manager = ConnectionManager()
