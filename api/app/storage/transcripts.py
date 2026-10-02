"""On-disk cache of analysed calls.

After ``POST /upload`` produces a report, the result is written here under a
generated id. ``POST /chat`` later loads it by that id so the per-call assistant
can answer questions without re-running the analysis.

This is a cache, not a system of record — the durable copy is the ``calls``
table, written by the Next.js app once the user assigns a company and client.
Compose mounts a named volume over the directory so it survives a container
recreate; without that, every ``docker compose up -d`` silently emptied the
assistant's memory while the database rows stayed put.

Two fixes over the previous ``temp_storage.py``:

* **Ids are validated before they reach the filesystem.** The id was
  interpolated straight into a path, so ``../``-style input escaped the
  storage directory.
* **Writes are atomic.** It wrote directly to the destination, so a crash or a
  full disk mid-write left a truncated file that failed to parse forever after.
  Now it writes to a temporary file and renames, which is atomic on POSIX.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from ..providers.base import run_blocking

logger = logging.getLogger(__name__)

#: Absolute, so it does not depend on the process's working directory. The old
#: relative path silently resolved somewhere else whenever the CWD changed.
STORAGE_DIR = Path(os.getenv("TRANSCRIPT_STORAGE_DIR", "/app/transcript_storage"))

#: Ids are generated as UUID hex or simple slugs; anything else is rejected.
_SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


class TranscriptNotFound(FileNotFoundError):
    """No cached analysis exists for the requested id."""


def _path_for(transcript_id: str) -> Path:
    """Resolve an id to a file path, refusing anything that could escape."""
    if not _SAFE_ID.match(transcript_id or ""):
        raise ValueError(f"Invalid transcript id: {transcript_id!r}")
    return STORAGE_DIR / f"transcript_{transcript_id}.json"


def _write_atomic(path: Path, payload: dict[str, Any]) -> None:
    """Serialise to a temp file in the same directory, then rename over."""
    path.parent.mkdir(parents=True, exist_ok=True)
    # Same directory, so the rename stays on one filesystem and is atomic.
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, path)
    except BaseException:
        # Never leave a stray temp file behind on failure.
        with contextlib.suppress(OSError):
            os.unlink(tmp_name)
        raise


async def save(transcript_id: str, payload: dict[str, Any]) -> None:
    """Cache one analysed call. Overwrites any existing entry for the id."""
    path = _path_for(transcript_id)
    record = {"id": transcript_id, **payload}
    await run_blocking(_write_atomic, path, record)
    logger.info("Cached analysis %s", transcript_id)


def _read(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


async def load(transcript_id: str) -> dict[str, Any]:
    """Load a cached analysis.

    Raises :class:`TranscriptNotFound` when it is absent — including when the
    file exists but is unreadable, since a corrupt cache entry is functionally
    the same as a missing one and the caller's recovery is identical.
    """
    path = _path_for(transcript_id)
    if not path.exists():
        raise TranscriptNotFound(f"No cached analysis for id {transcript_id!r}")

    try:
        return await run_blocking(_read, path)
    except (json.JSONDecodeError, OSError) as exc:
        logger.error("Cached analysis %s is unreadable: %s", transcript_id, exc)
        raise TranscriptNotFound(
            f"Cached analysis for id {transcript_id!r} is corrupt"
        ) from exc


def ensure_storage_dir() -> None:
    """Create the storage directory at startup, so the first save cannot fail."""
    try:
        STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        logger.error("Could not create %s: %s", STORAGE_DIR, exc)
