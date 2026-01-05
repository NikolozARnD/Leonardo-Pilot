"""
Add project scoping to NetBox registry tables.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20241115_project_scoped_netbox_registry"
down_revision = "20241106_add_netbox_registry_tables"
branch_labels = None
depends_on = None


def _add_project_column(table: str, slug_constraint: str | None):
    op.add_column(
        table,
        sa.Column("project_id", sa.UUID(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=True),
    )
    op.create_index(f"ix_{table}_project_id", table, ["project_id"])
    # Drop legacy uniques
    op.drop_constraint(f"{table}_netbox_id_key", table, type_="unique")
    if slug_constraint:
        op.drop_constraint(slug_constraint, table, type_="unique")
    # Add project-scoped uniques
    op.create_unique_constraint(f"uq_{table}_project_netbox", table, ["project_id", "netbox_id"])
    if slug_constraint:
        # slug_constraint already encodes the column list (e.g., slug or slug+site_netbox_id)
        if table in ("netbox_locations", "netbox_racks"):
            op.create_unique_constraint(
                f"uq_{table}_project_slug",
                table,
                ["project_id", "slug", "site_netbox_id"],
            )
        else:
            op.create_unique_constraint(
                f"uq_{table}_project_slug",
                table,
                ["project_id", "slug"],
            )


def upgrade() -> None:
    _add_project_column("netbox_sites", "uq_netbox_sites_slug")
    _add_project_column("netbox_locations", "uq_netbox_locations_slug_site")
    _add_project_column("netbox_racks", "uq_netbox_racks_slug_site")
    _add_project_column("netbox_manufacturers", "uq_netbox_manufacturers_slug")
    _add_project_column("netbox_device_roles", "uq_netbox_device_roles_slug")
    _add_project_column("netbox_device_types", "uq_netbox_device_types_slug")


def downgrade() -> None:
    tables = [
        ("netbox_device_types", "uq_netbox_device_types_slug"),
        ("netbox_device_roles", "uq_netbox_device_roles_slug"),
        ("netbox_manufacturers", "uq_netbox_manufacturers_slug"),
        ("netbox_racks", "uq_netbox_racks_slug_site"),
        ("netbox_locations", "uq_netbox_locations_slug_site"),
        ("netbox_sites", "uq_netbox_sites_slug"),
    ]
    for table, slug_constraint in tables:
        op.drop_constraint(f"uq_{table}_project_netbox", table, type_="unique")
        op.drop_constraint(f"uq_{table}_project_slug", table, type_="unique")
        op.drop_index(f"ix_{table}_project_id", table_name=table)
        op.drop_column(table, "project_id")
        # Restore legacy uniqueness
        op.create_unique_constraint(f"{table}_netbox_id_key", table, ["netbox_id"])
        if slug_constraint:
            if table in ("netbox_locations", "netbox_racks"):
                op.create_unique_constraint(slug_constraint, table, ["slug", "site_netbox_id"])
            else:
                op.create_unique_constraint(slug_constraint, table, ["slug"])
