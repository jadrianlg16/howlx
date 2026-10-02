"""Retrieval-augmented question answering over call transcripts.

The user picks a set of calls and asks a question; this fetches those
transcripts, chunks them, ranks the chunks against the question, and asks the
configured model to answer using only what was retrieved.

What changed from the original ``rag_chat.py``:

* **SQL injection is gone.** Call IDs arrive from the browser and were
  interpolated straight into the query string with an f-string. They are now
  bound parameters, and parsed to integers before they get near the database.
* **It uses the configured provider.** The old pipeline called Gemini directly,
  so selecting OpenAI in the settings page sent an OpenAI key to Google and
  failed with an authentication error nobody could explain.
* **Errors surface.** Every failure was caught and returned as a 200 with an
  apology in the ``answer`` field, so the UI showed a chat reply instead of an
  error and there was nothing to alert on.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

from ..prompts import templates
from ..providers import AIProvider, ProviderError
from ..storage import db
from . import embeddings

logger = logging.getLogger(__name__)

#: Segments per chunk. Small enough to stay specific, large enough to keep a
#: question and its answer in the same chunk most of the time.
CHUNK_SIZE = 3

#: Segments of overlap between neighbouring chunks. Without it, an exchange
#: straddling a boundary is split across two chunks and neither retrieves well.
CHUNK_OVERLAP = 1

#: How many chunks to put in front of the model.
TOP_K = 5

#: A floor on what is worth putting in front of the model at all.
#:
#: Deliberately low, and the number is measured rather than chosen. Cosine
#: similarities from an e5-family bi-encoder live in a narrow high band: across
#: on-topic, off-topic and gibberish questions against this corpus the observed
#: range was 0.730-0.840, so a threshold cannot separate relevant from
#: irrelevant here. The previous value of 0.3 therefore never fired once, which
#: made it worse than useless — it looked like a relevance control while being
#: dead code, and it hid the numbering bug below.
#:
#: Judging relevance is the model's job; it is told to say when the excerpts do
#: not answer. This only stops something with no relationship at all from being
#: cited.
MIN_SOURCE_SCORE = 0.5


#: The answer when none of the selected calls has a transcript to search.
NO_TRANSCRIPTS_ANSWER = "None of the selected calls have a transcript to search yet."


class RagError(RuntimeError):
    """Retrieval or answering failed."""


class InvalidRequest(RagError):
    """The caller asked for something malformed.

    Separated from :class:`RagError` so the router can answer 400 rather than
    502 — a bad call id is the client's mistake, not an upstream failure.
    """


@dataclass(slots=True)
class Chunk:
    """A retrievable window of consecutive transcript segments."""

    call_id: int
    text: str
    segments: list[dict[str, Any]]
    start_segment: int
    end_segment: int


@dataclass(slots=True)
class Source:
    """One cited chunk, in the shape the front end consumes.

    ``ragResponsePannel.tsx`` reads ``formatted_text`` first, then ``text``,
    then rebuilds from ``raw_segments`` — all three are provided so the panel
    renders regardless of which branch it takes.
    """

    call_id: int
    score: float
    segments: list[dict[str, Any]]
    start_segment: int
    end_segment: int

    @property
    def formatted_text(self) -> str:
        lines = [f"**Source: Call {self.call_id} (Relevance: {self.score:.1%})**", ""]
        lines += [
            f"**{seg.get('speaker', 'UNKNOWN')}:** {seg.get('text', '')}"
            for seg in self.segments
        ]
        return "\n".join(lines)

    def to_dict(self) -> dict[str, Any]:
        return {
            "call_id": str(self.call_id),
            "formatted_text": self.formatted_text,
            "text": self.formatted_text,
            "raw_segments": self.segments,
            "score": self.score,
            "start_segment": self.start_segment,
            "end_segment": self.end_segment,
        }


@dataclass(slots=True)
class RagAnswer:
    answer: str
    sources: list[Source] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {"answer": self.answer, "sources": [s.to_dict() for s in self.sources]}


#: `calls.id` is a Postgres SERIAL, so anything outside this cannot name a row.
#: Passing a larger value through reached asyncpg and came back as a 500 rather
#: than the 400 a malformed id deserves.
MAX_CALL_ID = 2_147_483_647


def parse_call_id(raw: str | int) -> int:
    """Coerce a client-supplied call id to a usable integer.

    Accepts the ``"call-123"`` form the UI sometimes sends. Anything that is not
    a plain positive integer within range after that is rejected rather than
    passed along — this is the boundary where the old SQL injection lived, and
    where an out-of-range value used to turn into an unhandled driver error.
    """
    if isinstance(raw, bool):
        # bool is a subclass of int, and `True` silently meant call 1.
        raise InvalidRequest(f"Invalid call id: {raw!r}")

    if isinstance(raw, int):
        value = raw
    else:
        text = str(raw).strip()
        if text.startswith("call-"):
            text = text[len("call-") :]
        try:
            value = int(text)
        except ValueError as exc:
            raise InvalidRequest(f"Invalid call id: {raw!r}") from exc

    if not 1 <= value <= MAX_CALL_ID:
        raise InvalidRequest(f"Call id out of range: {raw!r}")
    return value


async def fetch_transcripts(call_ids: Sequence[str | int]) -> dict[int, list[dict[str, Any]]]:
    """Load diarized transcripts for the given calls.

    Returns only calls that have a usable transcript; missing or malformed ones
    are logged and skipped, because answering from the calls that *do* have
    transcripts beats failing the whole question.
    """
    ids = [parse_call_id(cid) for cid in call_ids]
    if not ids:
        return {}

    # Bound parameter, not string interpolation. get_transcript_by_call_id is
    # defined in db/init/04-missing-objects.sql.
    rows = await db.fetch(
        "SELECT id, get_transcript_by_call_id(id) AS diarized_transcript "
        "FROM calls WHERE id = ANY($1::int[])",
        ids,
    )

    transcripts: dict[int, list[dict[str, Any]]] = {}
    for row in rows:
        call_id = row["id"]
        segments = _decode_transcript(row.get("diarized_transcript"), call_id)
        if segments:
            transcripts[call_id] = segments

    missing = set(ids) - set(transcripts)
    if missing:
        logger.info("No usable transcript for calls: %s", sorted(missing))
    return transcripts


def _decode_transcript(raw: Any, call_id: int) -> list[dict[str, Any]]:
    """Normalise whatever the database hands back into a list of segments.

    The stored value may be a JSON string, a string carrying a legacy
    ``"TRANSCRIPT: "`` prefix, or already-decoded JSON, depending on which code
    path wrote it and how the driver is configured.
    """
    if raw is None:
        return []

    if isinstance(raw, str):
        text = raw.removeprefix("TRANSCRIPT: ").strip()
        if not text:
            return []
        try:
            raw = json.loads(text)
        except json.JSONDecodeError:
            logger.warning("Call %s has a non-JSON transcript; skipping", call_id)
            return []

    # Accept both a bare list and {"segments": [...]}.
    segments = raw.get("segments") if isinstance(raw, dict) else raw
    if not isinstance(segments, list):
        logger.warning("Call %s transcript is not a list of segments; skipping", call_id)
        return []

    decoded: list[dict[str, Any]] = []
    for seg in segments:
        if not isinstance(seg, dict) or not (seg.get("text") or "").strip():
            continue
        decoded.append(
            {
                "speaker": seg.get("speaker", "UNKNOWN"),
                "text": (seg.get("text") or "").strip(),
                # A timing that is not a number loses the timestamp, not the
                # words. `float(seg["start"])` used to raise straight out of
                # fetch_transcripts, so ONE bad segment in ONE call turned every
                # question spanning it into a 500 — while this function's own
                # docstring promised such calls were logged and skipped.
                "start": _as_seconds(seg.get("start"), call_id),
                "end": _as_seconds(seg.get("end"), call_id),
            }
        )
    return decoded


def _as_seconds(value: Any, call_id: int) -> float:
    """A segment timing, or 0.0 if it is not a number."""
    if value is None or value == "":
        return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        logger.warning("Call %s has a non-numeric segment timing %r; using 0.0", call_id, value)
        return 0.0


def chunk_transcript(
    call_id: int,
    segments: Sequence[dict[str, Any]],
    *,
    size: int = CHUNK_SIZE,
    overlap: int = CHUNK_OVERLAP,
) -> list[Chunk]:
    """Split one transcript into overlapping windows.

    Empty segments are already filtered out upstream. That matters: the previous
    implementation dropped empty segments *after* indexing, so every chunk's
    recorded segment range pointed at the wrong offsets and citations were
    attributed to the wrong part of the call.
    """
    if not segments:
        return []

    step = max(1, size - overlap)
    chunks: list[Chunk] = []

    for start in range(0, len(segments), step):
        window = segments[start : start + size]
        if not window:
            break
        chunks.append(
            Chunk(
                call_id=call_id,
                text="\n".join(f"{s['speaker']}: {s['text']}" for s in window),
                segments=list(window),
                start_segment=start,
                end_segment=start + len(window) - 1,
            )
        )
        if start + size >= len(segments):
            break  # the final window already reached the end

    return chunks


def _chunk_all(transcripts: dict[int, list[dict[str, Any]]]) -> list[Chunk]:
    return [
        chunk
        for call_id, segments in transcripts.items()
        for chunk in chunk_transcript(call_id, segments)
    ]


async def retrieve(question: str, chunks: Sequence[Chunk], *, top_k: int = TOP_K) -> list[Source]:
    """Rank *chunks* against *question* and return the best as cited sources."""
    if not chunks:
        return []

    passage_vectors = await embeddings.embed_passages([c.text for c in chunks])
    query_vector = await embeddings.embed_query(question)
    ranked = embeddings.rank_by_similarity(query_vector, passage_vectors, top_k=top_k)

    return [
        Source(
            call_id=chunks[idx].call_id,
            score=score,
            segments=chunks[idx].segments,
            start_segment=chunks[idx].start_segment,
            end_segment=chunks[idx].end_segment,
        )
        for idx, score in ranked
    ]


def _context_blocks(sources: Iterable[Source]) -> list[str]:
    """Render retrieved chunks for the prompt, numbered so they can be cited."""
    return [
        "\n".join(
            [f"[Excerpt {n} — Call {src.call_id}]"]
            + [f"{seg['speaker']}: {seg['text']}" for seg in src.segments]
        )
        for n, src in enumerate(sources, start=1)
    ]


async def answer_question(
    question: str,
    call_ids: Sequence[str | int],
    provider: AIProvider,
    *,
    top_k: int = TOP_K,
) -> RagAnswer:
    """Run the full pipeline: fetch, chunk, retrieve, answer.

    Whenever at least one selected call has a transcript, the model is asked:
    every such transcript yields at least one chunk, retrieval returns at least
    one of them, and weak matches are handed over rather than refused.
    """
    if top_k < 1:
        raise ValueError(f"top_k must be at least 1, got {top_k}")

    question = question.strip()
    if not question:
        raise InvalidRequest("Question is empty")

    transcripts = await fetch_transcripts(call_ids)
    if not transcripts:
        # A real answer, not an error: the calls exist but have no transcript
        # to search, and the user should be told exactly that.
        return RagAnswer(answer=NO_TRANSCRIPTS_ANSWER)

    ranked = await retrieve(question, _chunk_all(transcripts), top_k=top_k)

    # Filter BEFORE numbering, so one list serves both the prompt and the
    # answer. It used to number every retrieved chunk for the model and then
    # show the user a filtered subset, so the model citing "Excerpt 3" pointed
    # at whatever the panel happened to render third — a different excerpt.
    # Numbering the same list the user sees makes the two agree by
    # construction rather than by the threshold never firing.
    sources = [s for s in ranked if s.score >= MIN_SOURCE_SCORE]
    if not sources:
        # Everything was weak, but the model is a better judge of that than a
        # cosine cutoff: give it the best chunk and let it say the excerpts do
        # not answer, which the system prompt instructs it to do.
        sources = ranked[:1]

    try:
        answer = await provider.generate_text(
            templates.rag_answer_prompt(question, _context_blocks(sources)),
            system_prompt=templates.RAG_SYSTEM_PROMPT,
        )
    except ProviderError as exc:
        # Raised, not swallowed into a 200 with an apology in the answer field.
        raise RagError(f"Could not generate an answer: {exc}") from exc

    return RagAnswer(answer=answer.strip(), sources=sources)
