"""Initial Living Business Profile tables + PostgreSQL/Supabase RLS policies.

Revision ID: 0001_living_business_profile
Revises:
Create Date: 2026-12-10
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_living_business_profile"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "businesses",
        sa.Column("business_id", sa.String(length=128), primary_key=True),
        sa.Column("name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("niche", sa.String(length=64), nullable=False, server_default="ecommerce"),
        sa.Column("locale", sa.String(length=8), nullable=False, server_default="en"),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="USD"),
        sa.Column("stage", sa.String(length=32), nullable=False, server_default="growth"),
        sa.Column("bottleneck", sa.String(length=64), nullable=False, server_default="unknown"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )

    op.create_table(
        "business_facts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("fact_id", sa.String(length=64), nullable=False),
        sa.Column(
            "business_id",
            sa.String(length=128),
            sa.ForeignKey("businesses.business_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("key", sa.String(length=128), nullable=False),
        sa.Column("value_num", sa.Float(), nullable=True),
        sa.Column("value_text", sa.Text(), nullable=True),
        sa.Column("unit", sa.String(length=32), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=True),
        sa.Column("provenance_type", sa.String(length=32), nullable=False),
        sa.Column("source_ref", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="1.0"),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.UniqueConstraint("business_id", "key", "version", name="uq_business_facts_biz_key_ver"),
    )
    op.create_index("ix_business_facts_fact_id", "business_facts", ["fact_id"])
    op.create_index("ix_business_facts_business_id", "business_facts", ["business_id"])
    op.create_index(
        "ix_business_facts_biz_key_ver",
        "business_facts",
        ["business_id", "key", "version"],
    )

    # Enable PostgreSQL / Supabase Row-Level Security (RLS) for strict tenant isolation
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE business_facts ENABLE ROW LEVEL SECURITY;")
        op.execute(
            """
            CREATE POLICY businesses_tenant_isolation ON businesses
                USING (
                    current_setting('app.current_business_id', true) IS NULL
                    OR current_setting('app.current_business_id', true) = ''
                    OR business_id = current_setting('app.current_business_id', true)
                )
                WITH CHECK (
                    current_setting('app.current_business_id', true) IS NULL
                    OR current_setting('app.current_business_id', true) = ''
                    OR business_id = current_setting('app.current_business_id', true)
                );
            """
        )
        op.execute(
            """
            CREATE POLICY business_facts_tenant_isolation ON business_facts
                USING (
                    current_setting('app.current_business_id', true) IS NULL
                    OR current_setting('app.current_business_id', true) = ''
                    OR business_id = current_setting('app.current_business_id', true)
                )
                WITH CHECK (
                    current_setting('app.current_business_id', true) IS NULL
                    OR current_setting('app.current_business_id', true) = ''
                    OR business_id = current_setting('app.current_business_id', true)
                );
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS business_facts_tenant_isolation ON business_facts;")
        op.execute("DROP POLICY IF EXISTS businesses_tenant_isolation ON businesses;")
    op.drop_index("ix_business_facts_biz_key_ver", table_name="business_facts")
    op.drop_index("ix_business_facts_business_id", table_name="business_facts")
    op.drop_index("ix_business_facts_fact_id", table_name="business_facts")
    op.drop_table("business_facts")
    op.drop_table("businesses")
