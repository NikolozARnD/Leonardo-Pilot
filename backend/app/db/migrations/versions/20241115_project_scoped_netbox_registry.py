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


def _column_exists(table_name: str, column_name: str) -> bool:
    """Return True if the given column already exists on the table in the current DB."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = inspector.get_columns(table_name)
    return any(col["name"] == column_name for col in cols)


def _add_project_column(table: str, slug_constraint: str | None):
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _column_exists(table, "project_id"):
        op.add_column(
            table,
            sa.Column("project_id", sa.UUID(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=True),
        )

    indexes = {idx["name"] for idx in inspector.get_indexes(table)}
    project_index_name = f"ix_{table}_project_id"
    if project_index_name not in indexes:
        op.create_index(project_index_name, table, ["project_id"])

    existing_ucs = {uc["name"] for uc in inspector.get_unique_constraints(table)}

    # Drop legacy uniques
    legacy_netbox_uc = f"{table}_netbox_id_key"
    if legacy_netbox_uc in existing_ucs:
        op.drop_constraint(legacy_netbox_uc, table, type_="unique")
        existing_ucs.discard(legacy_netbox_uc)

    if slug_constraint and slug_constraint in existing_ucs:
        op.drop_constraint(slug_constraint, table, type_="unique")
        existing_ucs.discard(slug_constraint)

    # Add project-scoped uniques
    project_netbox_uc = f"uq_{table}_project_netbox"
    if project_netbox_uc not in existing_ucs:
        op.create_unique_constraint(project_netbox_uc, table, ["project_id", "netbox_id"])

    project_slug_uc = f"uq_{table}_project_slug"
    if slug_constraint and project_slug_uc not in existing_ucs:
        # slug_constraint already encodes the column list (e.g., slug or slug+site_netbox_id)
        if table in ("netbox_locations", "netbox_racks"):
            op.create_unique_constraint(
                project_slug_uc,
                table,
                ["project_id", "slug", "site_netbox_id"],
            )
        else:
            op.create_unique_constraint(
                project_slug_uc,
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
