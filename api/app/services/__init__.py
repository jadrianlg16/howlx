"""Application logic, independent of transport.

Nothing in here imports FastAPI: services take plain arguments and return
domain objects, so they can be unit-tested without an HTTP client and reused
from a worker or a script later.
"""

from .analysis import AnalysisError, CallAnalyzer, apply_speaker_mappings

__all__ = ["AnalysisError", "CallAnalyzer", "apply_speaker_mappings"]
