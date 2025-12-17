"""
Add NetBox tracking fields to ports

This migration adds the nullable ``netbox_object_type`` and
``netbox_object_id`` columns so the database schema matches the SQLAlchemy
Port model.

Raw SQL fallback:
    ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_type VARCHAR;
    ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_id INTEGER;
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20240530_add_netbox_object_type_to_ports"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add nullable NetBox tracking columns to ports."""
    op.execute(
        "ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_type VARCHAR"
    )
    op.execute(
        "ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_id INTEGER"
    )


def downgrade() -> None:
    """Remove NetBox tracking columns from ports."""
    with op.batch_alter_table("ports") as batch_op:
        batch_op.drop_column("netbox_object_id")
        batch_op.drop_column("netbox_object_type")
