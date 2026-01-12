"""Fix NetBox racks unique constraint to use netbox_id per project."""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20241203_fix_netbox_racks_unique_constraint"
down_revision = "20241115_project_scoped_netbox_registry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(
        "uq_netbox_racks_project_slug",
        "netbox_racks",
        type_="unique",
    )
    op.drop_constraint(
        "uq_netbox_racks_project_netbox",
        "netbox_racks",
        type_="unique",
    )
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conname = 'uq_netbox_racks_project_netbox_id'
            ) THEN
                ALTER TABLE netbox_racks
                ADD CONSTRAINT uq_netbox_racks_project_netbox_id
                UNIQUE (project_id, netbox_id);
            END IF;
        END
        $$;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conname = 'uq_netbox_racks_project_netbox_id'
            ) THEN
                ALTER TABLE netbox_racks
                DROP CONSTRAINT uq_netbox_racks_project_netbox_id;
            END IF;
        END
        $$;
        """
    )
    op.create_unique_constraint(
        "uq_netbox_racks_project_netbox",
        "netbox_racks",
        ["project_id", "netbox_id"],
    )
    op.create_unique_constraint(
        "uq_netbox_racks_project_slug",
        "netbox_racks",
        ["project_id", "slug", "site_netbox_id"],
    )
