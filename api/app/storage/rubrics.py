"""Versions of the scoring rubric, and the rule that one must be proven before use.

The rubric is the part of the report prompt that says how a call should be
judged. Making it editable is the point; making it editable *safely* is the
work, because its response is validated against ``CallReport`` and a rubric
that talks the model out of the contract is a 502 on every upload.

Two things stop that:

* A version is a row, not an overwrite. Activating a new one leaves the old one
  intact and one statement away.
* A version cannot be activated until it has been run against a real transcript
  and the response has parsed into ``CallReport``. ``validated_at`` is the
  record of that, and the database's partial unique index is what guarantees
  exactly one version is ever active.

See ``db/init/07-prompt-rubric.sql``.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from ..prompts import templates
from . import db

logger = logging.getLogger(__name__)


class RubricError(RuntimeError):
    """A rubric operation the caller asked for cannot be done."""


class NotValidated(RubricError):
    """Refused: this version has never produced a parseable report."""


#: Long enough for a page of scoring policy, short enough that the prompt does
#: not become the transcript's competitor for the context window.
MAX_RUBRIC_CHARS = 8_000

#: Cached because every analysis reads it and it changes about never. Safe as
#: process state because the service runs single-worker (see ``tracking.py``,
#: which depends on the same property); any write clears it.
_cache: str | None = None
_cache_loaded = False


def _forget() -> None:
    global _cache, _cache_loaded
    _cache = None
    _cache_loaded = False


async def active_body() -> str:
    """The rubric in force, falling back to the built-in default.

    Never raises: a database that is down should degrade the analysis to the
    default scoring policy, not fail the upload. The alternative — refusing to
    analyse because a *prompt customisation* is unreachable — is a worse
    outcome than analysing with the shipped rubric.
    """
    global _cache, _cache_loaded

    if _cache_loaded:
        return _cache or templates.DEFAULT_RUBRIC

    try:
        row = await db.fetch_one(
            "SELECT body FROM prompt_rubric WHERE is_active LIMIT 1"
        )
        _cache = row["body"] if row else None
        _cache_loaded = True
    except Exception as exc:  # noqa: BLE001 - see docstring
        logger.warning("Could not read the active rubric, using the default: %s", exc)
        return templates.DEFAULT_RUBRIC

    return _cache or templates.DEFAULT_RUBRIC


def _shape(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "body": row["body"],
        "note": row["note"],
        "created_at": row["created_at"].isoformat(),
        "validated_at": row["validated_at"].isoformat() if row["validated_at"] else None,
        "is_active": row["is_active"],
        "validation_sample": (
            json.loads(row["validation_sample"])
            if isinstance(row["validation_sample"], str)
            else row["validation_sample"]
        ),
    }


async def list_versions() -> list[dict[str, Any]]:
    """Every version, newest first."""
    rows = await db.fetch(
        "SELECT id, body, note, created_at, validated_at, is_active, validation_sample "
        "FROM prompt_rubric ORDER BY created_at DESC, id DESC"
    )
    return [_shape(row) for row in rows]


async def get(version_id: int) -> dict[str, Any] | None:
    row = await db.fetch_one(
        "SELECT id, body, note, created_at, validated_at, is_active, validation_sample "
        "FROM prompt_rubric WHERE id = $1",
        version_id,
    )
    return _shape(row) if row else None


async def create(body: str, note: str = "") -> dict[str, Any]:
    """Store a new draft. Never active and never validated on arrival."""
    body = body.strip()
    if not body:
        raise RubricError("A rubric cannot be empty.")
    if len(body) > MAX_RUBRIC_CHARS:
        raise RubricError(f"A rubric is limited to {MAX_RUBRIC_CHARS} characters.")

    row = await db.fetch_one(
        "INSERT INTO prompt_rubric (body, note) VALUES ($1, $2) "
        "RETURNING id, body, note, created_at, validated_at, is_active, validation_sample",
        body,
        note.strip()[:500],
    )
    assert row is not None  # RETURNING on a successful INSERT
    return _shape(row)


async def mark_validated(version_id: int, sample: dict[str, Any]) -> dict[str, Any]:
    """Record that this version produced a report that parsed."""
    row = await db.fetch_one(
        "UPDATE prompt_rubric SET validated_at = now(), validation_sample = $2::jsonb "
        "WHERE id = $1 "
        "RETURNING id, body, note, created_at, validated_at, is_active, validation_sample",
        version_id,
        json.dumps(sample),
    )
    if row is None:
        raise RubricError(f"No rubric version with id {version_id}.")
    return _shape(row)


async def activate(version_id: int) -> dict[str, Any]:
    """Put a version in force, if it has been proven to work.

    Both statements in one transaction: between the deactivate and the
    activate there is a moment with no active rubric, and an analysis landing
    in that window would silently score against the default.
    """
    version = await get(version_id)
    if version is None:
        raise RubricError(f"No rubric version with id {version_id}.")
    if version["validated_at"] is None:
        raise NotValidated(
            "This version has not been validated. Run it against a call first — "
            "an unvalidated rubric can make every analysis fail."
        )

    async with db.transaction() as connection:
        await connection.execute("UPDATE prompt_rubric SET is_active = false WHERE is_active")
        await connection.execute(
            "UPDATE prompt_rubric SET is_active = true WHERE id = $1", version_id
        )

    _forget()
    logger.info("Rubric version %s is now active", version_id)
    return await get(version_id)  # type: ignore[return-value]


async def deactivate() -> None:
    """Fall back to the built-in rubric."""
    await db.execute("UPDATE prompt_rubric SET is_active = false WHERE is_active")
    _forget()
    logger.info("Rubric reset to the built-in default")
