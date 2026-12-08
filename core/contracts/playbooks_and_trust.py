"""Bilingual Playbook & Trust/Critic contracts (`core/contracts/playbooks_and_trust.py`).

Owners:
  - Playbooks (`core/playbooks`): جشوا
  - Trust & Critic (`core/trust`): أمير
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field

from core.contracts.common import (
    BilingualText,
    Bottleneck,
    BusinessStage,
    Locale,
    ProvenanceType,
)
from core.contracts.optimization import OptimizationModelName


class EvidenceStatus(StrEnum):
    """Explicit, honest evidence classification for every Playbook."""

    FIELD_TESTED = "field_tested"
    BENCHMARK_BACKED = "benchmark_backed"
    HYPOTHESIS = "hypothesis"


class PlaybookLocaleContent(BaseModel):
    """Localized action plan content (strictly 3 executable steps)."""

    title: str = Field(min_length=1)
    why: str = Field(min_length=1)
    steps: list[str] = Field(min_length=3, max_length=3)


class PlaybookWhen(BaseModel):
    """Hard filter conditions for Playbook selection (niche, stage, bottleneck)."""

    stage: list[BusinessStage] = Field(min_length=1)
    bottleneck: list[Bottleneck] = Field(min_length=1)
    channels: list[str] = Field(default_factory=list)


class Playbook(BaseModel):
    """Schema matching `content/playbooks/*.yaml` (15 bilingual playbooks)."""

    id: str = Field(min_length=1)
    version: int = Field(default=1, ge=1)
    niche: list[str] = Field(min_length=1)
    when: PlaybookWhen
    required_facts: list[str] = Field(default_factory=list)
    linked_or_model: OptimizationModelName | None = None
    locales: dict[Locale, PlaybookLocaleContent]
    success_metric: str = Field(min_length=1)
    evidence_status: EvidenceStatus = EvidenceStatus.HYPOTHESIS


class PlaybookFollowUpQuestion(BaseModel):
    """Question returned when a hard-matched Playbook is missing `required_facts`."""

    fact_key: str = Field(min_length=1)
    question: BilingualText


class PlaybookSelectionResult(BaseModel):
    """Output of hard-filtered Playbook selection.

    Rule: If matching playbooks exist for (niche, stage, bottleneck) but their
    `required_facts` are missing from the Living Business Profile, do NOT guess
    or force-select them; return `missing_required_facts` + `follow_up_questions`.
    """

    selected: list[Playbook] = Field(default_factory=list)
    blocked_playbook_ids: list[str] = Field(default_factory=list)
    missing_required_facts: list[str] = Field(default_factory=list)
    follow_up_questions: list[PlaybookFollowUpQuestion] = Field(default_factory=list)


class NumericClaim(BaseModel):
    """Single number extracted from an LLM response and checked against ground truth."""

    raw_text: str
    parsed_value: float
    matched: bool
    matched_source: str | None = None
    provenance_type: ProvenanceType | None = None


class TrustVerificationReport(BaseModel):
    """Output of `core/trust` deterministic numeric verifier + provenance tagger + Critic pass."""

    passed: bool
    verified_numbers: int = Field(ge=0)
    unverified_numbers: int = Field(ge=0)
    badges_attached: bool = True
    claims: list[NumericClaim] = Field(default_factory=list)
    provenance_tags: dict[str, ProvenanceType] = Field(default_factory=dict)
    critic_passed: bool = True
    critic_issues: list[str] = Field(default_factory=list)
    rejection_reason: str | None = None
