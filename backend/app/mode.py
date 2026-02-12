"""Leonardo operating mode detection.

Reads LEONARDO_MODE from the environment and exposes helpers
so other modules can branch on studio vs. server mode.
"""

from __future__ import annotations

import logging
import os

_VALID_MODES = ("studio", "server")

_raw = os.getenv("LEONARDO_MODE", "studio").lower()
if _raw not in _VALID_MODES:
    raise ValueError(
        f"Invalid LEONARDO_MODE={_raw!r}. Must be one of {_VALID_MODES}"
    )

_MODE: str = _raw

logging.getLogger("leonardo.mode").info("Leonardo running in %s mode", _MODE)


def get_mode() -> str:
    """Return the current operating mode (``"studio"`` or ``"server"``)."""
    return _MODE


def is_server_mode() -> bool:
    return _MODE == "server"


def is_studio_mode() -> bool:
    return _MODE == "studio"
