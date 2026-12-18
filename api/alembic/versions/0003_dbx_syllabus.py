"""allow the dbx syllabus in final attempts

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-18 15:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "final_attempts"
NAME = "ck_final_attempts_syllabus"


def upgrade() -> None:
    """Upgrade schema: add 'dbx' to the allowed syllabi."""
    op.drop_constraint(op.f(NAME), TABLE, type_="check")
    op.create_check_constraint(op.f(NAME), TABLE, "syllabus IN ('de', 'ops', 'dbx')")


def downgrade() -> None:
    """Downgrade schema: dbx attempts must be gone before the old rule comes back."""
    op.execute("DELETE FROM final_attempts WHERE syllabus = 'dbx'")
    op.drop_constraint(op.f(NAME), TABLE, type_="check")
    op.create_check_constraint(op.f(NAME), TABLE, "syllabus IN ('de', 'ops')")
