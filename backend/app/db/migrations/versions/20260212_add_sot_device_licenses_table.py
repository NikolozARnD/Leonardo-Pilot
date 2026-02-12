"""
Add sot_device_licenses table for tracking software/hardware licenses installed on devices.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260212_add_sot_device_licenses_table"
down_revision = "20260210_add_bay_role_to_sot_devices"
branch_labels = None
depends_on = None


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    if not _table_exists("sot_device_licenses"):
        op.create_table(
            "sot_device_licenses",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("device_id", sa.Integer(), nullable=False),
            sa.Column("product_code", sa.String(255), nullable=True),
            sa.Column("model", sa.String(255), nullable=True),
            sa.Column("license_name", sa.String(255), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["device_id"], ["sot_devices.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("idx_sot_device_licenses_device", "sot_device_licenses", ["device_id"])


def downgrade() -> None:
    op.drop_index("idx_sot_device_licenses_device", table_name="sot_device_licenses")
    op.drop_table("sot_device_licenses")
