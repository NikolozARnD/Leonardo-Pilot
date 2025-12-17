from __future__ import annotations

import logging

from backend.app.db.engine import is_db_enabled
from backend.app.db.setup import run_db_migrations

logger = logging.getLogger("leonardo.db.migrate")


def main() -> None:
    if not is_db_enabled():
        raise SystemExit("USE_DB=1 must be set to run database migrations")

    logger.info("Applying database migrations...")
    run_db_migrations()
    logger.info("Database migrations completed")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
