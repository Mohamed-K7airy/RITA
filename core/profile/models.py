"""SQLAlchemy 2.0 Async ORM models for Living Business Profile (`core/profile/models.py`).

Owner: محمد خيري (`core/profile`).
Tables:
  - `businesses`: Tenant/business core metadata (locale, currency, niche, stage, bottleneck).
  - `business_facts`: Append-only versioned facts with mandatory provenance & unique
    `(business_id, key, version)` constraint.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

from sqlalchemy import (
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class ProfileBase(DeclarativeBase):
    """Declarative base for Rita Living Business Profile tables."""


class BusinessORM(ProfileBase):
    """Core business profile row (one row per business_id / tenant)."""

    __tablename__ = "businesses"

    business_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    niche: Mapped[str] = mapped_column(String(64), default="ecommerce", nullable=False)
    locale: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="USD", nullable=False)
    stage: Mapped[str] = mapped_column(String(32), default="growth", nullable=False)
    bottleneck: Mapped[str] = mapped_column(String(64), default="unknown", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )


class BusinessFactORM(ProfileBase):
    """Append-only versioned business fact row with mandatory provenance."""

    __tablename__ = "business_facts"
    __table_args__ = (
        UniqueConstraint("business_id", "key", "version", name="uq_business_facts_biz_key_ver"),
        Index("ix_business_facts_biz_key_ver", "business_id", "key", "version"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fact_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    business_id: Mapped[str] = mapped_column(
        String(128),
        ForeignKey("businesses.business_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    key: Mapped[str] = mapped_column(String(128), nullable=False)
    # Numeric values are stored in `value_num`; text facts are stored in `value_text`.
    value_num: Mapped[float | None] = mapped_column(Float, nullable=True)
    value_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    currency: Mapped[str | None] = mapped_column(String(8), nullable=True)
    provenance_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_ref: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    as_of: Mapped[date] = mapped_column(Date, default=date.today, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
