"""
Add project_id column to sot_cables for per-project cable scoping.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20260210_add_project_id_to_sot_cables"
down_revision = "20241203_fix_netbox_racks_unique_constraint"
branch_labels = None
depends_on = None


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = inspector.get_columns(table_name)
    return any(col["name"] == column_name for col in cols)


def _index_exists(table_name: str, index_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    indexes = {idx["name"] for idx in inspector.get_indexes(table_name)}
    return index_name in indexes


def _constraint_exists(table_name: str, constraint_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    ucs = {uc["name"] for uc in inspector.get_unique_constraints(table_name)}
    return constraint_name in ucs


def upgrade() -> None:
    # Add project_id column if not exists
    if not _column_exists("sot_cables", "project_id"):
        op.add_column(
            "sot_cables",
            sa.Column("project_id", sa.String(255), nullable=True),
        )

    # Add index on project_id
    if not _index_exists("sot_cables", "idx_sot_cables_project_id"):
        op.create_index("idx_sot_cables_project_id", "sot_cables", ["project_id"])

    # Add unique constraint on (project_id, label)
    if not _constraint_exists("sot_cables", "uq_sot_cables_project_label"):
        op.create_unique_constraint(
            "uq_sot_cables_project_label", "sot_cables", ["project_id", "label"]
        )


def downgrade() -> None:
    op.drop_constraint("uq_sot_cables_project_label", "sot_cables", type_="unique")
    op.drop_index("idx_sot_cables_project_id", table_name="sot_cables")
    op.drop_column("sot_cables", "project_id")
