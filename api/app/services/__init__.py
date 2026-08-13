"""Application logic, independent of transport.

Nothing in here imports FastAPI: services take plain arguments and return
domain objects, so they can be unit-tested without an HTTP client and reused
from a worker or a script later.
"""

from . import embeddings, rag
from .analysis import AnalysisError, CallAnalyzer, apply_speaker_mappings
from .rag import InvalidRequest, RagAnswer, RagError, Source, answer_question

__all__ = [
    "AnalysisError",
    "CallAnalyzer",
    "InvalidRequest",
    "RagAnswer",
    "RagError",
    "Source",
    "answer_question",
    "apply_speaker_mappings",
    "embeddings",
    "rag",
]
