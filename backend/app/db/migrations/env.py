from __future__ import annotations

import os
import sys
import configparser
import logging
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import engine_from_config, pool

# Ensure the backend package is importable when Alembic runs standalone
BACKEND_DIR = Path(__file__).resolve().parents[3]
if str(BACKEND_DIR) not in sys.path:
    sys.path.append(str(BACKEND_DIR))

from app.db.models import Base  # noqa: E402

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

database_url = os.getenv("DATABASE_URL")
if not database_url:
    raise RuntimeError("DATABASE_URL must be set to run migrations")

config.set_main_option("sqlalchemy.url", database_url)


def _configure_logging() -> None:
    """Configure Alembic logging safely."""
    config_file = config.config_file_name

    if not config_file:
        logging.basicConfig(level=logging.INFO)
        return

    config_path = Path(config_file)
    if not config_path.is_file():
        logging.basicConfig(level=logging.INFO)
        return

    parser = configparser.ConfigParser()
    try:
        with config_path.open() as file_handle:
            parser.read_file(file_handle)
    except OSError:
        logging.basicConfig(level=logging.INFO)
        return

    required_sections = {"loggers", "handlers", "formatters"}
    if not required_sections.issubset(parser.sections()):
        logging.basicConfig(level=logging.INFO)
        return

    # Ensure the logging configuration has the expected "keys" entries before
    # attempting to configure logging. Missing entries would otherwise cause
    # logging.config.fileConfig() to raise a KeyError and abort Alembic setup.
    if not all(parser.has_option(section, "keys") for section in required_sections):
        logging.basicConfig(level=logging.INFO)
        return

    if not all(parser.get(section, "keys").strip() for section in required_sections):
        logging.basicConfig(level=logging.INFO)
        return

    try:
        fileConfig(config_file)
    except Exception:  # pragma: no cover - defensive fallback for misconfigured files
        logging.basicConfig(level=logging.INFO)


_configure_logging()

# add your model's MetaData object here
# for 'autogenerate' support
# from myapp import mymodel
# target_metadata = mymodel.Base.metadata
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""

    url = config.get_main_option("sqlalchemy.url")
    if not url:
        url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL must be set to run migrations")

    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""

    connectable = engine_from_config(
        config.get_section(config.config_ini_section),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            compare_server_default=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
