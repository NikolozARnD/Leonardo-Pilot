"""
Add sot_device_snapshots table for storing device visual layout snapshots.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision = "20260215_add_sot_device_snapshots_table"
down_revision = "20260214_add_config_file_to_sot_devices"
branch_labels = None
depends_on = None


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    if not _table_exists("sot_device_snapshots"):
        op.create_table(
            "sot_device_snapshots",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("device_type_id", sa.Integer(), nullable=False),
            sa.Column("data", JSONB, nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["device_type_id"], ["sot_device_types.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("idx_sot_device_snapshots_device_type", "sot_device_snapshots", ["device_type_id"])


def downgrade() -> None:
    op.drop_index("idx_sot_device_snapshots_device_type", table_name="sot_device_snapshots")
    op.drop_table("sot_device_snapshots")
