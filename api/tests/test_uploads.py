"""The upload endpoints around the analysis: what they leave behind, what they say."""

from __future__ import annotations

import asyncio
import io
import tempfile

import pytest
from fastapi import BackgroundTasks, UploadFile

from app.routers import analysis as router
from app.schemas import CallReport, Transcript
from app.services import CallAnalyzer
from app.storage import transcripts


@pytest.mark.parametrize(
    "failure", [OSError(28, "No space left on device"), asyncio.CancelledError()]
)
async def test_an_upload_that_cannot_be_stored_leaves_no_file(monkeypatch, tmp_path, failure):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))

    async def fail(file, temp_path):
        temp_path.write_bytes(b"the part that fitted")
        raise failure

    monkeypatch.setattr(router, "_store_upload", fail)

    with pytest.raises(type(failure)):
        await router.start_upload(
            BackgroundTasks(), UploadFile(io.BytesIO(b"audio"), filename="call.wav"), None
        )

    assert list(tmp_path.iterdir()) == []


class TestTheEnvelopeSaysHowTheCallWasRead:
    @pytest.fixture
    def analyse(self, monkeypatch, tmp_path, fake_provider, valid_report):
        """Run the pipeline with the reading of the call decided by the test."""
        monkeypatch.setattr(transcripts, "STORAGE_DIR", tmp_path)

        async def probe(path, *, recorded_on=None):
            return "2026-01-01", "00:01:00"

        async def to_speech_audio(path, *, source_mime):
            return b"audio", "audio/ogg"

        monkeypatch.setattr(router.audio_service, "probe", probe)
        monkeypatch.setattr(router.media_service, "to_speech_audio", to_speech_audio)

        class Read(CallAnalyzer):
            parts = 1
            from_notes = False

            async def transcribe(self, audio_data, mime_type):
                return Transcript(
                    segments=[{"speaker": "Agent", "text": "hi", "start": 0, "end": 1}]
                )

            async def generate_report(self, transcript):
                self.report_windows = self.parts
                self.scored_from_notes = self.from_notes
                return CallReport(**valid_report)

        async def run(*, parts: int, from_notes: bool):
            analyzer = Read(fake_provider())
            analyzer.parts, analyzer.from_notes = parts, from_notes
            return await router.run_analysis(
                analyzer, tmp_path / "call.wav", filename="call.wav", mime_type="audio/wav"
            )

        return run

    async def test_a_call_read_whole_says_nothing(self, analyse):
        envelope = await analyse(parts=1, from_notes=False)
        assert not {"analysis_parts", "scored_from_notes", "notice"} & set(envelope)

    async def test_a_call_read_in_parts_says_how_many(self, analyse):
        envelope = await analyse(parts=3, from_notes=True)
        assert envelope["analysis_parts"] == 3
        assert envelope["scored_from_notes"] is True
        assert "3 parts" in envelope["notice"]

    async def test_one_part_is_still_a_report_written_from_notes(self, analyse):
        envelope = await analyse(parts=1, from_notes=True)
        assert envelope["analysis_parts"] == 1
        assert envelope["scored_from_notes"] is True
        assert "1 part " in envelope["notice"]
