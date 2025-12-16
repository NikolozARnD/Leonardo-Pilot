from __future__ import annotations

import logging
import time

from sqlalchemy.exc import OperationalError, SQLAlchemyError

from .engine import get_engine, is_db_enabled
from .models import Base

logger = logging.getLogger("leonardo.db")


def init_db() -> None:
    """Create database tables when USE_DB is enabled."""
    if not is_db_enabled():
        logger.info("Database backend disabled; skipping table creation")
        return

    attempts = 5
    delay_seconds = 2

    for attempt in range(1, attempts + 1):
        try:
            engine = get_engine()
            Base.metadata.create_all(engine)
            logger.info("Database schema ensured")
            break
        except OperationalError as exc:
            if attempt == attempts:
                logger.error(
                    "Failed to initialize database after %s attempts: %s", attempts, exc
                )
                raise

            logger.warning(
                "Database unavailable (attempt %s/%s): %s. Retrying in %ss...",
                attempt,
                attempts,
                exc,
                delay_seconds,
            )
            time.sleep(delay_seconds)
        except SQLAlchemyError as exc:
            logger.error("Failed to initialize database: %s", exc)
            raise
