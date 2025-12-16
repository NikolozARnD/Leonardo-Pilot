import logging
import os
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

logger = logging.getLogger("leonardo.db")

DEFAULT_DATABASE_URL = "postgresql+psycopg2://leonardo:leonardo@localhost:5432/leonardo"


def is_db_enabled() -> bool:
    return os.getenv("USE_DB", "0") == "1"


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    if not is_db_enabled():
        raise RuntimeError("Database requested but USE_DB is not enabled")

    database_url = os.getenv("DATABASE_URL", DEFAULT_DATABASE_URL)
    engine = create_engine(database_url, future=True, pool_pre_ping=True)
    logger.info("Using PostgreSQL backend via %s", database_url)
    return engine


@lru_cache(maxsize=1)
def get_sessionmaker() -> sessionmaker:
    engine = get_engine()
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
