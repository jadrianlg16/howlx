"""Analysis and RAG services, driven by a fake provider — no network, no DB."""

from __future__ import annotations

import itertools
import json

import pytest

from app.providers.base import Capabilities
from app.schemas import SpeakerMapping, Transcript
from app.services import AnalysisError, CallAnalyzer, apply_speaker_mappings, rag
from app.storage import transcripts


class TestCallAnalyzer:
    @pytest.mark.asyncio
    async def test_report_is_parsed_and_validated(self, fake_provider, valid_report):
        provider = fake_provider(responses=[json.dumps(valid_report)])
        report = await CallAnalyzer(provider).generate_report("Agent: hi")
        assert report.satisfaction == 8
        assert report.category == "Finance"

    @pytest.mark.asyncio
    async def test_non_json_response_raises_instead_of_inventing_a_report(self, fake_provider):
        """The behaviour change that matters most: failures never become data.

        The old code returned a rating-0 report reading "Report generation
        failed security validation", which was then persisted to `calls` and
        counted in consultants' averages.
        """
        provider = fake_provider(responses=["Sorry, I cannot help with that."])
        with pytest.raises(AnalysisError, match="report"):
            await CallAnalyzer(provider).generate_report("Agent: hi")

    @pytest.mark.asyncio
    async def test_schema_violation_raises(self, fake_provider, valid_report):
        provider = fake_provider(responses=[json.dumps({**valid_report, "rating": 99})])
        with pytest.raises(AnalysisError):
            await CallAnalyzer(provider).generate_report("Agent: hi")

    @pytest.mark.asyncio
    async def test_code_fenced_json_is_tolerated(self, fake_provider, valid_report):
        provider = fake_provider(responses=[f"```json\n{json.dumps(valid_report)}\n```"])
        assert (await CallAnalyzer(provider).generate_report("Agent: hi")).rating == 4

    @pytest.mark.asyncio
    async def test_empty_transcript_is_rejected(self, fake_provider):
        with pytest.raises(AnalysisError, match="empty"):
            await CallAnalyzer(fake_provider()).generate_report("   ")

    @pytest.mark.asyncio
    async def test_report_prompt_carries_the_transcript_fenced(self, fake_provider, valid_report):
        provider = fake_provider(responses=[json.dumps(valid_report)])
        await CallAnalyzer(provider).generate_report("Agent: refund please")
        call = provider.text_calls[0]
        assert "refund please" in call["prompt"]
        assert call["json_mode"] is True
        assert call["system_prompt"]

    @pytest.mark.asyncio
    async def test_speaker_identification_degrades_instead_of_failing(self, fake_provider):
        """Cosmetic stage: unusable output costs labels, not the whole upload."""
        provider = fake_provider(responses=["not json at all"])
        assert await CallAnalyzer(provider).identify_speakers("Agent: hi") == []

    @pytest.mark.asyncio
    async def test_transcription_refuses_a_provider_that_cannot_do_it(self, fake_provider):
        provider = fake_provider()
        provider.capabilities = Capabilities(audio_transcription=False)
        with pytest.raises(AnalysisError, match="cannot transcribe"):
            await CallAnalyzer(provider).transcribe(b"x", "audio/wav")

    @pytest.mark.asyncio
    async def test_transcript_is_validated(self, fake_provider):
        provider = fake_provider(
            transcript=json.dumps(
                {"segments": [{"speaker": "SPEAKER_00", "text": "hi", "start": 0, "end": 1}]}
            )
        )
        result = await CallAnalyzer(provider).transcribe(b"x", "audio/wav")
        assert result.as_dialogue() == "SPEAKER_00: hi"


class TestSpeakerMapping:
    def test_unmapped_labels_are_left_alone(self):
        transcript = Transcript(
            segments=[
                {"speaker": "SPEAKER_00", "text": "a", "start": 0, "end": 1},
                {"speaker": "SPEAKER_01", "text": "b", "start": 1, "end": 2},
            ]
        )
        out = apply_speaker_mappings(transcript, [SpeakerMapping(old="SPEAKER_00", new="Agent")])
        assert [s.speaker for s in out.segments] == ["Agent", "SPEAKER_01"]

    def test_no_mappings_returns_the_transcript_unchanged(self):
        transcript = Transcript(segments=[{"speaker": "A", "text": "a", "start": 0, "end": 1}])
        assert apply_speaker_mappings(transcript, []) is transcript

    def test_two_speakers_sharing_a_role_stay_separate(self):
        """A three-party call must not collapse into two identities.

        The relabelling model is asked for roles, so on a call with two people
        on the customer side it answers "Customer" twice. Applying that
        verbatim merged two voices diarization had correctly separated, and the
        report then reasoned about a conversation that never happened.
        """
        transcript = Transcript(
            segments=[
                {"speaker": "SPEAKER_01", "text": "we have a problem", "start": 0, "end": 1},
                {"speaker": "SPEAKER_00", "text": "let me help", "start": 1, "end": 2},
                {"speaker": "SPEAKER_02", "text": "and it started monday", "start": 2, "end": 3},
            ]
        )

        out = apply_speaker_mappings(
            transcript,
            [
                SpeakerMapping(old="SPEAKER_00", new="Agent"),
                SpeakerMapping(old="SPEAKER_01", new="Customer"),
                SpeakerMapping(old="SPEAKER_02", new="Customer"),
            ],
        )

        # Numbered by first appearance in the conversation, not dict order.
        assert [seg.speaker for seg in out.segments] == [
            "Customer 1",
            "Agent",
            "Customer 2",
        ]

    def test_a_single_claimant_keeps_the_plain_role_name(self):
        transcript = Transcript(
            segments=[
                {"speaker": "SPEAKER_00", "text": "hello", "start": 0, "end": 1},
                {"speaker": "SPEAKER_01", "text": "hi", "start": 1, "end": 2},
            ]
        )

        out = apply_speaker_mappings(
            transcript,
            [
                SpeakerMapping(old="SPEAKER_00", new="Agent"),
                SpeakerMapping(old="SPEAKER_01", new="Customer"),
            ],
        )

        assert [seg.speaker for seg in out.segments] == ["Agent", "Customer"]


class TestRagInputHandling:
    @pytest.mark.parametrize("raw,expected", [("7", 7), ("call-7", 7), (7, 7), ("  7 ", 7)])
    def test_valid_call_ids(self, raw, expected):
        assert rag.parse_call_id(raw) == expected

    @pytest.mark.parametrize(
        "hostile",
        [
            "1; DROP TABLE calls",
            "1 OR 1=1",
            '1) UNION SELECT * FROM "User" --',
            "call-x",
            "",
        ],
    )
    def test_injection_payloads_are_rejected(self, hostile):
        """This is the boundary where the SQL injection used to live."""
        with pytest.raises(rag.InvalidRequest):
            rag.parse_call_id(hostile)


class TestChunking:
    @staticmethod
    def _segments(count):
        return [
            {"speaker": "A", "text": f"line {i}", "start": i, "end": i + 1} for i in range(count)
        ]

    def test_chunks_overlap(self):
        chunks = rag.chunk_transcript(1, self._segments(7), size=3, overlap=1)
        assert chunks[0].end_segment >= chunks[1].start_segment

    def test_every_segment_is_covered(self):
        segments = self._segments(7)
        chunks = rag.chunk_transcript(1, segments, size=3, overlap=1)
        covered = {i for c in chunks for i in range(c.start_segment, c.end_segment + 1)}
        assert covered == set(range(len(segments)))

    def test_segment_ranges_match_the_segments_carried(self):
        # Misaligned ranges are what attributed citations to the wrong part of a call.
        for chunk in rag.chunk_transcript(1, self._segments(7)):
            assert chunk.end_segment - chunk.start_segment + 1 == len(chunk.segments)

    def test_empty_transcript_yields_no_chunks(self):
        assert rag.chunk_transcript(1, []) == []


class TestTranscriptDecoding:
    def test_legacy_prefix_is_stripped(self):
        raw = 'TRANSCRIPT: [{"speaker":"A","text":"hi","start":0,"end":1}]'
        assert rag._decode_transcript(raw, 1)[0]["text"] == "hi"

    def test_segments_wrapper_is_accepted(self):
        raw = json.dumps({"segments": [{"speaker": "A", "text": "hi", "start": 0, "end": 1}]})
        assert len(rag._decode_transcript(raw, 1)) == 1

    def test_blank_segments_are_dropped_before_indexing(self):
        raw = json.dumps(
            [
                {"speaker": "A", "text": "  ", "start": 0, "end": 1},
                {"speaker": "B", "text": "real", "start": 1, "end": 2},
            ]
        )
        decoded = rag._decode_transcript(raw, 1)
        assert len(decoded) == 1
        assert decoded[0]["text"] == "real"

    def test_garbage_is_skipped_not_raised(self):
        assert rag._decode_transcript("not json", 1) == []
        assert rag._decode_transcript(None, 1) == []


class TestSourceSerialisation:
    def test_all_three_shapes_the_ui_may_read_are_present(self):
        source = rag.Source(
            call_id=3,
            score=0.86,
            segments=[{"speaker": "Agent", "text": "hello"}],
            start_segment=0,
            end_segment=0,
        )
        payload = source.to_dict()
        assert payload["formatted_text"]
        assert payload["text"]
        assert payload["raw_segments"]
        assert payload["call_id"] == "3"


class TestTranscriptStoragePaths:
    @pytest.mark.parametrize("hostile", ["../../etc/passwd", "a/b", "", "..", "a b"])
    def test_path_traversal_is_rejected(self, hostile):
        with pytest.raises(ValueError):
            transcripts._path_for(hostile)

    def test_normal_id_resolves_inside_the_storage_dir(self):
        assert transcripts._path_for("abc123DEF").parent == transcripts.STORAGE_DIR


class TestSeparateTranscriptionBackend:
    """Transcription and analysis can be different providers.

    They were welded together, so the only expressible configurations were
    "everything on Gemini" or "everything on OpenAI" — and a local speech
    service, which is the whole point of running one, could not be reached
    without also handing it the reasoning work.
    """

    TRANSCRIPT = (
        '{"segments": [{"speaker": "SPEAKER_00", "text": "hola", "start": 0.0, "end": 1.0}]}'
    )

    def test_one_provider_still_does_both_by_default(self, fake_provider):
        provider = fake_provider()
        analyzer = CallAnalyzer(provider)
        assert analyzer.transcriber is provider

    async def test_audio_goes_to_the_transcriber_and_not_the_analyst(self, fake_provider):
        transcriber = fake_provider(transcript=self.TRANSCRIPT)
        analyst = fake_provider()

        analyzer = CallAnalyzer(analyst, transcriber)
        transcript = await analyzer.transcribe(b"audio", "audio/ogg")

        assert [seg.text for seg in transcript.segments] == ["hola"]
        assert transcriber.transcribe_calls == 1
        # The analysis provider must not have been asked to hear anything.
        assert analyst.transcribe_calls == 0

    async def test_the_capability_check_reads_the_transcriber(self, fake_provider):
        # A Claude-shaped analyst paired with a Whisper-shaped transcriber is a
        # legitimate setup; refusing it because the ANALYST cannot hear audio is
        # the exact confusion this split removes.
        deaf_analyst = fake_provider(capabilities=Capabilities(audio_transcription=False))
        hearing_transcriber = fake_provider(
            transcript=self.TRANSCRIPT,
            capabilities=Capabilities(audio_transcription=True),
        )

        analyzer = CallAnalyzer(deaf_analyst, hearing_transcriber)
        transcript = await analyzer.transcribe(b"audio", "audio/ogg")
        assert len(transcript.segments) == 1

    async def test_a_deaf_transcriber_is_refused_by_name(self, fake_provider):
        analyzer = CallAnalyzer(
            fake_provider(),
            fake_provider(capabilities=Capabilities(audio_transcription=False)),
        )

        with pytest.raises(AnalysisError) as excinfo:
            await analyzer.transcribe(b"audio", "audio/ogg")

        assert excinfo.value.stage == "transcription"


class TestWhatASpeechBackendReallySends:
    """Pauses, silence and calls in one block are answers, not malformed ones."""

    @staticmethod
    async def transcribe(fake_provider, segments: list[dict]) -> Transcript:
        provider = fake_provider(
            transcript=json.dumps({"segments": segments}),
            capabilities=Capabilities(audio_transcription=True, audio_diarization=True),
        )
        return await CallAnalyzer(provider).transcribe(b"a", "audio/ogg")

    @staticmethod
    def segment(text, start=0.0, end=1.0) -> dict:
        return {"speaker": "SPEAKER_00", "text": text, "start": start, "end": end}

    async def test_a_pause_is_dropped(self, fake_provider):
        transcript = await self.transcribe(
            fake_provider,
            [self.segment("hola"), self.segment("  ", 1, 2), self.segment("buenas", 2, 3)],
        )
        assert [seg.text for seg in transcript.segments] == ["hola", "buenas"]

    @pytest.mark.parametrize("blank", [[], [""], [None, " \n "]])
    async def test_a_silent_recording_says_that_it_is_silent(self, fake_provider, blank):
        with pytest.raises(AnalysisError, match="no speech was detected"):
            await self.transcribe(fake_provider, [self.segment(text) for text in blank])

    async def test_a_call_in_one_block_is_divided(self, fake_provider):
        words = [f"palabra{i}" for i in range(1500)]
        transcript = await self.transcribe(
            fake_provider, [self.segment(" ".join(words), 10.0, 610.0)]
        )

        segments = transcript.segments
        assert len(segments) > 1
        assert " ".join(seg.text for seg in segments).split() == words
        assert (segments[0].start, segments[-1].end) == (10.0, 610.0)
        for before, after in itertools.pairwise(segments):
            assert before.end == after.start

    async def test_a_turn_is_one_line(self, fake_provider):
        transcript = await self.transcribe(fake_provider, [self.segment("hola\nNota: adiós")])
        assert transcript.as_dialogue().splitlines() == ["SPEAKER_00: hola Nota: adiós"]

    async def test_a_malformed_answer_is_still_refused(self, fake_provider):
        with pytest.raises(AnalysisError, match=r"segments\.0\.start"):
            await self.transcribe(fake_provider, [{"speaker": "SPEAKER_00", "text": "hola"}])


class TestUndiarizedTranscriptionIsAttributedByTheAnalyst:
    """Whisper hands back one speaker; the ANALYSIS model works out the turns.

    That pass used to live inside the OpenAI provider, which meant posting
    /chat/completions to whatever served the audio. Against OpenAI that is the
    same host and it worked; against a self-hosted speech-only service it is a
    500, and it asked faster-whisper-small to reason about a conversation.
    Reproduced live before the move: "POST /v1/chat/completions 500 Internal
    Server Error" from the local speaches container.
    """

    UNDIARIZED = (
        '{"segments": ['
        '{"speaker": "SPEAKER_00", "text": "hola", "start": 0.0, "end": 1.0},'
        '{"speaker": "SPEAKER_00", "text": "buenas", "start": 1.0, "end": 2.0}'
        "]}"
    )
    ATTRIBUTED = (
        '{"segments": ['
        '{"speaker": "SPEAKER_00", "text": "hola", "start": 0.0, "end": 1.0},'
        '{"speaker": "SPEAKER_01", "text": "buenas", "start": 1.0, "end": 2.0}'
        "]}"
    )

    async def test_the_analyst_attributes_when_the_transcriber_cannot(self, fake_provider):
        transcriber = fake_provider(
            transcript=self.UNDIARIZED,
            capabilities=Capabilities(audio_transcription=True, audio_diarization=False),
        )
        analyst = fake_provider(responses=[self.ATTRIBUTED])

        transcript = await CallAnalyzer(analyst, transcriber).transcribe(b"a", "audio/ogg")

        assert [seg.speaker for seg in transcript.segments] == ["SPEAKER_00", "SPEAKER_01"]
        # The reasoning went to the analyst, not to the speech backend.
        assert len(analyst.text_calls) == 1
        assert transcriber.text_calls == []

    async def test_a_diarizing_transcriber_is_trusted(self, fake_provider):
        transcriber = fake_provider(
            transcript=self.UNDIARIZED,
            capabilities=Capabilities(audio_transcription=True, audio_diarization=True),
        )
        analyst = fake_provider(responses=[self.ATTRIBUTED])

        transcript = await CallAnalyzer(analyst, transcriber).transcribe(b"a", "audio/ogg")

        # Gemini heard the speakers; second-guessing it from the text would be
        # strictly worse and costs a call.
        assert [seg.speaker for seg in transcript.segments] == ["SPEAKER_00", "SPEAKER_00"]
        assert analyst.text_calls == []

    async def test_a_paraphrasing_attribution_is_discarded(self, fake_provider):
        transcriber = fake_provider(
            transcript=self.UNDIARIZED,
            capabilities=Capabilities(audio_transcription=True, audio_diarization=False),
        )
        rewritten = (
            '{"segments": ['
            '{"speaker": "SPEAKER_00", "text": "hello", "start": 0.0, "end": 1.0},'
            '{"speaker": "SPEAKER_01", "text": "hi", "start": 1.0, "end": 2.0}'
            "]}"
        )
        analyst = fake_provider(responses=[rewritten])

        transcript = await CallAnalyzer(analyst, transcriber).transcribe(b"a", "audio/ogg")

        # Words changed, so the labels are not trustworthy either.
        assert [seg.text for seg in transcript.segments] == ["hola", "buenas"]
        assert [seg.speaker for seg in transcript.segments] == ["SPEAKER_00", "SPEAKER_00"]
