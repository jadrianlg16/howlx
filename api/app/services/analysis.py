"""The call-analysis pipeline: audio in, structured report out.

Replaces ``SecurePromptManager``. Two things changed beyond the tidying.

**Failures are failures.** The old implementation caught every exception and
returned a placeholder — a transcript reading ``"[Transcription failed]"``, or a
report saying ``"Report generation failed security validation"`` with a rating
of 0 and sentiment Neutral. Those objects were indistinguishable from real
results one function call later: they were written to ``calls``, counted in the
dashboards, and dragged down consultants' averages. Every method here either
returns a valid result or raises :class:`AnalysisError`.

**Defence moved from regex to schema.** See :mod:`app.prompts.templates` for
why the old input scrubbing was both harmful and ineffective, and why parsing
into a Pydantic model is the control that actually holds.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from pydantic import BaseModel, ValidationError

from ..prompts import templates
from ..providers import AIProvider, ProviderError
from ..schemas import CallReport, SpeakerMapping, SpeakerMappings, Transcript

logger = logging.getLogger(__name__)

#: Models are told not to use code fences and mostly comply. This catches the
#: rest rather than failing an otherwise good response.
_CODE_FENCE = re.compile(r"^\s*```(?:json)?\s*|\s*```\s*$", re.IGNORECASE)


class AnalysisError(RuntimeError):
    """A stage of the pipeline could not produce a valid result.

    Carries the stage name so the API layer can tell the user which step failed
    rather than reporting a generic error.
    """

    def __init__(self, stage: str, message: str) -> None:
        super().__init__(f"{stage}: {message}")
        self.stage = stage


def _parse_json_object(raw: str, *, stage: str) -> Any:
    """Decode a model response that is supposed to be a JSON object."""
    stripped = _CODE_FENCE.sub("", raw.strip())
    try:
        return json.loads(stripped)
    except json.JSONDecodeError as exc:
        preview = stripped[:200].replace("\n", " ")
        raise AnalysisError(stage, f"response was not valid JSON: {preview!r}") from exc


def _validate[T: BaseModel](model: type[T], payload: Any, *, stage: str) -> T:
    """Validate decoded JSON against a schema, reporting the field that failed."""
    try:
        return model.model_validate(payload)
    except ValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}"
            for err in exc.errors()[:5]
        )
        raise AnalysisError(
            stage, f"response did not match the expected shape ({problems})"
        ) from exc


def _attribution_is_consistent(original: list[dict[str, Any]], attributed: Any) -> bool:
    """Guard against the model rewriting the words instead of labelling them.

    Only ``speaker`` may change. Anything else means the model paraphrased,
    dropped or invented a segment, and the result is discarded — a verification
    control on model output, which is a stronger defence than the prompt asking
    nicely.
    """
    if not isinstance(attributed, list) or len(attributed) != len(original):
        return False
    return all(
        isinstance(new, dict)
        and (new.get("text") or "").strip() == (old.get("text") or "").strip()
        for old, new in zip(original, attributed, strict=True)
    )


class CallAnalyzer:
    """Runs the analysis stages against its configured providers.

    Two of them, potentially. Turning audio into text and reasoning over that
    text are different jobs wanting different models, and welding them to one
    provider made "local Whisper for the audio, Gemini for the report"
    inexpressible. ``transcriber`` defaults to ``provider``, so one provider
    doing both remains the default and every existing deployment is unaffected.

    Stateless apart from the providers, so it is safe to construct per request —
    which is what keeps a mid-request settings change from being applied
    halfway through a pipeline.
    """

    def __init__(
        self,
        provider: AIProvider,
        transcriber: AIProvider | None = None,
        rubric: str | None = None,
    ) -> None:
        self.provider = provider
        self.transcriber = transcriber or provider
        #: The operator's scoring policy, or None for the built-in default.
        #: Held per-analyzer rather than read at the point of use, so a rubric
        #: activated halfway through an analysis cannot change how the call
        #: currently being scored is judged.
        self.rubric = rubric

    async def transcribe(self, audio_data: bytes, mime_type: str) -> Transcript:
        """Turn audio into a diarized transcript.

        Raises rather than returning a placeholder: a fabricated transcript
        would be analysed, scored and stored as though the conversation had
        actually happened.
        """
        if not self.transcriber.capabilities.audio_transcription:
            raise AnalysisError(
                "transcription",
                f"provider '{self.transcriber.name}' cannot transcribe audio — "
                "switch to Google Gemini or OpenAI in AI settings",
            )

        try:
            raw = await self.transcriber.transcribe_audio(
                audio_data,
                mime_type,
                system_prompt=templates.TRANSCRIPTION_SYSTEM_PROMPT,
            )
        except ProviderError as exc:
            raise AnalysisError("transcription", str(exc)) from exc

        payload = (
            raw
            if isinstance(raw, (dict, list))
            else _parse_json_object(raw, stage="transcription")
        )
        transcript = _validate(Transcript, payload, stage="transcription")

        # A backend that cannot hear who is speaking hands back one speaker for
        # the whole call. Infer the turns from the words instead — on the
        # ANALYSIS model, which is the one meant to reason.
        if not self.transcriber.capabilities.audio_diarization:
            transcript = await self._attribute_speakers(transcript)

        return transcript

    async def _attribute_speakers(self, transcript: Transcript) -> Transcript:
        """Assign speaker labels to timed but unattributed segments.

        Best-effort: an unusable answer leaves the single-speaker attribution
        alone rather than failing the transcription, because the text and the
        timings — the parts everything downstream depends on — are already
        correct.
        """
        segments = [seg.model_dump() for seg in transcript.segments]
        if len(segments) <= 1:
            return transcript

        try:
            raw = await self.provider.generate_text(
                templates.speaker_attribution_prompt(segments),
                json_mode=True,
                temperature=0.0,
            )
            attributed = json.loads(raw).get("segments")
        except (ProviderError, json.JSONDecodeError, AttributeError, TypeError) as exc:
            logger.warning("Speaker attribution failed, keeping raw segments: %s", exc)
            return transcript

        if not _attribution_is_consistent(segments, attributed):
            logger.warning("Speaker attribution changed the transcript; discarding it")
            return transcript

        try:
            return _validate(Transcript, {"segments": attributed}, stage="speakers")
        except AnalysisError:
            logger.warning("Attributed transcript failed validation; keeping raw segments")
            return transcript

    async def generate_report(self, transcript: str) -> CallReport:
        """Produce the structured analysis of a call."""
        if not transcript.strip():
            raise AnalysisError("report", "transcript is empty")

        try:
            raw = await self.provider.generate_text(
                templates.report_prompt(transcript),
                system_prompt=templates.report_system_prompt(self.rubric),
                json_mode=True,
            )
        except ProviderError as exc:
            raise AnalysisError("report", str(exc)) from exc

        payload = _parse_json_object(raw, stage="report")
        return _validate(CallReport, payload, stage="report")

    async def identify_speakers(self, transcript: str) -> list[SpeakerMapping]:
        """Map diarization labels onto roles such as Agent and Customer.

        The one stage that degrades instead of raising. It is cosmetic — the
        transcript is complete and correct either way, just labelled
        ``SPEAKER_00`` instead of ``Agent`` — so failing the whole upload over
        it would be a poor trade.
        """
        if not transcript.strip():
            return []

        try:
            raw = await self.provider.generate_text(
                templates.speaker_mapping_prompt(transcript),
                system_prompt=templates.SPEAKER_SYSTEM_PROMPT,
                json_mode=True,
            )
            payload = _parse_json_object(raw, stage="speakers")
            return _validate(SpeakerMappings, payload, stage="speakers").mappings
        except (AnalysisError, ProviderError) as exc:
            logger.warning("Speaker identification failed, keeping raw labels: %s", exc)
            return []


def apply_speaker_mappings(
    transcript: Transcript, mappings: list[SpeakerMapping]
) -> Transcript:
    """Return a copy of *transcript* with speaker labels renamed.

    Unmapped labels are left untouched, so a partial mapping degrades to
    partially-labelled rather than losing attribution entirely.

    Distinct speakers are kept distinct. The relabelling model is asked for
    roles, and on a call with three or more participants it will happily answer
    "Customer" twice — at which point two people who were correctly separated
    by diarization collapse into one identity, and the report reasons about a
    two-party conversation that did not happen. Colliding roles are numbered in
    order of first appearance instead: Customer 1, Customer 2.
    """
    if not mappings:
        return transcript

    lookup = {m.old: m.new for m in mappings}

    # How many *distinct* source labels each role name claims.
    claimants: dict[str, list[str]] = {}
    for old_label, new_label in lookup.items():
        claimants.setdefault(new_label, []).append(old_label)

    # Order by first appearance in the transcript so the numbering follows the
    # conversation rather than dictionary order.
    order = {}
    for index, seg in enumerate(transcript.segments):
        order.setdefault(seg.speaker, index)

    resolved: dict[str, str] = {}
    for new_label, olds in claimants.items():
        if len(olds) == 1:
            resolved[olds[0]] = new_label
            continue

        for position, old_label in enumerate(
            sorted(olds, key=lambda label: order.get(label, len(order))), start=1
        ):
            resolved[old_label] = f"{new_label} {position}"

    return Transcript(
        segments=[
            seg.model_copy(update={"speaker": resolved.get(seg.speaker, seg.speaker)})
            for seg in transcript.segments
        ]
    )
