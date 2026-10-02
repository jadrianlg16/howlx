"""Persistence for the AI configuration the admin page edits.

See ``db/init/09-ai-settings.sql`` for why this is a table rather than process
memory, and why it is one row rather than a version history.

Both operations here are **best effort by design**. A database that is down
must not stop the service starting, and must not turn a settings save into an
error the operator cannot act on — but it must also never be silent about it,
because "your change was saved" when nothing was written is the failure that
wastes the most of someone's time. So: log loudly, report the outcome to the
caller, never raise.

This module moves the row's JSON in and out and nothing more. Its layout, the
per-provider keys and their encryption, belong to :mod:`app.credentials`.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any

from . import db

logger = logging.getLogger(__name__)

#: The single row. See the CHECK constraint in the schema.
_ROW_ID = 1


@dataclass(frozen=True, slots=True)
class Stored:
    """What :func:`load` found."""

    #: False when the table could not be read at all.
    readable: bool
    #: The stored JSON exactly as written, or None if nothing is saved.
    payload: dict[str, Any] | None = None


async def load() -> Stored:
    """The stored configuration, as written.

    Two failure modes that look identical from the caller and are not: "nobody
    has saved anything yet" is normal, while "the table cannot be read" means
    the next save will not survive a restart either. Reporting them separately
    is what lets the settings endpoint warn about the second and stay quiet
    about the first.

    Either way the caller falls back to the environment defaults, which is the
    behaviour that existed before this table — a database problem degrades to
    the old behaviour rather than to a broken start-up.
    """
    try:
        row = await db.fetch_one('SELECT "payload" FROM "ai_settings" WHERE "id" = $1', _ROW_ID)
    except Exception as exc:  # noqa: BLE001 — start-up must survive a cold database
        logger.warning("Could not read stored AI settings (%s); using environment defaults", exc)
        return Stored(readable=False)

    if not row:
        return Stored(readable=True)

    payload = row.get("payload")
    # asyncpg hands back JSONB as a string unless a codec is registered.
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except ValueError:
            logger.warning("Stored AI settings are not valid JSON; ignoring them")
            return Stored(readable=True)
    return Stored(readable=True, payload=payload if isinstance(payload, dict) else None)


async def save(payload: dict[str, Any]) -> bool:
    """Write the configuration. Returns whether it actually landed.

    The caller surfaces a false return to the operator: the change is live in
    this process either way, and they need to know it will not survive a
    restart.
    """
    try:
        await db.execute(
            """
            INSERT INTO "ai_settings" ("id", "payload", "updated_at")
            VALUES ($1, $2::jsonb, now())
            ON CONFLICT ("id") DO UPDATE
                SET "payload" = EXCLUDED."payload",
                    "updated_at" = now()
            """,
            _ROW_ID,
            json.dumps(payload),
        )
        return True
    except Exception as exc:  # noqa: BLE001 — reported, never raised
        logger.error("Could not persist AI settings: %s", exc)
        return False
