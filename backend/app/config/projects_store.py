import logging
import os
from pathlib import Path

from backend.config.projects import get_projects_dir


PROJECTS_DIR = get_projects_dir()


def ensure_projects_dir() -> Path:
    """Ensure the projects directory exists and is writable.

    Raises a RuntimeError on failure so startup can fail fast with a clear log
    message rather than silently ignoring filesystem issues.
    """

    logger = logging.getLogger("leonardo.projects_store")
    try:
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    except Exception as exc:  # pragma: no cover - startup guard
        logger.error("Failed to create projects dir %s: %s", PROJECTS_DIR, exc)
        raise RuntimeError(f"Projects directory {PROJECTS_DIR} is not accessible") from exc

    test_file = PROJECTS_DIR / ".write-test"
    try:
        with test_file.open("w", encoding="utf-8") as fp:
            fp.write("ok")
            fp.flush()
            os.fsync(fp.fileno())
    except Exception as exc:  # pragma: no cover - startup guard
        logger.error("Projects dir %s is not writable: %s", PROJECTS_DIR, exc)
        raise RuntimeError(f"Projects directory {PROJECTS_DIR} is not writable") from exc
    finally:
        try:
            test_file.unlink()
        except Exception:
            pass

    return PROJECTS_DIR
