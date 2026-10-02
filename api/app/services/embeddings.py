"""Sentence embeddings for retrieval.

Wraps a single `sentence-transformers` model. Three things this fixes:

**The model is loaded once.** The previous code constructed an ``Embeddings``
object per RAG request, and each construction re-read the model from disk. On
CPU that is seconds of pure overhead on every question. It is now a
process-wide singleton behind a lock.

**Loading and encoding happen off the event loop.** Both are heavy synchronous
CPU work; run inline in an async handler they froze the whole service.

**Pinecone is gone from this path.** The old ``Embeddings.__init__`` raised
``ValueError("PINECONE_KEY environment variable is required")`` before it would
even load the local model — yet retrieval ranks in-process with cosine
similarity and never queries the index. A paid credential was required for a
code path that did not use it.

The corpus here is small — the calls a user explicitly selects — so exact
in-memory cosine similarity is the right tool. A vector database earns its
place when the corpus outgrows memory, and pgvector is already available in the
compose stack for that day.
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Sequence

import numpy as np

from ..providers.base import run_blocking

logger = logging.getLogger(__name__)

#: Small, fast, and good enough for short conversational passages.
DEFAULT_MODEL_NAME = os.getenv("EMBEDDING_MODEL", "intfloat/e5-small-v2")

# The e5 family is trained with asymmetric prefixes and degrades noticeably
# without them: questions must be embedded as "query:", corpus text as
# "passage:". The previous implementation embedded both sides bare, so every
# similarity score was computed in the wrong regime.
_QUERY_PREFIX = "query: "
_PASSAGE_PREFIX = "passage: "

_model = None
_model_lock = asyncio.Lock()


async def _get_model():
    """Load the model once, and only once, even under concurrent first requests."""
    global _model
    if _model is not None:
        return _model

    async with _model_lock:
        if _model is None:  # re-check: another coroutine may have won the race
            from sentence_transformers import SentenceTransformer

            logger.info("Loading embedding model %s", DEFAULT_MODEL_NAME)
            _model = await run_blocking(SentenceTransformer, DEFAULT_MODEL_NAME)
            logger.info("Embedding model ready")
    return _model


async def embed_passages(texts: Sequence[str]) -> np.ndarray:
    """Embed corpus text for retrieval. Returns an ``(n, dim)`` array."""
    if not texts:
        return np.empty((0, 0), dtype=np.float32)
    model = await _get_model()
    prefixed = [f"{_PASSAGE_PREFIX}{t}" for t in texts]
    # normalize_embeddings makes cosine similarity a plain dot product, which
    # is both faster and numerically steadier than normalising afterwards.
    return await run_blocking(
        model.encode, prefixed, normalize_embeddings=True, show_progress_bar=False
    )


async def embed_query(text: str) -> np.ndarray:
    """Embed a user question. Returns a ``(dim,)`` array."""
    model = await _get_model()
    vectors = await run_blocking(
        model.encode,
        [f"{_QUERY_PREFIX}{text}"],
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    return vectors[0]


def rank_by_similarity(
    query_vector: np.ndarray, passage_vectors: np.ndarray, *, top_k: int
) -> list[tuple[int, float]]:
    """Return ``(index, score)`` for the *top_k* closest passages, best first.

    Both sides are already L2-normalised, so the dot product *is* the cosine
    similarity — no need for sklearn's pairwise helper, which was importing a
    large dependency inside a hot function to do exactly this.
    """
    if passage_vectors.size == 0 or top_k < 1:
        return []

    scores = passage_vectors @ query_vector
    # argpartition finds the top k without sorting the whole array; the corpus
    # is small today but this keeps the cost sane if it grows.
    k = min(top_k, len(scores))
    candidates = np.argpartition(-scores, k - 1)[:k]
    ordered = candidates[np.argsort(-scores[candidates])]
    return [(int(i), float(scores[i])) for i in ordered]


async def warm_up() -> None:
    """Load the model at startup so the first question isn't the one that waits."""
    try:
        await _get_model()
    except Exception as exc:  # noqa: BLE001 - startup must not be fatal
        # The image bakes the model in, so this should not happen; if it does,
        # the service still serves everything that isn't RAG.
        logger.warning("Embedding model warm-up failed: %s", exc)
