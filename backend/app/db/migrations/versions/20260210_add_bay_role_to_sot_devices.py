"""
Add bay_role and bay_capacity columns to sot_devices for device-level frame/holder/card/module designation.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260210_add_bay_role_to_sot_devices"
down_revision = "20260210_add_project_id_to_sot_cables"
branch_labels = None
depends_on = None


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = inspector.get_columns(table_name)
    return any(col["name"] == column_name for col in cols)


def upgrade() -> None:
    if not _column_exists("sot_devices", "bay_role"):
        op.add_column(
            "sot_devices",
            sa.Column("bay_role", sa.String(50), nullable=True),
        )
    if not _column_exists("sot_devices", "bay_capacity"):
        op.add_column(
            "sot_devices",
            sa.Column("bay_capacity", sa.Integer(), nullable=True),
        )


def downgrade() -> None:
    op.drop_column("sot_devices", "bay_capacity")
    op.drop_column("sot_devices", "bay_role")
