"""
Create NetBox registry tables
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "20241106_add_netbox_registry_tables"
down_revision = "20240905_ensure_ports_netbox_columns"
branch_labels = None
depends_on = None


def _table_exists(table_name: str) -> bool:
    """Return True if the given table already exists in the current DB."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    if not _table_exists("netbox_sites"):
        op.create_table(
            "netbox_sites",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", name="uq_netbox_sites_slug"),
        )

    if not _table_exists("netbox_locations"):
        op.create_table(
            "netbox_locations",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("site_netbox_id", sa.Integer(), nullable=True),
            sa.Column("site_slug", sa.String(), nullable=True),
            sa.Column("site_name", sa.String(), nullable=True),
            sa.Column("parent_netbox_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", "site_netbox_id", name="uq_netbox_locations_slug_site"),
        )

    if not _table_exists("netbox_racks"):
        op.create_table(
            "netbox_racks",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("site_netbox_id", sa.Integer(), nullable=True),
            sa.Column("location_netbox_id", sa.Integer(), nullable=True),
            sa.Column("u_height", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", "site_netbox_id", name="uq_netbox_racks_slug_site"),
        )

    if not _table_exists("netbox_manufacturers"):
        op.create_table(
            "netbox_manufacturers",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", name="uq_netbox_manufacturers_slug"),
        )

    if not _table_exists("netbox_device_roles"):
        op.create_table(
            "netbox_device_roles",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("color", sa.String(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", name="uq_netbox_device_roles_slug"),
        )

    if not _table_exists("netbox_device_types"):
        op.create_table(
            "netbox_device_types",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("netbox_id", sa.Integer(), nullable=False, unique=True),
            sa.Column("model", sa.String(), nullable=False),
            sa.Column("slug", sa.String(), nullable=True),
            sa.Column("manufacturer_netbox_id", sa.Integer(), nullable=True),
            sa.Column("manufacturer_name", sa.String(), nullable=True),
            sa.Column("manufacturer_slug", sa.String(), nullable=True),
            sa.Column("u_height", sa.Integer(), nullable=True),
            sa.Column("subdevice_role", sa.String(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column(
                "updated_at",
                sa.TIMESTAMP(timezone=True),
                server_default=sa.func.now(),
                onupdate=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("slug", name="uq_netbox_device_types_slug"),
        )


def downgrade() -> None:
    if _table_exists("netbox_device_types"):
        op.drop_table("netbox_device_types")
    if _table_exists("netbox_device_roles"):
        op.drop_table("netbox_device_roles")
    if _table_exists("netbox_manufacturers"):
        op.drop_table("netbox_manufacturers")
    if _table_exists("netbox_racks"):
        op.drop_table("netbox_racks")
    if _table_exists("netbox_locations"):
        op.drop_table("netbox_locations")
    if _table_exists("netbox_sites"):
        op.drop_table("netbox_sites")
