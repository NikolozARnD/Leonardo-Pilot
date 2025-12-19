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


def upgrade() -> None:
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
    op.drop_table("netbox_device_types")
    op.drop_table("netbox_device_roles")
    op.drop_table("netbox_manufacturers")
    op.drop_table("netbox_racks")
    op.drop_table("netbox_locations")
    op.drop_table("netbox_sites")
