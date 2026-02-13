"""
Add physical size, canvas size, and weight fields to sot_device_types.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260213_add_device_type_size_weight_fields"
down_revision = "20260212_add_sot_licenses_catalog_table"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sot_device_types", sa.Column("physical_width", sa.Float(), nullable=True))
    op.add_column("sot_device_types", sa.Column("physical_height", sa.Float(), nullable=True))
    op.add_column("sot_device_types", sa.Column("canvas_width", sa.Float(), nullable=True))
    op.add_column("sot_device_types", sa.Column("canvas_height", sa.Float(), nullable=True))
    op.add_column("sot_device_types", sa.Column("weight", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("sot_device_types", "weight")
    op.drop_column("sot_device_types", "canvas_height")
    op.drop_column("sot_device_types", "canvas_width")
    op.drop_column("sot_device_types", "physical_height")
    op.drop_column("sot_device_types", "physical_width")
