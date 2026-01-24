# backend/app/sotdb/setup.py
"""
Database setup for SoT-DB tables.
"""

from __future__ import annotations

import logging
import os

logger = logging.getLogger("leonardo.sotdb.setup")


def init_sotdb():
    """Initialize SoT-DB tables in the database."""
    USE_DB = os.getenv("USE_DB", "0") == "1"
    if not USE_DB:
        logger.info("SoT-DB initialization skipped (USE_DB=0)")
        return

    from ..db.engine import get_engine
    from .models import SotBase

    engine = get_engine()
    logger.info("Creating SoT-DB tables...")
    SotBase.metadata.create_all(engine)
    logger.info("SoT-DB tables created successfully")
