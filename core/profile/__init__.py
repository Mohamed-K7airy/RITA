"""Rita Living Business Profile & State Persistence (`core/profile` — Owner: خيري)."""

from core.contracts.facts import (
    FACT_KEY_REGISTRY,
    BusinessProfileSnapshot,
    CanonicalFactKey,
    Fact,
)
from core.profile.checkpointer import PostgresCheckpointerFactory
from core.profile.repository import PostgresProfileRepository, VersionedProfileRepository

__all__ = [
    "FACT_KEY_REGISTRY",
    "BusinessProfileSnapshot",
    "CanonicalFactKey",
    "Fact",
    "PostgresCheckpointerFactory",
    "PostgresProfileRepository",
    "VersionedProfileRepository",
]
