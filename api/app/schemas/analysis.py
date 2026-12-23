"""Validated shapes for everything the models are asked to produce.

These are the real defence against a bad or hostile model response. A language
model can be talked into saying anything; it cannot talk its way past a schema.
Nothing reaches the database or the UI without passing through here first.

Pydantic v2 throughout — the previous models mixed v1 idioms (``@validator``,
``min_items``, ``.dict()``) into a v2 install, which worked on deprecation
warnings and would break outright on the next major version.
"""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

# Closed vocabularies. Keeping them here — rather than inline in a prompt —
# means the prompt text and the validator can never drift apart.
Sentiment = Literal["Positive", "Negative", "Neutral", "Mixed"]
Category = Literal[
    "Sales",
    "Technology",
    "HR",
    "Customer Support",
    "Finance",
    "Marketing",
    "Operations",
    "Other",
]

#: Strips characters that would let a speaker label break out of the HTML and
#: JSON contexts it gets rendered into downstream.
_UNSAFE_LABEL_CHARS = re.compile(r"[<>\"'\\/]")


def _clean_label(value: str, *, fallback: str) -> str:
    cleaned = _UNSAFE_LABEL_CHARS.sub("", value).strip()
    return cleaned[:50] or fallback


#: Longest text one segment may carry. A longer one is divided before it gets
#: here (see ``CallAnalyzer.transcribe``), so this bounds a segment rather than
#: how long somebody may talk.
MAX_SEGMENT_CHARS = 5000


class TranscriptSegment(BaseModel):
    """One contiguous utterance by one speaker."""

    model_config = ConfigDict(extra="ignore")

    speaker: str = Field(description="Speaker label, e.g. SPEAKER_00 or Agent")
    text: str = Field(min_length=1, max_length=MAX_SEGMENT_CHARS)
    start: float = Field(ge=0, description="Seconds from the start of the audio")
    end: float = Field(ge=0, description="Seconds from the start of the audio")

    @field_validator("speaker")
    @classmethod
    def _sanitize_speaker(cls, value: str) -> str:
        return _clean_label(value, fallback="UNKNOWN")

    @model_validator(mode="after")
    def _end_not_before_start(self) -> TranscriptSegment:
        # Equal timestamps are tolerated: some backends emit zero-length
        # segments for very short utterances, and dropping them loses words.
        if self.end < self.start:
            raise ValueError(f"Segment ends ({self.end}) before it starts ({self.start})")
        return self


class Transcript(BaseModel):
    """A full diarized transcript."""

    model_config = ConfigDict(extra="ignore")

    #: Upper bound raised from 1000, which was a length limit disguised as a
    #: sanity check.
    #:
    #: Diarized segments run roughly one per five to ten seconds of speech, so
    #: 1000 segments is somewhere between 80 minutes and three hours of audio —
    #: and `MAX_UPLOAD_MB=500` happily accepts recordings far longer than that.
    #: Past the cap the whole transcript failed validation and the upload came
    #: back a 502, after the transcription had already been paid for. 10,000
    #: covers a full working day of audio; the real protection against an
    #: enormous body is the upload ceiling, which applies before any of this.
    segments: Annotated[list[TranscriptSegment], Field(min_length=1, max_length=10_000)]

    def as_dialogue(self) -> str:
        """Render as ``SPEAKER: text`` lines, the form the analysis prompt takes."""
        return "\n".join(f"{seg.speaker}: {seg.text}" for seg in self.segments)

    def as_lines(self) -> list[str]:
        """The same rendering, unjoined, for splitting on turn boundaries."""
        return [f"{seg.speaker}: {seg.text}" for seg in self.segments]


class SpeakerMapping(BaseModel):
    """A rename from a diarization label to a human role."""

    model_config = ConfigDict(extra="ignore")

    old: str = Field(description="Original diarization label, e.g. SPEAKER_00")
    new: str = Field(min_length=1, max_length=50, description="Role, e.g. Agent")

    @field_validator("new")
    @classmethod
    def _sanitize_new(cls, value: str) -> str:
        return _clean_label(value, fallback="Speaker")


class SpeakerMappings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    mappings: Annotated[list[SpeakerMapping], Field(max_length=10)] = []


def _at_most(limit: int) -> BeforeValidator:
    """Keep the first *limit* entries of a list, instead of rejecting it.

    The notes of a long call are bounded so that all of them fit in one prompt.
    One entry too many in one part is not worth failing the call over when
    every other part has already been read.
    """
    return BeforeValidator(lambda value: value[:limit] if isinstance(value, list) else value)


class CallObservations(BaseModel):
    """What one window of a long call contains, before anything is judged.

    The map half of the map-reduce that handles a call too long to put in front
    of the model in one piece. Deliberately carries **no scores**.

    Averaging per-chunk ratings would be the obvious design and it is wrong.
    ``rating`` and ``satisfaction`` are judgements about the call as a whole,
    and a call where the agent is competent for fifty minutes and catastrophic
    in the last five is not "mostly fine" — averaging is precisely the operation
    that destroys the signal this product exists to surface. So a window
    reports what it saw and the scoring happens once, over all the windows
    together, against the same rubric a short call is scored by.
    """

    model_config = ConfigDict(extra="ignore")

    #: What happened here, factually.
    notes: Annotated[list[str], _at_most(12)] = []
    #: Short verbatim lines worth carrying to the scoring pass, so it judges
    #: from evidence rather than from a summary of a summary.
    quotes: Annotated[list[str], _at_most(8)] = []
    keyTopics: Annotated[list[str], _at_most(10)] = []
    emotions: Annotated[list[str], _at_most(8)] = []
    riskWords: Annotated[list[str], _at_most(20)] = []
    #: The mood of this window only. Named to make it obvious at every call
    #: site that it is not the sentiment of the call.
    windowSentiment: Sentiment = "Neutral"

    @field_validator("windowSentiment", mode="before")
    @classmethod
    def _coerce_window_sentiment(cls, value: object) -> object:
        allowed = {"Positive", "Negative", "Neutral", "Mixed"}
        if isinstance(value, str):
            match = next((a for a in allowed if a.lower() == value.strip().lower()), None)
            return match or "Neutral"
        return value

    def render(self, *, index: int, total: int, last: int | None = None) -> str:
        """Lay this window out for the scoring pass.

        ``last`` is set when these notes were condensed from several parts, and
        is the number of the last one.
        """
        part = f"Part {index}" if last in (None, index) else f"Parts {index} to {last}"

        def listed(label: str, values: list[str]) -> str:
            return f"{label}: {', '.join(values)}" if values else ""

        parts = [
            f"--- {part} of {total} (mood here: {self.windowSentiment}) ---",
            *(f"- {note}" for note in self.notes),
            listed("Topics", self.keyTopics),
            listed("Emotions", self.emotions),
            listed("Risk words", self.riskWords),
            *(f'  > "{quote}"' for quote in self.quotes),
        ]
        return "\n".join(p for p in parts if p)


class CallReport(BaseModel):
    """The structured analysis of a single call.

    This is the contract between the Python service and the Next.js app. The
    workspace (``reportDisplay.tsx``) renders and saves these fields, and the
    token-authenticated ``analyzeCall`` route reads them by name off the
    ``report`` key of the ``/upload`` response, so renaming one is a breaking
    change.
    """

    model_config = ConfigDict(extra="ignore")

    feedback: str = Field(max_length=2000, description="Coaching feedback for the agent")
    keyTopics: Annotated[list[str], Field(max_length=20)] = []
    emotions: Annotated[list[str], Field(max_length=10)] = []
    sentiment: Sentiment
    output: str = Field(max_length=1000, description="How the call was resolved")
    riskWords: Annotated[list[str], Field(max_length=50)] = []
    summary: str = Field(max_length=1500)

    #: Agent performance, 0-5. Shown in the report beside ``satisfaction``.
    rating: int = Field(ge=0, le=5)

    #: Customer satisfaction, 0-10, and the score the rest of the product
    #: measures: ``calls.satisfaction`` feeds the dashboards, and the call logs
    #: count a call as Positive at ``>= 7``. Separate from ``rating`` because a
    #: skilled agent can still leave a customer unhappy.
    satisfaction: int = Field(ge=0, le=10)

    category: Category

    @field_validator("sentiment", mode="before")
    @classmethod
    def _coerce_sentiment(cls, value: object) -> object:
        """Fall back to Neutral rather than rejecting the whole report.

        A model that invents a sentiment label has still produced a usable
        summary and feedback; discarding all of it over one enum would lose far
        more than it protects.
        """
        allowed = {"Positive", "Negative", "Neutral", "Mixed"}
        if isinstance(value, str):
            match = next((a for a in allowed if a.lower() == value.strip().lower()), None)
            return match or "Neutral"
        return value

    @field_validator("category", mode="before")
    @classmethod
    def _coerce_category(cls, value: object) -> object:
        """Same reasoning as sentiment: unknown categories become Other."""
        allowed = {
            "Sales",
            "Technology",
            "HR",
            "Customer Support",
            "Finance",
            "Marketing",
            "Operations",
            "Other",
        }
        if isinstance(value, str):
            match = next((a for a in allowed if a.lower() == value.strip().lower()), None)
            return match or "Other"
        return value

    @field_validator("rating", "satisfaction", mode="before")
    @classmethod
    def _coerce_numeric_score(cls, value: object) -> object:
        """Accept ``"4"`` and ``4.0`` — models are inconsistent about number types."""
        if isinstance(value, str):
            try:
                return int(float(value.strip()))
            except ValueError:
                return value
        if isinstance(value, float):
            return round(value)
        return value
