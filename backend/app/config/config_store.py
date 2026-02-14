"""
Config directory store – mirrors projects_store.py for the /config mount.

The Config directory is used to store user-uploaded assets such as device type
images.  On the host it lives at /opt/Config and is bind-mounted into the
container at /config (controlled by LEONARDO_CONFIG_DIR env var).
"""

import logging
import os
from pathlib import Path


def get_config_dir() -> Path:
    """
    Returns the directory where Leonardo stores config assets on disk.
    Default is /config (expected to be a Docker volume mount).
    """
    return Path(os.getenv("LEONARDO_CONFIG_DIR", "/config")).resolve()


CONFIG_DIR = get_config_dir()


def ensure_config_dir() -> Path:
    """Ensure the config directory exists and is writable.

    Raises a RuntimeError on failure so startup can fail fast with a clear log
    message rather than silently ignoring filesystem issues.
    """
    logger = logging.getLogger("leonardo.config_store")
    try:
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    except Exception as exc:  # pragma: no cover
        logger.error("Failed to create config dir %s: %s", CONFIG_DIR, exc)
        raise RuntimeError(f"Config directory {CONFIG_DIR} is not accessible") from exc

    test_file = CONFIG_DIR / ".write-test"
    try:
        with test_file.open("w", encoding="utf-8") as fp:
            fp.write("ok")
            fp.flush()
            os.fsync(fp.fileno())
    except Exception as exc:  # pragma: no cover
        logger.error("Config dir %s is not writable: %s", CONFIG_DIR, exc)
        raise RuntimeError(f"Config directory {CONFIG_DIR} is not writable") from exc
    finally:
        try:
            test_file.unlink()
        except Exception:
            pass

    # Ensure device-type-images subdirectory exists
    images_dir = CONFIG_DIR / "device-type-images"
    images_dir.mkdir(parents=True, exist_ok=True)

    # Ensure device-configs subdirectory exists
    configs_dir = CONFIG_DIR / "device-configs"
    configs_dir.mkdir(parents=True, exist_ok=True)

    return CONFIG_DIR
