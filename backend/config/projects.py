"""Project storage configuration."""
import os
from pathlib import Path

DEFAULT_PROJECTS_DIR = "/projects"


def get_projects_dir() -> Path:
    """Return the configured projects directory.

    The path defaults to ``DEFAULT_PROJECTS_DIR`` but can be overridden via the
    ``PROJECTS_DIR`` environment variable.
    """

    configured = os.getenv("PROJECTS_DIR", DEFAULT_PROJECTS_DIR)
    return Path(configured).expanduser().resolve()
