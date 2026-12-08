# core/profile
**Owner:** خيري *(أول شخص يسلّم — باقي الفريق يعتمد على الـ Fact Schema والـ Postgres Checkpointer)*

Living Business Profile (`Fact` schema with provenance & version history), PostgreSQL persistence, and LangGraph Postgres Checkpointer.

## Contracts to Implement
- `Fact`, `CanonicalFactKey`, `BusinessProfileSnapshot` in [`core/contracts/facts.py`](../contracts/facts.py)
- `ProfileRepositoryProtocol` & `CheckpointerFactoryProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)

## Starter Files Ready for You
- `repository.py`: Working `VersionedProfileRepository` (audit trail + version increments) + `PostgresProfileRepository` skeleton.
- `checkpointer.py`: `PostgresCheckpointerFactory` wired directly into `OrchestratorDependencies`.

## Acceptance Criteria
1. Every numeric fact stored carries `provenance_type`, `source_ref`, `confidence`, and monotonic `version`.
2. LangGraph session state survives server restarts via PostgreSQL Checkpointer (`AsyncPostgresSaver`).
3. Unit + integration tests pass with `pytest tests/test_team_contracts.py`.
