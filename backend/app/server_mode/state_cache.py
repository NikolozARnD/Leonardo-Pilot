"""Server-mode in-memory state cache.

Architecture (broadcast analogy):
- This is the "frame controller RAM" — the live, authoritative state
- Commands mutate this state directly (instant, no DB round-trip)
- A background flush task persists to PostgreSQL periodically
- Redis is used for cross-instance state sharing (optional)

State lifecycle:
  1. Project opened → state loaded from DB into cache
  2. Commands arrive → state mutated in-place, version bumped
  3. Flush interval → dirty states persisted to DB
  4. Project idle/closed → state evicted from cache after timeout
"""

from __future__ import annotations

import asyncio
import logging
import time
from copy import deepcopy
from typing import Any, Dict, Optional, Set

from ..mode import is_server_mode

logger = logging.getLogger("leonardo.server_state_cache")


class ServerStateCache:
    """In-memory authoritative state cache for server mode."""

    def __init__(self) -> None:
        # project_id -> {"state": dict, "version": int, "dirty": bool,
        #                 "last_command": float, "last_flush": float}
        self._cache: Dict[str, Dict[str, Any]] = {}
        self._flush_interval: float = 5.0  # seconds between DB flushes
        self._evict_timeout: float = 300.0  # 5 min idle before eviction
        self._flush_task: Optional[asyncio.Task] = None
        self._running: bool = False
        # Track which projects have connected clients
        self._active_projects: Set[str] = set()

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def start(self) -> None:
        """Start the background flush loop. Call on app startup."""
        if not is_server_mode():
            return
        self._running = True
        self._flush_task = asyncio.create_task(self._flush_loop())
        logger.info(
            "ServerStateCache started (flush_interval=%.1fs, evict_timeout=%.1fs)",
            self._flush_interval,
            self._evict_timeout,
        )

    async def stop(self) -> None:
        """Stop flush loop and persist all dirty states. Call on app shutdown."""
        self._running = False
        if self._flush_task:
            self._flush_task.cancel()
            try:
                await self._flush_task
            except asyncio.CancelledError:
                pass
        # Final flush of all dirty states
        await self._flush_all_dirty()
        logger.info("ServerStateCache stopped, all dirty states flushed")

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    async def get_state(self, project_id: str) -> Optional[Dict[str, Any]]:
        """
        Get the authoritative state for a project.
        Loads from DB on first access (cache miss).
        Returns deepcopy to prevent external mutation.
        """
        entry = self._cache.get(project_id)
        if entry is not None:
            return deepcopy(entry["state"])

        # Cache miss — load from DB
        state = await self._load_from_db(project_id)
        if state is None:
            return None
        return deepcopy(state)

    async def get_version(self, project_id: str) -> int:
        """Get current version without copying full state."""
        entry = self._cache.get(project_id)
        if entry:
            return entry["version"]
        # Load into cache if not present
        await self.get_state(project_id)
        entry = self._cache.get(project_id)
        return entry["version"] if entry else 0

    def get_state_ref(self, project_id: str) -> Optional[Dict[str, Any]]:
        """
        Get a MUTABLE reference to cached state (for command handlers).

        WARNING: Only call from command_router.handle_command which is
        single-threaded per project via asyncio.
        Returns None if project not in cache (caller must load first).
        """
        entry = self._cache.get(project_id)
        if entry is None:
            return None
        return entry["state"]

    def mark_dirty(self, project_id: str) -> None:
        """Mark a project's cached state as needing DB persistence."""
        entry = self._cache.get(project_id)
        if entry:
            entry["dirty"] = True
            entry["last_command"] = time.monotonic()

    def bump_version(self, project_id: str) -> int:
        """Increment version and mark dirty. Returns new version."""
        entry = self._cache.get(project_id)
        if entry:
            entry["version"] += 1
            entry["dirty"] = True
            entry["last_command"] = time.monotonic()
            return entry["version"]
        return 0

    def register_project(self, project_id: str) -> None:
        """Mark a project as having active clients (prevents eviction)."""
        self._active_projects.add(project_id)

    def unregister_project(self, project_id: str) -> None:
        """Mark a project as having no active clients."""
        self._active_projects.discard(project_id)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    async def _load_from_db(self, project_id: str) -> Optional[Dict[str, Any]]:
        """Load project state from DB into cache."""
        # Import here to avoid circular imports
        from ..projects import load_project

        project = load_project(project_id)
        if not project:
            return None
        state = deepcopy(project.get("state", {}))
        version = int(project.get("version", 1))
        self._cache[project_id] = {
            "state": state,
            "version": version,
            "dirty": False,
            "last_command": time.monotonic(),
            "last_flush": time.monotonic(),
        }
        logger.info("Loaded project %s into state cache (version %d)", project_id, version)
        return state

    async def _flush_loop(self) -> None:
        """Background task: periodically flush dirty states to DB and evict idle."""
        while self._running:
            try:
                await asyncio.sleep(self._flush_interval)
                await self._flush_all_dirty()
                self._evict_idle()
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error("State cache flush error: %s", e)

    async def _flush_all_dirty(self) -> None:
        """Persist all dirty cached states to DB."""
        from ..projects import load_project, _commit_project_change

        for project_id, entry in list(self._cache.items()):
            if not entry["dirty"]:
                continue
            try:
                project = load_project(project_id)
                if not project:
                    logger.warning("Cannot flush project %s: not found in DB", project_id)
                    continue
                project["state"] = deepcopy(entry["state"])
                project["version"] = entry["version"]
                _commit_project_change(project, bump_version=False, snapshot=False, sync_devices=False)
                entry["dirty"] = False
                entry["last_flush"] = time.monotonic()
                logger.debug("Flushed project %s to DB (version %d)", project_id, entry["version"])
            except Exception as e:
                logger.error("Failed to flush project %s: %s", project_id, e)

    def _evict_idle(self) -> None:
        """Remove cached states for projects with no clients and no recent commands."""
        now = time.monotonic()
        to_evict = []
        for project_id, entry in self._cache.items():
            if project_id in self._active_projects:
                continue  # Has connected clients, keep in cache
            idle_time = now - entry["last_command"]
            if idle_time > self._evict_timeout and not entry["dirty"]:
                to_evict.append(project_id)
        for project_id in to_evict:
            del self._cache[project_id]
            logger.info("Evicted idle project %s from state cache", project_id)


# Singleton
state_cache = ServerStateCache()
