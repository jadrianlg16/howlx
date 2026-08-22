"""Postgres access.

A thin wrapper over an asyncpg pool. Deliberately small: this service reads a
handful of columns and calls two stored functions, so an ORM would be more
machinery than the problem needs.

Two fixes over the previous ``db.py``:

* **TLS is configurable.** It was hardcoded to ``ssl='require'``, so asyncpg
  refused to connect to a local Postgres container at all — a stock image
  serves no TLS. Managed providers still get it via ``DB_SSL=true``.
* **Pool creation is not racy.** The old lazy initialiser had no lock, so two
  concurrent first requests could each build a pool and one would be orphaned,
  leaking its connections for the life of the process.

Every helper here takes bound parameters. Nothing in this module builds SQL by
string interpolation, and neither should its callers.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Sequence

import asyncpg

logger = logging.getLogger(__name__)

_pool: asyncpg.Pool | None = None
_pool_lock = asyncio.Lock()


def _ssl_setting() -> str | bool:
    """Resolve the TLS mode. Off locally, required against managed Postgres."""
    return "require" if os.getenv("DB_SSL", "").lower() == "true" else False


async def get_pool() -> asyncpg.Pool:
    """Return the shared connection pool, creating it on first use."""
    global _pool
    if _pool is not None:
        return _pool

    async with _pool_lock:
        if _pool is None:  # another coroutine may have created it while we waited
            _pool = await asyncpg.create_pool(
                host=os.getenv("DB_HOST", "db"),
                port=int(os.getenv("DB_PORT", "5432")),
                user=os.getenv("DB_USER"),
                password=os.getenv("DB_PASSWORD"),
                database=os.getenv("DB_NAME"),
                ssl=_ssl_setting(),
                min_size=1,
                max_size=10,
                # Without a timeout a wedged connection blocks a request
                # indefinitely rather than failing it.
                command_timeout=30,
            )
            logger.info("Postgres pool ready (%s)", os.getenv("DB_HOST", "db"))
    return _pool


async def fetch(sql: str, *args: Any) -> list[dict[str, Any]]:
    """Run a query and return rows as dicts.

    ``args`` are bound parameters — ``$1``, ``$2`` — never formatted into *sql*.
    """
    pool = await get_pool()
    async with pool.acquire() as connection:
        records = await connection.fetch(sql, *args)
        return [dict(record) for record in records]


async def fetch_one(sql: str, *args: Any) -> dict[str, Any] | None:
    """Run a query expected to return at most one row."""
    pool = await get_pool()
    async with pool.acquire() as connection:
        record = await connection.fetchrow(sql, *args)
        return dict(record) if record else None


async def fetch_value(sql: str, *args: Any) -> Any:
    """Run a query returning a single scalar."""
    pool = await get_pool()
    async with pool.acquire() as connection:
        return await connection.fetchval(sql, *args)


async def execute(sql: str, *args: Any) -> str:
    """Run a statement that returns no rows. Bound parameters, as above."""
    pool = await get_pool()
    async with pool.acquire() as connection:
        return await connection.execute(sql, *args)


def transaction():
    """A connection with an open transaction, for multi-statement writes.

    Used where two statements have to land together or not at all — flipping
    which rubric version is active, for instance, where a half-applied change
    would leave the analysis pipeline with no rubric at all.

        async with db.transaction() as connection:
            await connection.execute(...)
    """
    return _Transaction()


class _Transaction:
    def __init__(self) -> None:
        self._pool_context: Any = None
        self._transaction: Any = None
        self._connection: Any = None

    async def __aenter__(self) -> Any:
        pool = await get_pool()
        self._pool_context = pool.acquire()
        self._connection = await self._pool_context.__aenter__()
        self._transaction = self._connection.transaction()
        await self._transaction.start()
        return self._connection

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            if exc_type is None:
                await self._transaction.commit()
            else:
                await self._transaction.rollback()
        finally:
            await self._pool_context.__aexit__(exc_type, exc, tb)


async def healthy() -> bool:
    """Cheap connectivity probe for the health endpoint."""
    try:
        return await fetch_value("SELECT 1") == 1
    except Exception as exc:  # noqa: BLE001 - a health check reports, never raises
        logger.warning("Database health check failed: %s", exc)
        return False


async def close() -> None:
    """Close the pool on shutdown so connections are released cleanly."""
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
        logger.info("Postgres pool closed")
