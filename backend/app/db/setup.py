from __future__ import annotations

import logging
import time
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from .engine import get_engine, is_db_enabled
from .models import Base

logger = logging.getLogger("leonardo.db")

ALEMBIC_INI_PATH = Path(__file__).resolve().parents[2] / "alembic.ini"
MIGRATIONS_PATH = Path(__file__).resolve().parent / "migrations"


def init_db() -> None:
    """Ensure the database schema is current when USE_DB is enabled."""
    if not is_db_enabled():
        logger.info("Database backend disabled; skipping table creation")
        return

    attempts = 5
    delay_seconds = 2

    for attempt in range(1, attempts + 1):
        try:
            run_db_migrations()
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


def run_db_migrations() -> None:
    """Run Alembic migrations using the configured database engine."""
    if not is_db_enabled():
        raise RuntimeError("USE_DB must be enabled to run database migrations")

    engine = get_engine()
    _ensure_base_schema(engine)
    _run_migrations(engine)
    logger.info("Database schema ensured via Alembic migrations")


def _ensure_base_schema(engine: Engine) -> None:
    inspector = inspect(engine)
    existing_tables = inspector.get_table_names()

    if not existing_tables:
        logger.info("No database tables detected; creating baseline schema from models")
        Base.metadata.create_all(engine)


def _get_alembic_config(engine: Engine) -> Config:
    alembic_cfg = Config(str(ALEMBIC_INI_PATH))
    alembic_cfg.set_main_option("script_location", str(MIGRATIONS_PATH))
    alembic_cfg.set_main_option("version_locations", str(MIGRATIONS_PATH / "versions"))
    alembic_cfg.set_main_option("sqlalchemy.url", str(engine.url))
    return alembic_cfg


def _run_migrations(engine: Engine) -> None:
    alembic_cfg = _get_alembic_config(engine)

    with engine.begin() as connection:
        alembic_cfg.attributes["connection"] = connection
        command.upgrade(alembic_cfg, "head")
