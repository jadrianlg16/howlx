"""Audio extraction: video in, speech audio out.

No network and no fixtures on disk. The command-construction and fallback
tests run anywhere; the two that actually shell out to ffmpeg skip when the
binary is absent, and synthesise their own input so nothing is checked in.
"""

from __future__ import annotations

import itertools
import shutil
import subprocess
from pathlib import Path

import pytest

from app.services import media

HAS_FFMPEG = shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None
needs_ffmpeg = pytest.mark.skipif(not HAS_FFMPEG, reason="ffmpeg/ffprobe not on PATH")


class TestFfmpegCommand:
    """The invocation is built by a pure function so it can be asserted on."""

    def test_video_is_discarded_not_decoded(self):
        command = media.ffmpeg_command(Path("in.mp4"), Path("out.ogg"))
        # -vn drops the video stream outright; without it ffmpeg decodes every
        # frame only to throw it away, which is the whole cost of the file.
        assert "-vn" in command

    def test_output_is_mono_speech_rate_opus(self):
        command = media.ffmpeg_command(Path("in.mov"), Path("out.ogg"))
        pairs = dict(itertools.pairwise(command))
        assert pairs["-ac"] == "1"
        assert pairs["-ar"] == str(media.SPEECH_SAMPLE_RATE)
        assert pairs["-c:a"] == "libopus"
        assert pairs["-application"] == "voip"

    def test_stdin_is_closed(self):
        # Without -nostdin a prompt from ffmpeg blocks until the timeout rather
        # than failing, which reads as a hung upload.
        assert "-nostdin" in media.ffmpeg_command(Path("a"), Path("b"))


class TestFallbackBehaviour:
    async def test_a_file_with_no_audio_is_refused(self, monkeypatch):
        monkeypatch.setattr(media, "_has_audio_stream", lambda _path: False)

        with pytest.raises(media.NoAudioTrack):
            await media.to_speech_audio(Path("slides.png"), source_mime="image/png")

    async def test_audio_survives_a_failed_transcode(self, monkeypatch, tmp_path):
        # A working upload path must not start failing because a transcode did.
        source = tmp_path / "call.wav"
        source.write_bytes(b"RIFF-original-bytes")

        monkeypatch.setattr(media, "_has_audio_stream", lambda _path: None)
        monkeypatch.setattr(media, "_transcode", lambda _path: None)

        data, mime = await media.to_speech_audio(source, source_mime="audio/wav")
        assert data == b"RIFF-original-bytes"
        assert mime == "audio/wav"

    async def test_a_failed_transcode_of_a_video_is_refused(self, monkeypatch, tmp_path):
        # There is no sensible fallback here: forwarding raw video bytes to a
        # transcription model is exactly the failure this module removes.
        source = tmp_path / "meeting.mp4"
        source.write_bytes(b"\x00\x00\x00\x18ftypmp42")

        monkeypatch.setattr(media, "_has_audio_stream", lambda _path: None)
        monkeypatch.setattr(media, "_transcode", lambda _path: None)

        with pytest.raises(media.NoAudioTrack):
            await media.to_speech_audio(source, source_mime="video/mp4")


@needs_ffmpeg
class TestAgainstRealFfmpeg:
    def _make(self, path: Path, args: list[str]) -> None:
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", *args, str(path)],
            check=True,
            timeout=60,
        )

    async def test_a_video_becomes_speech_audio(self, tmp_path):
        video = tmp_path / "meeting.mp4"
        # Two seconds of colour bars with a tone on the audio track.
        self._make(
            video,
            [
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=160x120:rate=10:duration=2",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=2",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-shortest",
            ],
        )

        data, mime = await media.to_speech_audio(video, source_mime="video/mp4")

        assert mime == media.OUTPUT_MIME
        # OggS is the Ogg page marker; anything else means we shipped the
        # container we were handed.
        assert data.startswith(b"OggS")
        assert len(data) < video.stat().st_size

    async def test_a_silent_video_is_refused(self, tmp_path):
        video = tmp_path / "screenshare.mp4"
        self._make(
            video,
            [
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=160x120:rate=10:duration=1",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
            ],
        )

        with pytest.raises(media.NoAudioTrack):
            await media.to_speech_audio(video, source_mime="video/mp4")
