"""Analysing a call too long to read in one piece.

Recordings over ninety minutes are ordinary. At roughly 200 tokens per minute
of speech that is 18,000 tokens of transcript before any instructions, against
a window an 8GB card can serve at full speed up to about 8,192 — so every stage
of the pipeline had to be measured against a budget rather than handed the
whole call and hoped for.
"""

from __future__ import annotations

import json
from collections.abc import Sequence

import pytest

from app.prompts import templates
from app.providers import AIProvider, Capabilities, Message, ProviderConfig, ProviderKind
from app.providers.ollama import OllamaProvider
from app.schemas import CallObservations, Transcript
from app.services.analysis import (
    ATTRIBUTION_CHARS_PER_TOKEN,
    AnalysisError,
    CallAnalyzer,
    _attribution_windows,
)

VALID_REPORT = {
    "feedback": "The agent stayed calm and resolved the duplicate charge.",
    "keyTopics": ["billing"],
    "emotions": ["frustration"],
    "sentiment": "Mixed",
    "output": "Refund issued",
    "riskWords": ["cancel"],
    "summary": "Customer was double charged and the agent refunded it.",
    "rating": 4,
    "satisfaction": 8,
    "category": "Customer Support",
}

VALID_OBSERVATIONS = {
    "notes": ["Customer reported a duplicate charge"],
    "quotes": ["I was charged twice"],
    "keyTopics": ["billing"],
    "emotions": ["frustration"],
    "riskWords": [],
    "windowSentiment": "Negative",
}


class RecordingProvider(AIProvider):
    """Answers whatever it is told to, and remembers every prompt it saw."""

    capabilities = Capabilities(audio_transcription=False, native_json_mode=True)

    def __init__(self, config: ProviderConfig, replies: list[str] | None = None) -> None:
        super().__init__(config)
        self.prompts: list[str] = []
        self.system_prompts: list[str | None] = []
        self._replies = replies or []

    def _next_reply(self) -> str:
        if self._replies:
            return self._replies.pop(0)
        return json.dumps(VALID_REPORT)

    async def generate_text(
        self, prompt: str, *, system_prompt=None, json_mode=False, temperature=None
    ) -> str:
        self.prompts.append(prompt)
        self.system_prompts.append(system_prompt)
        return self._next_reply()

    async def generate_chat(self, messages: Sequence[Message], *, temperature=None) -> str:
        return self._next_reply()


def provider_with(*, ceiling: int | None, replies: list[str] | None = None) -> RecordingProvider:
    return RecordingProvider(
        ProviderConfig(
            kind=ProviderKind.OLLAMA,
            model="llama3.1:8b",
            context_window=ceiling,
            max_tokens=1000,
        ),
        replies,
    )


def transcript_of(minutes: int) -> str:
    """Roughly *minutes* of dialogue, at the density of the real cached calls."""
    turn = (
        "Agent: Thank you for calling support, let me pull up that account.\n"
        "Customer: I was charged twice for the same invoice and nobody called back.\n"
    )
    return turn * (minutes * 5)


class TestShortCallsAreUnchanged:
    async def test_one_pass_when_it_fits(self):
        provider = provider_with(ceiling=32768)
        analyzer = CallAnalyzer(provider)

        await analyzer.generate_report(transcript_of(3))

        assert len(provider.prompts) == 1
        assert analyzer.report_windows == 1

    async def test_one_pass_when_there_is_no_ceiling_at_all(self):
        # Hosted providers. Splitting a call they can read whole would cost
        # cross-call reasoning to solve a problem they do not have.
        provider = provider_with(ceiling=None)
        analyzer = CallAnalyzer(provider)

        await analyzer.generate_report(transcript_of(200))

        assert len(provider.prompts) == 1
        assert analyzer.report_windows == 1

    async def test_an_empty_transcript_still_raises(self):
        analyzer = CallAnalyzer(provider_with(ceiling=8192))
        with pytest.raises(AnalysisError):
            await analyzer.generate_report("   ")


class StagedProvider(RecordingProvider):
    """Answers according to which stage is asking.

    Counting replies off a list does not work here: the number of windows falls
    out of the transcript length and the budget, so a fixture that assumes a
    count silently feeds an observations reply to the scoring pass.
    """

    async def generate_text(
        self, prompt: str, *, system_prompt=None, json_mode=False, temperature=None
    ) -> str:
        self.prompts.append(prompt)
        self.system_prompts.append(system_prompt)
        if "not judging the call" in (system_prompt or ""):
            return json.dumps(VALID_OBSERVATIONS)
        return json.dumps(VALID_REPORT)


class TestLongCallsAreReadInParts:
    def analyzer_for(self, minutes: int, ceiling: int = 8192):
        provider = StagedProvider(
            ProviderConfig(
                kind=ProviderKind.OLLAMA,
                model="llama3.1:8b",
                context_window=ceiling,
                max_tokens=1000,
            )
        )
        return CallAnalyzer(provider), provider, transcript_of(minutes)

    async def test_a_ninety_minute_call_is_split(self):
        analyzer, provider, text = self.analyzer_for(90)

        report = await analyzer.generate_report(text)

        assert analyzer.report_windows > 1
        # One prompt per window, plus the single scoring pass.
        assert len(provider.prompts) == analyzer.report_windows + 1
        assert report.rating == 4

    async def test_the_windows_are_asked_for_observations_not_scores(self):
        analyzer, provider, text = self.analyzer_for(90)
        await analyzer.generate_report(text)

        window_systems = provider.system_prompts[:-1]
        # Averaging per-window ratings is the obvious design and it is wrong:
        # a call that is competent for fifty minutes and catastrophic in the
        # last five is not "mostly fine". Windows must not be asked to score.
        assert all("not judging the call" in (s or "") for s in window_systems)
        assert all('"rating"' not in (s or "") for s in window_systems)

    async def test_the_scoring_pass_uses_the_operator_rubric(self):
        analyzer, provider, text = self.analyzer_for(90)
        analyzer.rubric = "SCORE STRICTLY: anything short of perfect is a 2."
        await analyzer.generate_report(text)

        # A long call must be judged by the same policy as a short one, or the
        # dashboards stop being comparable — which is most of what they are for.
        assert "SCORE STRICTLY" in (provider.system_prompts[-1] or "")

    async def test_no_dialogue_is_dropped_across_the_windows(self):
        analyzer, provider, text = self.analyzer_for(90)
        await analyzer.generate_report(text)

        seen = "".join(provider.prompts[:-1])
        for line in text.splitlines():
            assert line in seen

    async def test_a_failed_window_fails_the_report(self):
        # Not skipped. A silently dropped window is fifteen minutes the score
        # is not based on, and nothing downstream could tell that apart from
        # fifteen minutes in which nothing happened.
        replies = [json.dumps(VALID_OBSERVATIONS), "this is not json"]
        provider = provider_with(ceiling=8192, replies=replies + ["{}"] * 200)
        analyzer = CallAnalyzer(provider)

        with pytest.raises(AnalysisError):
            await analyzer.generate_report(transcript_of(90))

    async def test_a_window_too_small_for_the_instructions_says_so(self):
        provider = provider_with(ceiling=1200)
        with pytest.raises(AnalysisError, match="context window") as caught:
            await CallAnalyzer(provider).generate_report(transcript_of(90))
        # The two settings share one space, so either of them is the fix.
        assert "max tokens" in str(caught.value)
        assert provider.prompts == []


#: Notes as a model writes them, a few hundred tokens a part, rather than the
#: single line the other tests get by with.
FULL_OBSERVATIONS = {
    "notes": [f"Note {i}: the customer described the charge once more." for i in range(8)],
    "quotes": ["I was charged twice and nobody called me back"] * 4,
    "keyTopics": ["billing", "refund"],
    "emotions": ["frustration"],
    "riskWords": ["cancel"],
    "windowSentiment": "Negative",
}


class NoteTaker(RecordingProvider):
    """Writes full notes for each part, and shorter ones when asked to merge."""

    def __init__(self, *, max_tokens: int = 4000) -> None:
        super().__init__(
            ProviderConfig(
                kind=ProviderKind.OLLAMA,
                model="llama3.1:8b",
                context_window=8192,
                max_tokens=max_tokens,
            )
        )

    def seen(self, system: str) -> list[str]:
        """The prompts sent with *system*."""
        sent = zip(self.prompts, self.system_prompts, strict=True)
        return [prompt for prompt, prompt_system in sent if prompt_system == system]

    async def generate_text(
        self, prompt: str, *, system_prompt=None, json_mode=False, temperature=None
    ) -> str:
        self.prompts.append(prompt)
        self.system_prompts.append(system_prompt)
        if system_prompt in (
            templates.OBSERVATIONS_SYSTEM_PROMPT,
            templates.CONDENSE_SYSTEM_PROMPT,
        ):
            return json.dumps(FULL_OBSERVATIONS)
        return json.dumps(VALID_REPORT)


class TestTheNotesHaveToFitToo:
    async def test_notes_that_fit_are_scored_as_they_are(self):
        provider = NoteTaker()
        await CallAnalyzer(provider).generate_report(transcript_of(30))
        assert provider.seen(templates.CONDENSE_SYSTEM_PROMPT) == []

    @pytest.mark.parametrize("minutes", [180, 480])
    async def test_too_many_are_merged_until_they_fit(self, minutes):
        # The analysis used to stop here, after every part had been read.
        provider = NoteTaker()
        analyzer = CallAnalyzer(provider)

        report = await analyzer.generate_report(transcript_of(minutes))

        assert report.rating == 4
        assert provider.seen(templates.CONDENSE_SYSTEM_PROMPT)
        final = provider.prompts[-1]
        room = 8192 - 4000 - len(templates.report_system_prompt()) / 3.2
        assert len(final) / 3.2 < room

    async def test_every_part_is_in_the_score_and_in_order(self):
        provider = NoteTaker()
        analyzer = CallAnalyzer(provider)
        await analyzer.generate_report(transcript_of(180))

        covered: list[int] = []
        for line in provider.prompts[-1].splitlines():
            if not line.startswith("--- Part"):
                continue
            numbers = [int(word) for word in line.partition(" of ")[0].split() if word.isdigit()]
            covered += range(numbers[0], numbers[-1] + 1)
        assert covered == list(range(1, analyzer.report_windows + 1))

    async def test_a_rubric_that_leaves_no_room_for_notes_stops_at_the_first_part(self):
        provider = NoteTaker()
        analyzer = CallAnalyzer(provider, rubric="Score it strictly. " * 420)

        with pytest.raises(AnalysisError, match="rubric"):
            await analyzer.generate_report(transcript_of(180))

        assert len(provider.prompts) <= 1

    async def test_a_part_with_a_note_too_many_does_not_lose_the_call(self):
        assert len(CallObservations(notes=["n"] * 40).notes) == 12

    async def test_one_part_scored_from_its_notes_says_so(self):
        # Fits in a prompt of its own, and not beside a rubric this long.
        provider = NoteTaker()
        analyzer = CallAnalyzer(provider, rubric="Score it strictly. " * 210)

        await analyzer.generate_report(transcript_of(9))

        assert analyzer.report_windows == 1
        assert analyzer.scored_from_notes is True

        await analyzer.generate_report(transcript_of(1))
        assert analyzer.scored_from_notes is False


class TestTheProviderAndTheSplitMeasureAlike:
    """The service cuts the call; the provider decides whether a part fits.

    The provider corrects its estimate with every answer, starting with the
    JSON of speaker attribution, which is far denser than prose. The service
    kept cutting with the starting guess, so on a call in Spanish the first
    part was refused, and so was every long call after it until a restart.
    """

    @pytest.fixture
    def dense(self, monkeypatch):
        """Ollama with a model that makes *ratio* characters into a token."""
        monkeypatch.setattr(OllamaProvider, "_chars_per_token", {})

        def build(ratio: float) -> OllamaProvider:
            provider = OllamaProvider(
                ProviderConfig(kind=ProviderKind.OLLAMA, model="llama3.1:8b", context_window=8192)
            )

            async def post_json(path, payload, **kwargs):
                text = payload["prompt"] + payload.get("system", "")
                tokens = int(len(text) / ratio)
                # What the runtime would do instead of answering.
                assert tokens < payload["options"]["num_ctx"]
                notes = "not judging the call" in payload.get("system", "")
                reply = VALID_OBSERVATIONS if notes else VALID_REPORT
                return {"response": json.dumps(reply), "prompt_eval_count": tokens}

            provider._transport.post_json = post_json
            return provider

        return build

    @pytest.mark.parametrize("ratio", [2.6, 2.9, 3.2, 4.4])
    async def test_long_calls_keep_working_one_after_another(self, dense, ratio):
        for _ in range(4):
            analyzer = CallAnalyzer(dense(ratio))
            report = await analyzer.generate_report(transcript_of(60))
            assert report.rating == 4
            assert analyzer.report_windows > 1


class TestObservationsCarryNoScores:
    def test_the_schema_has_no_rating_or_satisfaction(self):
        fields = set(CallObservations.model_fields)
        assert "rating" not in fields
        assert "satisfaction" not in fields

    def test_a_window_sentiment_is_named_so_it_cannot_be_mistaken(self):
        # "sentiment" on a window would read as the sentiment of the call at
        # every call site that touched it.
        assert "windowSentiment" in CallObservations.model_fields
        assert "sentiment" not in CallObservations.model_fields

    def test_rendering_keeps_the_part_number(self):
        rendered = CallObservations(**VALID_OBSERVATIONS).render(index=3, total=7)
        # The scoring pass has to know the parts are sequential: the outcome of
        # the call is in the last one, not the first.
        assert "Part 3 of 7" in rendered
        assert "I was charged twice" in rendered


class TestSpeakerIdentificationIsSampled:
    async def test_it_does_not_send_the_whole_call(self):
        provider = provider_with(ceiling=8192, replies=[json.dumps({"mappings": []})])
        analyzer = CallAnalyzer(provider)
        text = transcript_of(90)

        await analyzer.identify_speakers(text)

        assert len(provider.prompts[0]) < len(text) / 2

    async def test_it_keeps_the_greeting_and_the_sign_off(self):
        provider = provider_with(ceiling=8192, replies=[json.dumps({"mappings": []})])
        analyzer = CallAnalyzer(provider)
        lines = [f"Agent: turn {i}" for i in range(2000)]

        await analyzer.identify_speakers("\n".join(lines))

        # Which label is the agent is settled by the opening and the close.
        assert lines[0] in provider.prompts[0]
        assert lines[-1] in provider.prompts[0]

    async def test_it_hears_from_somebody_who_was_only_there_in_the_middle(self):
        provider = provider_with(ceiling=8192, replies=[json.dumps({"mappings": []})])
        lines = [f"SPEAKER_0{i % 2}: turn {i} of a long conversation" for i in range(2000)]
        lines[1000] = "SPEAKER_02: Good afternoon, I am the supervisor"

        await CallAnalyzer(provider).identify_speakers("\n".join(lines))

        assert lines[1000] in provider.prompts[0]


class TestSpeakerAttributionIsWindowed:
    def unattributed(self, count: int) -> Transcript:
        return Transcript(
            segments=[
                {
                    "speaker": "SPEAKER_00",
                    "text": f"utterance number {i}",
                    "start": float(i),
                    "end": float(i) + 1,
                }
                for i in range(count)
            ]
        )

    def test_a_window_is_no_larger_than_its_answer_may_be(self):
        segments = [
            {"speaker": "SPEAKER_00", "text": "x" * 80, "start": float(i), "end": i + 1.0}
            for i in range(60)
        ]
        small = _attribution_windows(segments, max_tokens=1000)
        assert [s for window in small for s in window] == segments
        for window in small:
            answer = json.dumps({"segments": window}, ensure_ascii=False, indent=2)
            assert len(answer) / ATTRIBUTION_CHARS_PER_TOKEN <= 1000

        assert [len(w) for w in _attribution_windows(segments, max_tokens=8000)] == [40, 20]
        # Not even one fits: still asked for, one at a time.
        assert len(_attribution_windows(segments, max_tokens=10)) == 60

    def test_the_model_is_told_that_a_label_is_a_person(self):
        # Without it llama3.1:8b numbered every segment, or alternated blindly.
        prompt = templates.speaker_attribution_prompt([{"speaker": "SPEAKER_00", "text": "Hola"}])
        assert "A label is a person, not a turn" in prompt

    async def test_a_long_transcript_is_attributed_in_windows(self):
        transcript = self.unattributed(200)

        def attributed_reply(prompt: str) -> str:
            fenced = prompt.split("<<<TRANSCRIPT_DATA>>>")[1].split("<<<END_TRANSCRIPT_DATA>>>")[0]
            segments = json.loads(fenced)
            for index, seg in enumerate(segments):
                seg["speaker"] = f"SPEAKER_0{index % 2}"
            return json.dumps({"segments": segments})

        class Windowed(RecordingProvider):
            async def generate_text(
                self, prompt, *, system_prompt=None, json_mode=False, temperature=None
            ):
                self.prompts.append(prompt)
                return attributed_reply(prompt)

        provider = Windowed(
            ProviderConfig(
                kind=ProviderKind.OLLAMA, model="m", context_window=8192, max_tokens=1000
            )
        )
        analyzer = CallAnalyzer(provider)

        result = await analyzer._attribute_speakers(transcript)

        # The whole call used to go in one request whose response had to repeat
        # every segment verbatim; past a few hundred segments the completion ran
        # out, the count came back short, the consistency guard rejected it, and
        # the call silently kept SPEAKER_00 throughout.
        assert len(provider.prompts) > 1
        assert len(result.segments) == 200
        assert len({seg.speaker for seg in result.segments}) == 2

    async def test_text_and_timings_are_never_altered(self):
        transcript = self.unattributed(90)
        # A provider that paraphrases: every window must be rejected.
        provider = provider_with(
            ceiling=8192,
            replies=[
                json.dumps(
                    {"segments": [{"speaker": "Agent", "text": "different", "start": 0, "end": 1}]}
                )
            ]
            * 50,
        )
        analyzer = CallAnalyzer(provider)

        result = await analyzer._attribute_speakers(transcript)

        assert [s.text for s in result.segments] == [s.text for s in transcript.segments]

    async def test_one_bad_window_does_not_lose_the_others(self):
        transcript = self.unattributed(90)

        class HalfBroken(RecordingProvider):
            calls = 0

            async def generate_text(
                self, prompt, *, system_prompt=None, json_mode=False, temperature=None
            ):
                self.prompts.append(prompt)
                HalfBroken.calls += 1
                if HalfBroken.calls == 1:
                    return "not json at all"
                fenced = prompt.split("<<<TRANSCRIPT_DATA>>>")[1].split(
                    "<<<END_TRANSCRIPT_DATA>>>"
                )[0]
                segments = json.loads(fenced)
                for seg in segments:
                    seg["speaker"] = "Agent"
                return json.dumps({"segments": segments})

        HalfBroken.calls = 0
        provider = HalfBroken(
            ProviderConfig(
                kind=ProviderKind.OLLAMA, model="m", context_window=8192, max_tokens=1000
            )
        )
        result = await CallAnalyzer(provider)._attribute_speakers(transcript)

        # The failed window keeps its raw labels; the rest are still attributed.
        speakers = {seg.speaker for seg in result.segments}
        assert "SPEAKER_00" in speakers and "Agent" in speakers
        assert len(result.segments) == 90
        # And it is not shown to the next one as if it had been attributed.
        assert "already been attributed" not in provider.prompts[1]
        assert "already been attributed" in provider.prompts[2].replace("\n", " ")

    @staticmethod
    def answering(change) -> RecordingProvider:
        """A model that labels every segment, with *change* applied to its answer."""

        class Labelling(RecordingProvider):
            async def generate_text(
                self, prompt, *, system_prompt=None, json_mode=False, temperature=None
            ):
                self.prompts.append(prompt)
                fenced = prompt.split("<<<TRANSCRIPT_DATA>>>")[1].split(
                    "<<<END_TRANSCRIPT_DATA>>>"
                )[0]
                segments = [{**seg, "speaker": "Agent"} for seg in json.loads(fenced)]
                change(len(self.prompts), segments)
                return json.dumps({"segments": segments})

        return Labelling(
            ProviderConfig(
                kind=ProviderKind.OLLAMA, model="m", context_window=8192, max_tokens=1000
            )
        )

    async def test_only_the_label_is_taken_from_the_answer(self):
        def reset_the_times(call, segments):
            segments[-1]["start"] = 0.0
            del segments[0]["end"]

        transcript = self.unattributed(90)
        result = await CallAnalyzer(self.answering(reset_the_times))._attribute_speakers(transcript)

        assert {seg.speaker for seg in result.segments} == {"Agent"}
        times = [(seg.start, seg.end) for seg in transcript.segments]
        assert [(seg.start, seg.end) for seg in result.segments] == times

    async def test_a_window_without_labels_falls_back_alone(self):
        def forget_a_label(call, segments):
            if call == 2:
                del segments[5]["speaker"]

        transcript = self.unattributed(90)
        result = await CallAnalyzer(self.answering(forget_a_label))._attribute_speakers(transcript)

        speakers = [seg.speaker for seg in result.segments]
        windows = _attribution_windows(
            [seg.model_dump() for seg in transcript.segments], max_tokens=1000
        )
        first, second = len(windows[0]), len(windows[1])
        rest = 90 - first - second
        assert speakers == ["Agent"] * first + ["SPEAKER_00"] * second + ["Agent"] * rest


class TestTranscriptLength:
    def test_a_two_hour_call_is_not_rejected_outright(self):
        # The cap was 1000 segments, which at one segment per five to ten
        # seconds is between eighty minutes and three hours — and the upload
        # ceiling accepts far longer. Past it the whole transcript failed
        # validation and the upload 502'd, after transcription had been paid for.
        segments = [
            {"speaker": "SPEAKER_00", "text": f"line {i}", "start": float(i), "end": float(i) + 1}
            for i in range(1500)
        ]
        assert len(Transcript(segments=segments).segments) == 1500

    def test_as_lines_matches_as_dialogue(self):
        transcript = Transcript(
            segments=[{"speaker": "Agent", "text": "hello", "start": 0, "end": 1}]
        )
        assert "\n".join(transcript.as_lines()) == transcript.as_dialogue()
