"""An in-memory stand-in for the ``ai_settings`` row, shared by the settings tests.

It sits behind the two db helpers the storage module calls, and hands JSONB
back as a string the way asyncpg does, so the real storage, credentials and
settings code all run unchanged.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.config import Environment, SettingsStore
from app.storage import db


class FakeTable:
    """The single ``ai_settings`` row."""

    def __init__(self, payload: dict[str, Any] | None = None) -> None:
        self.raw: str | None = json.dumps(payload) if payload is not None else None
        self.writes = 0

    async def fetch_one(self, sql: str, *args: Any) -> dict[str, Any] | None:
        assert '"ai_settings"' in sql
        return {"payload": self.raw} if self.raw is not None else None

    async def execute(self, sql: str, *args: Any) -> str:
        assert '"ai_settings"' in sql
        _row_id, payload_json = args
        self.raw = payload_json
        self.writes += 1
        return "INSERT 0 1"

    @property
    def stored(self) -> dict[str, Any]:
        assert self.raw is not None
        return json.loads(self.raw)

    def keys(self) -> dict[tuple[str, str | None], str]:
        """The stored per-backend keys, as ``{(provider, base_url): value}``."""
        return {
            (entry["provider"], entry["base_url"]): entry["api_key"]
            for entry in self.stored.get("provider_keys", [])
        }


def install_table(monkeypatch: pytest.MonkeyPatch, payload: dict[str, Any] | None = None):
    table = FakeTable(payload)
    monkeypatch.setattr(db, "fetch_one", table.fetch_one)
    monkeypatch.setattr(db, "execute", table.execute)
    return table


def make_store(
    monkeypatch: pytest.MonkeyPatch,
    *,
    secret: str = "",
    gemini: str = "",
    openai: str = "",
) -> SettingsStore:
    monkeypatch.setenv("HOWLX_SECRET_KEY", secret)
    monkeypatch.setenv("GEMINI_API_KEY", gemini)
    monkeypatch.setenv("OPENAI_API_KEY", openai)
    return SettingsStore(Environment())
