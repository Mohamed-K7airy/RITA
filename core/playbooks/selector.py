"""Hard-Filtered Bilingual Playbook Selector (`core/playbooks/selector.py` — Owner: جشوا).

Implements `PlaybookSelectorProtocol` from `core/contracts/protocols.py`:
  1. Hard-filters strictly on `(niche, stage, bottleneck)`.
  2. If a matched playbook has missing `required_facts`, DOES NOT select it —
     instead returns `missing_required_facts` + localized `follow_up_questions`.
  3. Validates every YAML playbook's honest `evidence_status`.
"""

from __future__ import annotations

from pathlib import Path

import yaml

from core.contracts.common import BilingualText
from core.contracts.facts import FACT_KEY_REGISTRY, BusinessProfileSnapshot, CanonicalFactKey
from core.contracts.playbooks_and_trust import (
    EvidenceStatus,
    Playbook,
    PlaybookFollowUpQuestion,
    PlaybookSelectionResult,
)

DEFAULT_PLAYBOOKS_DIR = Path(__file__).resolve().parents[2] / "content" / "playbooks"

_EVIDENCE_PRIORITY: dict[EvidenceStatus, int] = {
    EvidenceStatus.FIELD_TESTED: 0,
    EvidenceStatus.BENCHMARK_BACKED: 1,
    EvidenceStatus.HYPOTHESIS: 2,
}


def load_playbooks_from_dir(directory: Path = DEFAULT_PLAYBOOKS_DIR) -> list[Playbook]:
    """Load and strictly validate all bilingual `*.yaml` playbooks in a directory."""
    if not directory.exists():
        return []
    playbooks: list[Playbook] = []
    for path in sorted(directory.glob("*.yaml")):
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        if raw is None:
            continue
        playbooks.append(Playbook.model_validate(raw))
    return playbooks


def _question_for_fact_key(key: str) -> PlaybookFollowUpQuestion:
    try:
        spec = FACT_KEY_REGISTRY[CanonicalFactKey(key)]
        return PlaybookFollowUpQuestion(
            fact_key=key,
            question=BilingualText(
                en=f"Please provide your {spec.label.en} (`{key}`) to unlock this playbook.",
                ar=f"يرجى تزويدنا بقيمة {spec.label.ar} (`{key}`) لتفعيل خطة العمل بدقة.",
            ),
        )
    except (ValueError, KeyError):
        return PlaybookFollowUpQuestion(
            fact_key=key,
            question=BilingualText(
                en=f"Please provide `{key}` to verify this playbook.",
                ar=f"يرجى تزويدنا بقيمة `{key}` للتحقق من ملاءمة خطة العمل.",
            ),
        )


class RuleBasedPlaybookSelector:
    """Hard-filtering Playbook selector implementing `PlaybookSelectorProtocol`.

    TODO (جشوا):
        1. Author all 15 bilingual YAML playbooks in `content/playbooks/` with explicit,
           honest `evidence_status` (`field_tested | benchmark_backed | hypothesis`).
        2. Add secondary tie-breaking ranking (channel overlap + evidence_status priority)
           among playbooks that pass all hard filters and `required_facts` checks.
    """

    def __init__(self, playbooks_dir: Path = DEFAULT_PLAYBOOKS_DIR) -> None:
        self.playbooks = load_playbooks_from_dir(playbooks_dir)

    def select(
        self,
        *,
        profile: BusinessProfileSnapshot,
        limit: int = 2,
    ) -> PlaybookSelectionResult:
        selected: list[Playbook] = []
        blocked_ids: list[str] = []
        missing_keys: list[str] = []

        for pb in self.playbooks:
            # Strict hard filter on niche, stage, and bottleneck
            if profile.niche not in pb.niche:
                continue
            if profile.stage not in pb.when.stage:
                continue
            if profile.bottleneck not in pb.when.bottleneck:
                continue

            # Check required_facts strictly: missing facts -> return questions instead of selecting!
            missing = [k for k in pb.required_facts if k not in profile.facts]
            if missing:
                blocked_ids.append(pb.id)
                for k in missing:
                    if k not in missing_keys:
                        missing_keys.append(k)
            else:
                selected.append(pb)

        selected.sort(
            key=lambda pb: (_EVIDENCE_PRIORITY.get(pb.evidence_status, 99), pb.id)
        )
        follow_ups = [_question_for_fact_key(k) for k in missing_keys]
        return PlaybookSelectionResult(
            selected=selected[:limit],
            blocked_playbook_ids=blocked_ids,
            missing_required_facts=missing_keys,
            follow_up_questions=follow_ups,
        )
