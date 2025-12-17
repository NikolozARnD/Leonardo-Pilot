"""
Ensure NetBox tracking columns exist on ports

This migration defensively adds the nullable ``netbox_object_type`` and
``netbox_object_id`` columns if they are missing so the database schema matches
the SQLAlchemy Port model.
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20240905_ensure_ports_netbox_columns"
down_revision = "20240530_add_netbox_object_type_to_ports"
branch_labels = None
depends_on = None


def _add_column_if_missing(table_name: str, column: sa.Column) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table(table_name):
        return

    existing_columns = {col.get("name") for col in inspector.get_columns(table_name)}

    if column.name in existing_columns:
        return

    with op.batch_alter_table(table_name) as batch_op:
        batch_op.add_column(column)


def _drop_column_if_present(table_name: str, column_name: str) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table(table_name):
        return

    existing_columns = {col.get("name") for col in inspector.get_columns(table_name)}

    if column_name not in existing_columns:
        return

    with op.batch_alter_table(table_name) as batch_op:
        batch_op.drop_column(column_name)


def upgrade() -> None:
    """Add NetBox tracking columns if they do not yet exist."""
    _add_column_if_missing("ports", sa.Column("netbox_object_type", sa.String(), nullable=True))
    _add_column_if_missing("ports", sa.Column("netbox_object_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    """Remove NetBox tracking columns if present."""
    _drop_column_if_present("ports", "netbox_object_id")
    _drop_column_if_present("ports", "netbox_object_type")
