"""Migrate existing JSON projects into the PostgreSQL backend.

Usage:
    USE_DB=1 DATABASE_URL=postgresql+psycopg2://... python -m backend.app.scripts.migrate_json_to_db
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path

from backend.app.config.projects_store import PROJECTS_DIR, ensure_projects_dir
from backend.app.db.engine import get_sessionmaker
from backend.app.db.repositories.projects_repo import ProjectsRepository
from backend.app.db.setup import init_db
from backend.app.projects import _normalize_project

logger = logging.getLogger("leonardo.migrate")
logging.basicConfig(level=logging.INFO)


def iter_project_files() -> list[Path]:
    ensure_projects_dir()
    files = list(PROJECTS_DIR.glob("*.leonardo.json"))
    files += [p for p in PROJECTS_DIR.glob("*.json") if not str(p).endswith(".leonardo.json")]
    return files


def load_project_from_file(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as fh:
        payload = json.load(fh)
    if not isinstance(payload, dict):
        raise ValueError(f"Invalid payload in {path}")
    payload.setdefault("id", path.stem.replace(".leonardo", ""))
    payload.setdefault("version", 1)
    return _normalize_project(payload)


def main() -> None:
    os.environ.setdefault("USE_DB", "1")
    init_db()
    SessionLocal = get_sessionmaker()
    repo = ProjectsRepository()

    files = iter_project_files()
    if not files:
        logger.info("No project files found under %s", PROJECTS_DIR)
        return

    with SessionLocal() as session:
        for path in files:
            try:
                project = load_project_from_file(path)
                repo.upsert_project(session, project)
                logger.info("Migrated %s", path.name)
            except Exception as exc:  # pragma: no cover - defensive
                logger.error("Failed to migrate %s: %s", path, exc)
        session.commit()


if __name__ == "__main__":
    main()
