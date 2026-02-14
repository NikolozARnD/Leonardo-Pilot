"""
Add config_file column to sot_devices for storing device configuration file paths.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260214_add_config_file_to_sot_devices"
down_revision = "20260213_add_device_type_size_weight_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sot_devices", sa.Column("config_file", sa.String(512), nullable=True))


def downgrade() -> None:
    op.drop_column("sot_devices", "config_file")
