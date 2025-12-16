"""
Add netbox_object_type to ports

This migration adds the missing netbox_object_type column to keep the
schema aligned with the SQLAlchemy Port model.

Raw SQL fallback:
    ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_type VARCHAR;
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
    """Add nullable netbox_object_type column to ports."""
    with op.batch_alter_table("ports") as batch_op:
        batch_op.add_column(sa.Column("netbox_object_type", sa.String(), nullable=True))


def downgrade() -> None:
    """Remove netbox_object_type column from ports."""
    with op.batch_alter_table("ports") as batch_op:
        batch_op.drop_column("netbox_object_type")
