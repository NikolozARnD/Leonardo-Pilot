"""
Expand ``alembic_version.version_num`` length

This migration widens the ``version_num`` column so longer Alembic revision
identifiers (e.g. ``20240530_add_netbox_object_type_to_ports``) fit without
truncation errors.
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.engine.reflection import Inspector

# revision identifiers, used by Alembic.
revision = "20241004_expand_alembic_version_num_length"
down_revision = "20240905_ensure_ports_netbox_columns"
branch_labels = None
depends_on = None

TARGET_LENGTH = 255
ORIGINAL_LENGTH = 32


def _get_version_column(inspector: Inspector) -> dict | None:
    if not inspector.has_table("alembic_version"):
        return None

    for column in inspector.get_columns("alembic_version"):
        if column["name"] == "version_num":
            return column

    return None


def upgrade() -> None:
    """Widen ``alembic_version.version_num`` when it is shorter than TARGET_LENGTH."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    version_col = _get_version_column(inspector)

    if version_col is None:
        return

    length = getattr(version_col["type"], "length", None)

    if length is None or length >= TARGET_LENGTH:
        return

    op.alter_column(
        "alembic_version",
        "version_num",
        existing_type=sa.String(length=length),
        existing_nullable=False,
        type_=sa.String(length=TARGET_LENGTH),
    )


def downgrade() -> None:
    """
    Attempt to revert ``version_num`` back to its original length.

    Downgrade only proceeds when existing revision identifiers fit within the
    original 32-character limit to avoid truncating data.
    """
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    version_col = _get_version_column(inspector)

    if version_col is None:
        return

    length = getattr(version_col["type"], "length", None)

    if length is None or length <= ORIGINAL_LENGTH:
        return

    max_len = bind.execute(sa.text("SELECT MAX(char_length(version_num)) FROM alembic_version")).scalar()

    if max_len is None or max_len <= ORIGINAL_LENGTH:
        op.alter_column(
            "alembic_version",
            "version_num",
            existing_type=sa.String(length=length),
            existing_nullable=False,
            type_=sa.String(length=ORIGINAL_LENGTH),
        )
