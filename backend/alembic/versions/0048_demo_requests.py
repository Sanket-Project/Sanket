"""Lead capture table for the landing demo form and sign-in's request-access form.

The DemoRequest model and POST /demo-requests existed, but no migration ever
created this table, so every submission failed.

Insert-only for the app role: a lead is PII from someone with no workspace, and
no tenant session has any reason to read one back. RLS is forced and the only
policy permits INSERT; there is no SELECT grant, so the handler inserts without
RETURNING (PostgreSQL needs SELECT rights for that).

Branch note (decision D4, 2026-11-29): this revision sits on 0043 on
feat/fashion-client-journey. The admin-console branch owns 0044-0047. Whichever
branch merges second changes its first new revision's down_revision to the
other branch's head.

Revision ID: 0048
Revises: 0043
"""

from alembic import op

revision = "0048"
down_revision = "0043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """CREATE TABLE demo_requests (
            id uuid PRIMARY KEY,
            name text NOT NULL,
            email text NOT NULL,
            company text NOT NULL,
            industry text NOT NULL,
            tier text,
            message text,
            source text NOT NULL DEFAULT 'landing_demo'
                CHECK (source IN ('landing_demo', 'request_access')),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        )"""
    )
    op.execute("CREATE INDEX ix_demo_requests_created_at ON demo_requests (created_at DESC)")
    op.execute("ALTER TABLE demo_requests ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE demo_requests FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY demo_requests_insert_only ON demo_requests "
        "FOR INSERT TO sanket_app WITH CHECK (true)"
    )
    op.execute("REVOKE ALL ON demo_requests FROM PUBLIC")
    op.execute("REVOKE ALL ON demo_requests FROM sanket_app")
    op.execute("GRANT INSERT ON demo_requests TO sanket_app")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS demo_requests")
