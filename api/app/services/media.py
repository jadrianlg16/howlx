"""Turn whatever the user uploaded into speech audio a model will accept.

Two things used to be true at once: the upload UI accepted ``audio/*`` only,
and the bytes the user sent were forwarded to the provider untouched. So a
Teams or Zoom recording — the format most calls actually exist in — could not
be analysed at all, and an ordinary WAV was shipped at full size to a model
that resamples it to 16 kHz mono anyway.

Normalising here fixes three separate problems:

* **Video works.** ffmpeg demuxes the audio track and discards the video
  without decoding it, so an ``.mp4``/``.mov``/``.mkv`` becomes a normal
  upload.
* **Payloads collapse.** 16 kHz mono Opus is roughly 3 KB/s, so an hour of
  speech is about 11 MB instead of the ~350 MB of the WAV it came from. That
  is what makes a long recording feasible rather than a timeout.
* **The MIME type stops being a guess.** Whatever arrives, a known
  ``audio/ogg`` goes out. Uploads that arrived as ``application/octet-stream``
  used to reach the provider and come back "Unsupported MIME type".

Speech-recognition models resample to 16 kHz mono regardless, so this is not a
quality trade: it is the same signal in a smaller container.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import tempfile
from pathlib import Path

from ..providers.base import run_blocking

logger = logging.getLogger(__name__)

#: What every ASR stack resamples to internally anyway.
SPEECH_SAMPLE_RATE = 16_000

#: Opus is designed for speech at low bitrates; 24 kbps mono is transparent for
#: voice and an order of magnitude smaller than the equivalent MP3.
SPEECH_BITRATE = "24k"

OUTPUT_MIME = "audio/ogg"
OUTPUT_SUFFIX = ".ogg"

#: A long recording legitimately takes a while to demux; without a cap a
#: malformed container can hang the request forever.
FFMPEG_TIMEOUT_SECONDS = 900
FFPROBE_TIMEOUT_SECONDS = 60


class NoAudioTrack(Exception):
    """The file is readable and contains no audio — a silent screen capture,
    an image, a text file. Worth telling the user plainly: before this check
    existed, a .txt upload reached Gemini and came back with a complete,
    entirely fabricated call report."""


def _has_audio_stream(path: Path) -> bool | None:
    """True/False when ffprobe can tell, None when it cannot be asked."""
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_streams",
                "-select_streams",
                "a",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=FFPROBE_TIMEOUT_SECONDS,
            check=False,
        )
        if result.returncode != 0:
            return None
        return bool(json.loads(result.stdout).get("streams"))
    except (subprocess.TimeoutExpired, json.JSONDecodeError, ValueError, OSError) as exc:
        logger.debug("ffprobe could not inspect %s: %s", path.name, exc)
        return None


def ffmpeg_command(source: Path, target: Path) -> list[str]:
    """The transcode invocation, as a list so it is testable without running it."""
    return [
        "ffmpeg",
        # Never wait on stdin: without this a prompt from ffmpeg blocks until
        # the timeout instead of failing.
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(source),
        # Drop the video stream rather than decode and discard it.
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(SPEECH_SAMPLE_RATE),
        "-c:a",
        "libopus",
        "-b:a",
        SPEECH_BITRATE,
        # Speech-tuned Opus: better intelligibility per bit than the default
        # generic-audio mode.
        "-application",
        "voip",
        str(target),
    ]


def _transcode(path: Path) -> bytes | None:
    handle, name = tempfile.mkstemp(suffix=OUTPUT_SUFFIX, prefix="speech-")
    target = Path(name)

    try:
        # mkstemp already created the file; ffmpeg needs to overwrite it.
        os.close(handle)

        result = subprocess.run(
            ffmpeg_command(path, target),
            capture_output=True,
            text=True,
            timeout=FFMPEG_TIMEOUT_SECONDS,
            check=False,
        )

        if result.returncode != 0:
            logger.warning(
                "ffmpeg could not extract audio from %s: %s",
                path.name,
                (result.stderr or "").strip()[:300],
            )
            return None

        data = target.read_bytes()
        return data or None
    except (subprocess.TimeoutExpired, OSError) as exc:
        logger.warning("ffmpeg failed on %s: %s", path.name, exc)
        return None
    finally:
        target.unlink(missing_ok=True)


async def to_speech_audio(path: Path, *, source_mime: str) -> tuple[bytes, str]:
    """Return ``(bytes, mime)`` ready to hand to a transcription provider.

    Raises :class:`NoAudioTrack` when the file demonstrably has no audio.
    Falls back to the bytes as uploaded when ffmpeg is unavailable or fails on
    a file that is already audio — a working upload path should not start
    failing because a transcode did.
    """
    has_audio = await run_blocking(_has_audio_stream, path)

    if has_audio is False:
        raise NoAudioTrack(
            "That file has no audio track. Upload a recording, or a video that contains one."
        )

    extracted = await run_blocking(_transcode, path)
    if extracted is not None:
        logger.info(
            "Extracted speech audio from %s: %s -> %s (%d KB)",
            path.name,
            source_mime,
            OUTPUT_MIME,
            len(extracted) // 1024,
        )
        return extracted, OUTPUT_MIME

    if source_mime.startswith("audio/"):
        # Read only now: a working upload path should not start failing because
        # a transcode did, but nor should every upload pay to hold its own
        # bytes twice on the chance that it might.
        logger.warning(
            "Falling back to the uploaded bytes for %s; audio extraction failed.",
            path.name,
        )
        return await run_blocking(path.read_bytes), source_mime

    raise NoAudioTrack(
        "Could not read any audio from that file. Supported: audio recordings "
        "and video files with an audio track."
    )
