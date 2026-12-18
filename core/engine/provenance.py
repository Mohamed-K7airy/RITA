"""Source references for every number the engine computes.

Every number the engine returns carries the module, function and engine
version that produced it, so core/trust can attach provenance to a number it
finds in a generated answer. `source_ref` strings have the shape
`core.engine.<module>:<function>@<version>`.
"""

from __future__ import annotations

ENGINE_VERSION = "1.0.0"


def source_ref(module: str, function: str) -> str:
    """Return the `source_ref` string for one computed number."""
    return f"core.engine.{module}:{function}@{ENGINE_VERSION}"
