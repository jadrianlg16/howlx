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
import textwrap
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError

from .. import prompt_budget
from ..prompts import templates
from ..providers import AIProvider, ProviderError
from ..schemas import (
    MAX_SEGMENT_CHARS,
    CallObservations,
    CallReport,
    SpeakerMapping,
    SpeakerMappings,
    Transcript,
)

logger = logging.getLogger(__name__)

#: How much of a transcript speaker identification is allowed to see.
#:
#: It answers "which label is the agent", which lives in the greeting and the
#: sign-off. Sending an entire ninety-minute call to decide that was paying for
#: the whole transcript to answer a question the first and last minutes settle —
#: and on a local model it was the difference between fitting and not.
SPEAKER_SAMPLE_TOKENS = 1500

#: Segments per window when attributing speakers to unlabelled segments.
#: Small: the response must repeat every segment's text verbatim, so the output
#: is as large as the input and the completion ceiling binds long before the
#: context window does. An upper bound; see :func:`_attribution_windows`.
ATTRIBUTION_WINDOW_SEGMENTS = 40

#: Characters per token of that answer: indented JSON full of timings, much
#: denser than prose. llama3.1:8b spent 1,000 tokens on 2,567 characters of it.
ATTRIBUTION_CHARS_PER_TOKEN = 2.5

#: Segments of run-up carried into the next attribution window. Speaker
#: alternation is only inferable from the flow of the conversation, so a window
#: that opens cold has nothing to infer from.
ATTRIBUTION_OVERLAP_SEGMENTS = 4

#: The least transcript a ceiling has to leave room for, about two minutes of
#: conversation. Checked when the settings are saved, not when a call arrives.
MIN_TRANSCRIPT_TOKENS = 500

#: Sets of notes merged into one when a long call has too many of them. Few, so
#: that a call slightly over the limit loses as little detail as possible.
NOTES_MERGED_AT_ONCE = 4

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
            f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}" for err in exc.errors()[:5]
        )
        raise AnalysisError(
            stage, f"response did not match the expected shape ({problems})"
        ) from exc


def _attribution_windows(
    segments: list[dict[str, Any]], *, max_tokens: int
) -> list[list[dict[str, Any]]]:
    """Split *segments* so that each answer can be written in full.

    Bounded by the completion ceiling as well as by count. With a ceiling of
    1,000 tokens, forty segments always came back cut off, and every one of
    them kept its raw label.
    """
    room = max_tokens / prompt_budget.SAFETY_MARGIN
    windows: list[list[dict[str, Any]]] = []
    used = 0
    for segment in segments:
        cost = prompt_budget.estimate_tokens(
            json.dumps([segment], ensure_ascii=False, indent=2),
            chars_per_token=ATTRIBUTION_CHARS_PER_TOKEN,
        )
        if not windows or len(windows[-1]) >= ATTRIBUTION_WINDOW_SEGMENTS or used + cost > room:
            windows.append([])
            used = 0
        windows[-1].append(segment)
        used += cost
    return windows


def _attribution_is_consistent(original: list[dict[str, Any]], attributed: Any) -> bool:
    """Guard against the model rewriting the words instead of labelling them.

    Only ``speaker`` is taken from the answer, so what matters is that each
    label belongs to the segment in the same position. Different words mean
    the model paraphrased, dropped or invented one, and the labels after it
    cannot be trusted — a verification control on model output, which is a
    stronger defence than the prompt asking nicely.
    """
    if not isinstance(attributed, list) or len(attributed) != len(original):
        return False
    return all(
        isinstance(new, dict)
        and isinstance(new.get("speaker"), str)
        and new["speaker"].strip()
        and str(new.get("text") or "").strip() == (old.get("text") or "").strip()
        for old, new in zip(original, attributed, strict=True)
    )


def _usable_segments(payload: Any) -> Any:
    """A transcription with its silences dropped and its longest turns divided.

    Speech backends report a pause as a segment with no text, a silent
    recording as no segments or a single empty one, and some of them a whole
    call as one block. None of that is a malformed answer, and each of them
    failed the upload with a schema error. What is malformed is left as it is
    for the schema to name.
    """
    segments = payload.get("segments") if isinstance(payload, dict) else None
    if not isinstance(segments, list):
        return payload

    usable: list[Any] = []
    for segment in segments:
        text = (segment.get("text") or "") if isinstance(segment, dict) else None
        if not isinstance(text, str):
            usable.append(segment)
            continue
        # One line per turn: everything that splits or samples a transcript
        # does it by line.
        text = " ".join(text.split())
        if text:
            usable.extend(_divide(segment, text))

    if not usable:
        raise AnalysisError("transcription", "no speech was detected in this recording")
    return {**payload, "segments": usable}


def _divide(segment: dict[str, Any], text: str) -> list[dict[str, Any]]:
    """*segment* carrying *text*, as as many segments as its length takes.

    The time is shared out by length, which is the best guess available: a
    block this long comes from a backend that did not say when anything was
    said.
    """
    start, end = segment.get("start"), segment.get("end")
    if (
        len(text) <= MAX_SEGMENT_CHARS
        or not isinstance(start, (int, float))
        or not isinstance(end, (int, float))
    ):
        return [{**segment, "text": text}]

    pieces = textwrap.wrap(text, MAX_SEGMENT_CHARS, break_on_hyphens=False)
    total = sum(len(piece) for piece in pieces)
    divided = []
    done = 0
    for piece in pieces:
        opens = start + (end - start) * done / total
        done += len(piece)
        closes = start + (end - start) * done / total
        divided.append({**segment, "text": piece, "start": opens, "end": closes})
    return divided


def context_shortfall(ceiling: int | None, max_tokens: int) -> str | None:
    """Why no call could be analysed under this ceiling, or None if one could.

    A window holds the answer as well as the prompt, so the two settings only
    make sense together: 8,192 of context with 8,000 of answer leaves nothing
    to read the call with. Asked when the settings are saved or tested, because
    a short test prompt passes either way.
    """
    if not ceiling:
        return None
    room = prompt_budget.usable_input_tokens(
        ceiling,
        reserved_tokens=prompt_budget.estimate_tokens(templates.report_system_prompt()),
        output_tokens=max_tokens,
    )
    if room >= MIN_TRANSCRIPT_TOKENS:
        return None
    return (
        f"A context window of {ceiling} tokens has to hold the answer too, and with max "
        f"tokens at {max_tokens} it leaves no room for the call. Raise the context window "
        "or lower max tokens."
    )


@dataclass(frozen=True, slots=True)
class _Notes:
    """What one part of a long call, or several consecutive ones, contained."""

    first: int
    last: int
    text: str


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
        #: Set when a call had to be read in parts. Read by the router so the
        #: fact reaches the operator rather than only the log — a chunked
        #: report is a degraded report, and this codebase's rule is that
        #: degradation is never silent.
        self.report_windows: int = 1
        #: Whether the score was given from notes rather than the transcript.
        #: Not the same as more than one part: with a long rubric, a call can
        #: fit in one part and still not beside the rubric.
        self.scored_from_notes: bool = False

    # -- fitting ------------------------------------------------------------

    def _input_budget(self, *, fixed: str, output_tokens: int) -> int | None:
        """Tokens available for transcript text in one prompt, or None if unbounded.

        ``None`` means the provider has no operator-declared ceiling — every
        hosted backend, and a local one the operator has not capped. Those keep
        the single-pass path: their windows are large enough that splitting
        would cost cross-call reasoning to solve a problem they do not have.

        The ceiling is not a guess about the model. It is the operator saying
        how much their hardware can serve, which is unknowable from here: an
        8GB card running an 8B model at 32k context has already pushed a third
        of the model into system RAM.
        """
        ceiling = getattr(self.provider.config, "context_window", None)
        if not ceiling:
            return None
        return prompt_budget.usable_input_tokens(
            ceiling,
            reserved_tokens=self._tokens(fixed),
            output_tokens=output_tokens,
        )

    def _tokens(self, text: str) -> int:
        """The cost of *text*, estimated the way the provider will estimate it."""
        return prompt_budget.estimate_tokens(text, chars_per_token=self.provider.chars_per_token)

    def _fits(self, text: str, *, fixed: str, output_tokens: int) -> bool:
        budget = self._input_budget(fixed=fixed, output_tokens=output_tokens)
        if budget is None:
            return True
        return self._tokens(text) <= budget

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
            raw if isinstance(raw, (dict, list)) else _parse_json_object(raw, stage="transcription")
        )
        transcript = _validate(Transcript, _usable_segments(payload), stage="transcription")

        # A backend that cannot hear who is speaking hands back one speaker for
        # the whole call. Infer the turns from the words instead — on the
        # ANALYSIS model, which is the one meant to reason.
        if not self.transcriber.capabilities.audio_diarization:
            transcript = await self._attribute_speakers(transcript)

        return transcript

    async def _attribute_speakers(self, transcript: Transcript) -> Transcript:
        """Assign speaker labels to timed but unattributed segments.

        Windowed, because the whole transcript never fitted.

        This sends segments as JSON and requires every one back with its text
        unchanged, so the response is as large as the request — and it was
        sending the entire call at once. On anything long the completion ran
        out before the last segment, the count came back short, the consistency
        guard below correctly rejected it, and the call kept ``SPEAKER_00``
        throughout with a single line in the log. Attribution did not fail
        loudly on long calls; it failed invisibly, and the longer the call the
        more certain that was.

        Best-effort per window: a window that cannot be attributed keeps its
        original labels while the rest of the call is still attributed. The
        text and the timings — the parts everything downstream depends on — are
        never touched either way: only the label is taken from the answer.
        """
        segments = [seg.model_dump() for seg in transcript.segments]
        if len(segments) <= 1:
            return transcript

        attributed: list[dict[str, Any]] = []
        lead_in: list[dict[str, Any]] = []
        failures = 0
        windows = _attribution_windows(segments, max_tokens=self.provider.config.max_tokens)
        for window in windows:
            result = await self._attribute_window(lead_in, window)
            if result is None:
                failures += 1
            attributed.extend(result or window)

            # The tail of what was just attributed, as run-up for the next
            # window. Sent for context and discarded from the answer: without
            # it a window opens mid-exchange with no way to tell who spoke
            # last. Raw labels are no run-up — they say one person said it all.
            lead_in = (result or [])[-ATTRIBUTION_OVERLAP_SEGMENTS:]

        if failures:
            logger.warning(
                "Speaker attribution failed for %d of %d windows; those keep their raw labels",
                failures,
                len(windows),
            )

        return _validate(Transcript, {"segments": attributed}, stage="speakers")

    async def _attribute_window(
        self, lead_in: list[dict[str, Any]], window: list[dict[str, Any]]
    ) -> list[dict[str, Any]] | None:
        """Attribute one window, or None if the answer was unusable."""
        try:
            raw = await self.provider.generate_text(
                templates.speaker_attribution_prompt(window, lead_in=lead_in),
                json_mode=True,
                temperature=0.0,
            )
            result = json.loads(raw).get("segments")
        except (ProviderError, json.JSONDecodeError, AttributeError, TypeError) as exc:
            logger.warning("Speaker attribution failed for a window: %s", exc)
            return None

        if not _attribution_is_consistent(window, result):
            logger.warning("Speaker attribution changed the transcript in a window; discarding it")
            return None
        return [
            {**segment, "speaker": answer["speaker"]}
            for segment, answer in zip(window, result, strict=True)
        ]

    async def generate_report(self, transcript: str) -> CallReport:
        """Produce the structured analysis of a call.

        One pass when the transcript fits. When it does not — a ninety-minute
        call against a locally-served window — it is read in parts and scored
        once from what those parts observed. See :meth:`_report_in_parts`.
        """
        if not transcript.strip():
            raise AnalysisError("report", "transcript is empty")

        system = templates.report_system_prompt(self.rubric)
        wrapper = templates.report_prompt("")

        if self._fits(
            transcript,
            fixed=system + wrapper,
            output_tokens=self.provider.config.max_tokens,
        ):
            self.report_windows = 1
            self.scored_from_notes = False
            return await self._report_single_pass(transcript, system)

        return await self._report_in_parts(transcript, system)

    async def _report_single_pass(self, transcript: str, system: str) -> CallReport:
        try:
            raw = await self.provider.generate_text(
                templates.report_prompt(transcript),
                system_prompt=system,
                json_mode=True,
            )
        except ProviderError as exc:
            raise AnalysisError("report", str(exc)) from exc

        payload = _parse_json_object(raw, stage="report")
        return _validate(CallReport, payload, stage="report")

    async def _report_in_parts(self, transcript: str, system: str) -> CallReport:
        """Read a too-long call in windows, then score it once from the whole set.

        The split is deliberately *not* "produce a report per window and merge".
        ``rating`` and ``satisfaction`` are judgements about a whole call, and
        averaging them across windows is the operation that destroys the signal
        the product exists to surface — a call that is competent for fifty
        minutes and catastrophic in the last five is not "mostly fine".

        So the windows emit observations and no scores, and one final pass
        judges the call from all of them against the same rubric a short call
        is judged by. The reduction is over a far smaller body of text than the
        transcript, so it fits where the transcript did not — and when a call
        has so many parts that it does not, neighbouring notes are merged until
        it does. See :meth:`_condense`.

        Whatever cannot work is refused as early as it can be known: before
        the first request when the settings leave no room, and after the first
        part when its notes alone are too much. The parts are where the time
        goes.
        """
        # Budgeted against the provider's own completion ceiling, because that
        # is the number it will actually send as num_predict — reserving a
        # different one here would plan a window the provider then overshoots.
        output_tokens = self.provider.config.max_tokens
        wrapper = templates.observations_prompt("", index=1, total=9)
        budget = self._input_budget(
            fixed=templates.OBSERVATIONS_SYSTEM_PROMPT + wrapper,
            output_tokens=output_tokens,
        )
        scoring = system + templates.report_from_observations_prompt([], parts=9)
        if not budget or not self._input_budget(fixed=scoring, output_tokens=output_tokens):
            raise self._no_room("the analysis instructions")

        windows = prompt_budget.split_dialogue(
            transcript.splitlines(),
            max_tokens=budget,
            chars_per_token=self.provider.chars_per_token,
        )
        logger.info(
            "Transcript exceeds the configured window; reading it in %s",
            prompt_budget.describe_split(windows),
        )
        self.report_windows = len(windows)
        self.scored_from_notes = True

        def fit(notes: list[_Notes]) -> bool:
            combined = "\n\n".join(n.text for n in notes)
            return self._fits(combined, fixed=scoring, output_tokens=output_tokens)

        notes: list[_Notes] = []
        for index, window in enumerate(windows, start=1):
            seen = await self._observe("\n".join(window), index=index, total=len(windows))
            notes.append(_Notes(index, index, seen.render(index=index, total=len(windows))))
            if index == 1 and not fit(notes):
                raise self._no_room("the notes of even one part of this call")

        if not notes:
            raise AnalysisError("report", "no part of the transcript could be read")

        while not fit(notes):
            notes = await self._condense(notes, total=len(windows))

        try:
            raw = await self.provider.generate_text(
                templates.report_from_observations_prompt(
                    [n.text for n in notes], parts=len(windows)
                ),
                system_prompt=system,
                json_mode=True,
            )
        except ProviderError as exc:
            raise AnalysisError("report", f"scoring the call from its parts failed: {exc}") from exc

        payload = _parse_json_object(raw, stage="report")
        return _validate(CallReport, payload, stage="report")

    def _no_room(self, what: str) -> AnalysisError:
        """The error for settings under which a long call cannot be scored."""
        config = self.provider.config
        return AnalysisError(
            "report",
            f"the context window ({config.context_window} tokens) minus max tokens "
            f"({config.max_tokens}) and the scoring rubric leaves no room for {what}. "
            "Raise the context window, lower max tokens or shorten the rubric",
        )

    async def _condense(self, notes: list[_Notes], *, total: int) -> list[_Notes]:
        """Merge neighbouring notes, so that fewer and shorter ones remain.

        Only for a call with so many parts that their notes overflow the
        scoring prompt: around two hours under an 8,192-token ceiling. That
        used to be found out after every part had been read, and ended the
        analysis there.

        Always returns fewer notes than it was given, or raises, so the caller
        can repeat it until they fit.
        """
        output_tokens = self.provider.config.max_tokens
        fixed = templates.CONDENSE_SYSTEM_PROMPT + templates.condense_prompt([])

        groups: list[list[_Notes]] = []
        for entry in notes:
            joined = [*groups[-1], entry] if groups else [entry]
            if (
                groups
                and len(joined) <= NOTES_MERGED_AT_ONCE
                and self._fits(
                    "\n\n".join(n.text for n in joined), fixed=fixed, output_tokens=output_tokens
                )
            ):
                groups[-1] = joined
            else:
                groups.append([entry])

        if len(groups) == len(notes):
            raise self._no_room(f"the notes of this call's {total} parts")

        logger.info("Merging the notes of %d parts into %d sets", total, len(groups))
        merged: list[_Notes] = []
        for group in groups:
            if len(group) == 1:
                merged.extend(group)
                continue
            first, last = group[0].first, group[-1].last
            try:
                raw = await self.provider.generate_text(
                    templates.condense_prompt([n.text for n in group]),
                    system_prompt=templates.CONDENSE_SYSTEM_PROMPT,
                    json_mode=True,
                )
            except ProviderError as exc:
                raise AnalysisError(
                    "report", f"merging the notes of parts {first} to {last} failed: {exc}"
                ) from exc
            seen = _validate(
                CallObservations, _parse_json_object(raw, stage="report"), stage="report"
            )
            merged.append(_Notes(first, last, seen.render(index=first, last=last, total=total)))
        return merged

    async def _observe(self, part: str, *, index: int, total: int) -> CallObservations:
        """One window's observations.

        Raises on failure rather than skipping the window. A silently dropped
        window is fifteen minutes of a call that the score is not based on, and
        nothing downstream could tell that from a call where nothing happened
        in those fifteen minutes.
        """
        try:
            raw = await self.provider.generate_text(
                templates.observations_prompt(part, index=index, total=total),
                system_prompt=templates.OBSERVATIONS_SYSTEM_PROMPT,
                json_mode=True,
            )
        except ProviderError as exc:
            raise AnalysisError("report", f"part {index} of {total} failed: {exc}") from exc

        payload = _parse_json_object(raw, stage="report")
        return _validate(CallObservations, payload, stage="report")

    async def identify_speakers(self, transcript: str) -> list[SpeakerMapping]:
        """Map diarization labels onto roles such as Agent and Customer.

        The one stage that degrades instead of raising. It is cosmetic — the
        transcript is complete and correct either way, just labelled
        ``SPEAKER_00`` instead of ``Agent`` — so failing the whole upload over
        it would be a poor trade.
        """
        if not transcript.strip():
            return []

        # A sample, not the call. This decides which label is the agent, and
        # that lives in the greeting and the sign-off — sending ninety minutes
        # of dialogue to answer it was paying for the whole transcript to
        # settle a question the first and last minutes already settle, and on a
        # local model it was the difference between fitting and not. Whoever is
        # in neither end gets a few lines of their own.
        excerpt = "\n".join(
            prompt_budget.sample_speakers(
                transcript.splitlines(),
                max_tokens=SPEAKER_SAMPLE_TOKENS,
                chars_per_token=self.provider.chars_per_token,
            )
        )

        try:
            raw = await self.provider.generate_text(
                templates.speaker_mapping_prompt(excerpt),
                system_prompt=templates.SPEAKER_SYSTEM_PROMPT,
                json_mode=True,
            )
            payload = _parse_json_object(raw, stage="speakers")
            return _validate(SpeakerMappings, payload, stage="speakers").mappings
        except (AnalysisError, ProviderError) as exc:
            logger.warning("Speaker identification failed, keeping raw labels: %s", exc)
            return []


def apply_speaker_mappings(transcript: Transcript, mappings: list[SpeakerMapping]) -> Transcript:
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
