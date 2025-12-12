import logging
import os
from pathlib import Path


PROJECTS_DIR = Path(os.getenv("LEONARDO_PROJECTS_DIR", "/projects"))


def ensure_projects_dir() -> None:
    """Ensure the projects directory exists, logging but not crashing on failure."""

    try:
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    except Exception as exc:  # pragma: no cover - best-effort guard
        logging.getLogger("leonardo.projects_store").error(
            "Failed to ensure projects dir %s: %s", PROJECTS_DIR, exc
        )

