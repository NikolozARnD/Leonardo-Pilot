"""
Add slot_number column to sot_devices for persisting card slot position within a frame/holder.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260216_add_slot_number_to_sot_devices"
down_revision = "20260215_add_sot_device_snapshots_table"
branch_labels = None
depends_on = None


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = inspector.get_columns(table_name)
    return any(col["name"] == column_name for col in cols)


def upgrade() -> None:
    if not _column_exists("sot_devices", "slot_number"):
        op.add_column(
            "sot_devices",
            sa.Column("slot_number", sa.Integer(), nullable=True),
        )


def downgrade() -> None:
    op.drop_column("sot_devices", "slot_number")
