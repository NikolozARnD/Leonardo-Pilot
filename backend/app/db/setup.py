from __future__ import annotations

import logging
import os
import socket
import time
from pathlib import Path

import psycopg2
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text

from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.engine.url import make_url

from psycopg2 import OperationalError as PsycopgOperationalError

from .engine import DEFAULT_DATABASE_URL, get_engine, is_db_enabled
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
        except (OperationalError, PsycopgOperationalError) as exc:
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

    _run_db_preflight()
    engine = get_engine()
    _ensure_base_schema(engine)
    _ensure_alembic_version_column(engine)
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


def _ensure_alembic_version_column(engine: Engine) -> None:
    target_length = 255

    with engine.begin() as connection:
        inspector = inspect(connection)

        if not inspector.has_table("alembic_version"):
            connection.execute(
                text(
                    "CREATE TABLE alembic_version (version_num VARCHAR(255) PRIMARY KEY)"
                )
            )
            logger.info("Ensured alembic_version.version_num length >= 255")
            return

        version_col = None
        for column in inspector.get_columns("alembic_version"):
            if column["name"] == "version_num":
                version_col = column
                break

        length = getattr(version_col["type"], "length", None) if version_col else None

        if length is None or length < target_length:
            connection.execute(
                text(
                    "ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(255)"
                )
            )

    logger.info("Ensured alembic_version.version_num length >= 255")


def _run_db_preflight() -> None:
    database_url = os.getenv("DATABASE_URL", DEFAULT_DATABASE_URL)
    url = make_url(database_url)
    password = url.password or ""
    redacted_url = url.set(password="***")

    logger.info("DB preflight: DATABASE_URL=%s", redacted_url)
    logger.info(
        "DB preflight: host=%s port=%s db=%s user=%s",
        url.host,
        url.port,
        url.database,
        url.username,
    )
    logger.info("DB preflight: password length=%s", len(password))

    try:
        addr_info = socket.getaddrinfo(
            url.host, url.port or 5432, proto=socket.IPPROTO_TCP
        )
        logger.info(
            "DB preflight: socket.getaddrinfo(%s, %s) -> %s",
            url.host,
            url.port or 5432,
            addr_info,
        )
    except socket.gaierror as exc:
        logger.warning(
            "DB preflight: socket.getaddrinfo(%s, %s) failed: %s",
            url.host,
            url.port or 5432,
            exc,
        )

    conn = None

    try:
        conn = psycopg2.connect(
            host=url.host,
            port=url.port or 5432,
            user=url.username,
            password=password,
            dbname=url.database,
            connect_timeout=5,
        )
        with conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        logger.info("DB preflight: direct psycopg2 connect + SELECT 1 succeeded")
    except Exception as exc:  # pragma: no cover - startup diagnostics only
        logger.error("DB preflight: direct psycopg2 connect failed: %s", exc)
        raise
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
