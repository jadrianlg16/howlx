"""Audio file metadata: when it was recorded, and how long it runs.

Three sources are tried in order, because no single one covers every format the
product accepts:

1. **mutagen** — reads container tags. Cheap and gives a recording date when the
   recorder wrote one.
2. **wave** — exact for PCM ``.wav``, which the in-browser recorder produces.
3. **ffprobe** — handles everything else, at the cost of a subprocess.

Duration matters beyond display: it is stored on the call and drives the
"average call time" figure on the dashboard.
"""

from __future__ import annotations

import contextlib
import json
import logging
import wave
from datetime import datetime
from pathlib import Path

from ..providers.base import run_blocking

logger = logging.getLogger(__name__)

#: ffprobe is a subprocess; without a cap a malformed file can hang a request.
FFPROBE_TIMEOUT_SECONDS = 30


def _from_mutagen(path: Path) -> tuple[str | None, float | None]:
    try:
        from mutagen import File as MutagenFile

        media = MutagenFile(str(path))
        if media is None:
            return None, None

        duration = getattr(getattr(media, "info", None), "length", None)

        raw_date = None
        for key in ("date", "creation_time", "©day", "TDRC"):
            value = media.tags.get(key) if media.tags else None
            if value:
                raw_date = str(value[0] if isinstance(value, list) else value)
                break

        return normalise_date(raw_date) if raw_date else None, duration
    except Exception as exc:  # noqa: BLE001 - metadata is best-effort by nature
        logger.debug("mutagen could not read %s: %s", path.name, exc)
        return None, None


def _from_wave(path: Path) -> float | None:
    try:
        with contextlib.closing(wave.open(str(path), "rb")) as handle:
            rate = handle.getframerate()
            return handle.getnframes() / float(rate) if rate else None
    except Exception:  # noqa: BLE001 - not a PCM wav, which is fine
        return None


def _from_ffprobe(path: Path) -> float | None:
    import subprocess

    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=FFPROBE_TIMEOUT_SECONDS,
            check=False,
        )
        if result.returncode != 0:
            return None
        duration = json.loads(result.stdout).get("format", {}).get("duration")
        return float(duration) if duration else None
    except (subprocess.TimeoutExpired, json.JSONDecodeError, ValueError, OSError) as exc:
        logger.debug("ffprobe could not read %s: %s", path.name, exc)
        return None


def normalise_date(raw: str) -> str | None:
    """Coerce the many date formats found in audio tags into ISO ``YYYY-MM-DD``.

    This used to emit ``DD/MM/YYYY``. Its only consumers are JavaScript, and
    ``new Date("07/08/2026")`` applies the US month-first heuristic: 7 August
    parsed as 8 July, and anything from the 13th on was ``Invalid Date`` and
    fell back to "now". ISO-8601 is unambiguous in both languages, and the
    date is formatted for display at the point it is rendered.
    """
    if not raw:
        return None

    candidate = raw.strip().replace("Z", "").split(".")[0]
    for fmt in (
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%Y",
        # Still accepted on the way IN: audio tags written by other tools use
        # it, and it is what this function itself emitted before.
        "%d/%m/%Y",
    ):
        try:
            return datetime.strptime(candidate, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue

    logger.debug("Unrecognised date format in audio metadata: %r", raw)
    return None


def format_duration(seconds: float | None) -> str:
    """Render seconds as ``HH:MM:SS``, or ``N/A`` when unknown."""
    if seconds is None:
        return "N/A"
    total = int(seconds)
    hours, remainder = divmod(total, 3600)
    minutes, secs = divmod(remainder, 60)
    return f"{hours:02}:{minutes:02}:{secs:02}"


def _probe(path: Path, recorded_on: str | None = None) -> tuple[str | None, float | None]:
    recorded_at, duration = _from_mutagen(path)
    if duration is None:
        duration = _from_wave(path) or _from_ffprobe(path)
    if recorded_at is None and recorded_on:
        recorded_at = normalise_date(recorded_on)
    if recorded_at is None:
        # Fall back to the file's own mtime — for an upload that is when it
        # arrived, which is the closest thing to a recording date available.
        with contextlib.suppress(OSError):
            recorded_at = datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
    return recorded_at, duration


async def probe(path: Path, *, recorded_on: str | None = None) -> tuple[str, str]:
    """Return ``(recorded_at, duration)`` as display strings.

    ``recorded_on`` is the uploader's own idea of the date, used when the file
    carries none. It beats the arrival time because that is read on this
    machine's clock: in a container on UTC, an evening call in Mexico was dated
    tomorrow.

    Runs off the event loop: ffprobe is a subprocess and the tag readers do
    blocking file I/O.
    """
    recorded_at, duration = await run_blocking(_probe, path, recorded_on)
    return (
        recorded_at or datetime.now().strftime("%Y-%m-%d"),
        format_duration(duration),
    )
