from __future__ import annotations

import os
from pathlib import Path


def get_projects_dir() -> Path:
    """
    Returns the directory where Leonardo stores projects on disk.
    Default is /projects (expected to be a Docker volume mount).
    """
    return Path(os.getenv("LEONARDO_PROJECTS_DIR", "/projects")).resolve()
