from __future__ import annotations

import logging

from sqlalchemy.exc import SQLAlchemyError

from .engine import get_engine, is_db_enabled
from .models import Base

logger = logging.getLogger("leonardo.db")


def init_db() -> None:
    """Create database tables when USE_DB is enabled."""
    if not is_db_enabled():
        logger.info("Database backend disabled; skipping table creation")
        return

    try:
        engine = get_engine()
        Base.metadata.create_all(engine)
        logger.info("Database schema ensured")
    except SQLAlchemyError as exc:
        logger.error("Failed to initialize database: %s", exc)
        raise
