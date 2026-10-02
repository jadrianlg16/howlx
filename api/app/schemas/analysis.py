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

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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


class TranscriptSegment(BaseModel):
    """One contiguous utterance by one speaker."""

    model_config = ConfigDict(extra="ignore")

    speaker: str = Field(description="Speaker label, e.g. SPEAKER_00 or Agent")
    text: str = Field(min_length=1, max_length=5000)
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

    segments: Annotated[list[TranscriptSegment], Field(min_length=1, max_length=1000)]

    def as_dialogue(self) -> str:
        """Render as ``SPEAKER: text`` lines, the form the analysis prompt takes."""
        return "\n".join(f"{seg.speaker}: {seg.text}" for seg in self.segments)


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
