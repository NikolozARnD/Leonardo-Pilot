# backend/app/sotdb/setup.py
"""
Database setup for SoT-DB tables.

Handles both initial table creation and schema migrations for columns
added to models after the tables were originally created.
"""

from __future__ import annotations

import logging
import os

from sqlalchemy import inspect as sa_inspect, text

logger = logging.getLogger("leonardo.sotdb.setup")


def _fix_device_fk_cascades(engine):
    """Change CASCADE foreign keys on sot_devices to RESTRICT.

    Earlier versions of the schema used ``ondelete="CASCADE"`` for the
    device_type_id, role_id, and site_id columns on sot_devices.  This caused
    deleting a device *type* (or role / site) to silently cascade-delete every
    device that referenced it.  The correct behaviour is RESTRICT so the DB
    refuses to delete a parent row while children still reference it.
    """
    # Map: (table, column, constraint_prefix) → desired ondelete action
    fixes = [
        ("sot_devices", "device_type_id", "sot_device_types", "RESTRICT"),
        ("sot_devices", "role_id", "sot_device_roles", "RESTRICT"),
        ("sot_devices", "site_id", "sot_sites", "RESTRICT"),
    ]

    with engine.begin() as conn:
        for table, column, ref_table, action in fixes:
            # Find the current FK constraint name for this column
            rows = conn.execute(text(
                "SELECT tc.constraint_name, rc.delete_rule "
                "FROM information_schema.table_constraints tc "
                "JOIN information_schema.key_column_usage kcu "
                "  ON tc.constraint_name = kcu.constraint_name "
                "JOIN information_schema.referential_constraints rc "
                "  ON tc.constraint_name = rc.constraint_name "
                "WHERE tc.table_name = :table "
                "  AND kcu.column_name = :col "
                "  AND tc.constraint_type = 'FOREIGN KEY'"
            ), {"table": table, "col": column}).fetchall()

            for constraint_name, delete_rule in rows:
                if delete_rule == action:
                    continue  # already correct
                logger.info(
                    "Fixing FK %s.%s: %s → %s (constraint %s)",
                    table, column, delete_rule, action, constraint_name,
                )
                conn.execute(text(
                    f'ALTER TABLE "{table}" DROP CONSTRAINT "{constraint_name}"'
                ))
                conn.execute(text(
                    f'ALTER TABLE "{table}" ADD CONSTRAINT "{constraint_name}" '
                    f'FOREIGN KEY ("{column}") REFERENCES "{ref_table}" (id) '
                    f"ON DELETE {action}"
                ))


def _add_missing_columns(engine, metadata):
    """Compare model columns with actual DB columns and add any missing ones.

    `create_all` only creates new tables — it never adds columns to existing
    tables.  This helper bridges that gap so we don't need a full migration
    framework like Alembic.
    """
    inspector = sa_inspect(engine)
    existing_tables = set(inspector.get_table_names())

    for table in metadata.sorted_tables:
        if table.name not in existing_tables:
            continue  # will be created by create_all

        existing_cols = {c["name"] for c in inspector.get_columns(table.name)}

        for col in table.columns:
            if col.name in existing_cols:
                continue

            # Build ALTER TABLE ... ADD COLUMN statement
            col_type = col.type.compile(engine.dialect)
            nullable = "NULL" if col.nullable else "NOT NULL"
            default = ""
            if col.server_default is not None:
                default = f" DEFAULT {col.server_default.arg}"
            elif col.default is not None and col.default.is_scalar:
                val = col.default.arg
                if isinstance(val, str):
                    default = f" DEFAULT '{val}'"
                elif isinstance(val, bool):
                    default = f" DEFAULT {'true' if val else 'false'}"
                else:
                    default = f" DEFAULT {val}"

            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col_type} {nullable}{default}'
            logger.info("Adding missing column: %s.%s (%s)", table.name, col.name, col_type)
            with engine.begin() as conn:
                conn.execute(text(ddl))


def _seed_default_roles(engine):
    """Insert default device roles if they don't already exist."""
    from sqlalchemy.orm import Session as OrmSession

    from .models import SotDeviceRole
    from ..sotdb.router import DEFAULT_ROLES

    with OrmSession(engine) as session:
        for name, slug, color in DEFAULT_ROLES:
            existing = session.query(SotDeviceRole).filter_by(slug=slug).first()
            if existing:
                # Ensure the is_default flag is set on pre-existing matches
                if not existing.is_default:
                    existing.is_default = True
                continue
            role = SotDeviceRole(
                name=name,
                slug=slug,
                color=color,
                is_default=True,
            )
            session.add(role)
            logger.info("Seeded default role: %s (%s)", name, slug)
        session.commit()


def _migrate_port_unique_constraints(engine):
    """Migrate port unique constraints to include direction column.

    Old constraints: (device_id, name) — prevented same-name IN + OUT ports.
    New constraints: (device_id, name, direction) — allows same name with
    different directions on the same device.
    """
    migrations = [
        ("sot_interfaces", "uq_sot_interfaces_device_name", "uq_sot_interfaces_device_name_dir", ["device_id", "name", "direction"]),
        ("sot_rear_ports", "uq_sot_rear_ports_device_name", "uq_sot_rear_ports_device_name_dir", ["device_id", "name", "direction"]),
        ("sot_front_ports", "uq_sot_front_ports_device_name", "uq_sot_front_ports_device_name_dir", ["device_id", "name", "direction"]),
    ]
    inspector = sa_inspect(engine)
    for table, old_name, new_name, cols in migrations:
        if table not in inspector.get_table_names():
            continue
        existing = {c["name"] for c in inspector.get_unique_constraints(table)}
        if new_name in existing:
            continue  # already migrated
        with engine.begin() as conn:
            if old_name in existing:
                conn.execute(text(f'ALTER TABLE "{table}" DROP CONSTRAINT "{old_name}"'))
                logger.info("Dropped old constraint %s on %s", old_name, table)
            col_list = ", ".join(f'"{c}"' for c in cols)
            conn.execute(text(f'ALTER TABLE "{table}" ADD CONSTRAINT "{new_name}" UNIQUE ({col_list})'))
            logger.info("Added new constraint %s on %s", new_name, table)


def init_sotdb():
    """Initialize SoT-DB tables in the database."""
    USE_DB = os.getenv("USE_DB", "0") == "1"
    if not USE_DB:
        logger.info("SoT-DB initialization skipped (USE_DB=0)")
        return

    from ..db.engine import get_engine
    from .models import SotBase

    engine = get_engine()

    # Add any columns that exist in models but not in the DB
    logger.info("Checking for missing columns...")
    try:
        _add_missing_columns(engine, SotBase.metadata)
    except Exception as exc:
        logger.warning("Column migration check failed (non-fatal): %s", exc)

    logger.info("Creating SoT-DB tables...")
    SotBase.metadata.create_all(engine)
    logger.info("SoT-DB tables created successfully")

    # Migrate port unique constraints to include direction
    logger.info("Checking port unique constraints...")
    try:
        _migrate_port_unique_constraints(engine)
    except Exception as exc:
        logger.warning("Port constraint migration failed (non-fatal): %s", exc)

    # Fix dangerous CASCADE foreign keys on sot_devices → RESTRICT
    logger.info("Checking device FK cascade rules...")
    try:
        _fix_device_fk_cascades(engine)
    except Exception as exc:
        logger.warning("FK cascade fix failed (non-fatal): %s", exc)

    # Seed default roles
    logger.info("Seeding default device roles...")
    try:
        _seed_default_roles(engine)
    except Exception as exc:
        logger.warning("Default role seeding failed (non-fatal): %s", exc)
