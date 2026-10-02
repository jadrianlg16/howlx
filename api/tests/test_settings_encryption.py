"""API keys saved from the settings page are encrypted at rest.

The ``ai_settings`` row used to hold them exactly as typed, so a database dump
carried every provider key. These tests run the real storage and settings code
against an in-memory stand-in for the one table, which hands back JSONB as a
string the way asyncpg does.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest
from cryptography.fernet import InvalidToken

from app.config import Environment, RuntimeSettings, SettingsStore
from app.storage import db
from app.storage.encryption import PREFIX, SecretBox, is_encrypted, seal, unseal

SECRET = "test-secret-not-for-production"


class FakeTable:
    """The single ``ai_settings`` row, behind the two db helpers that touch it."""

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


@pytest.fixture
def table(monkeypatch):
    def install(payload: dict[str, Any] | None = None) -> FakeTable:
        fake = FakeTable(payload)
        monkeypatch.setattr(db, "fetch_one", fake.fetch_one)
        monkeypatch.setattr(db, "execute", fake.execute)
        return fake

    return install


def store_with(monkeypatch, secret: str = "") -> SettingsStore:
    monkeypatch.setenv("HOWLX_SECRET_KEY", secret)
    monkeypatch.setenv("GEMINI_API_KEY", "")
    return SettingsStore(Environment())


def saved_row(**overrides: Any) -> dict[str, Any]:
    return RuntimeSettings(
        ai_provider="claude", llm_model="claude-sonnet-4-5", **overrides
    ).model_dump(mode="json")


class TestSecretBox:
    def test_round_trip(self):
        box = SecretBox(SECRET)
        sealed = box.encrypt("sk-ant-real")
        assert sealed.startswith(PREFIX)
        assert "sk-ant-real" not in sealed
        assert box.decrypt(sealed) == "sk-ant-real"

    def test_another_secret_cannot_read_it(self):
        sealed = SecretBox(SECRET).encrypt("sk-ant-real")
        with pytest.raises(InvalidToken):
            SecretBox("a-different-secret").decrypt(sealed)

    def test_tampering_is_detected(self):
        box = SecretBox(SECRET)
        sealed = box.encrypt("sk-ant-real")
        tampered = sealed[:-6] + ("A" if sealed[-6] != "A" else "B") + sealed[-5:]
        with pytest.raises(InvalidToken):
            box.decrypt(tampered)

    def test_no_secret_means_no_box(self):
        assert SecretBox.from_secret("") is None


class TestSealAndUnseal:
    def test_only_the_credentials_are_encrypted(self):
        payload = {"ai_provider": "claude", "api_key": "sk-1", "transcription_api_key": "sk-2"}
        sealed = seal(payload, SecretBox(SECRET))
        assert sealed["ai_provider"] == "claude"
        assert is_encrypted(sealed["api_key"]) and is_encrypted(sealed["transcription_api_key"])

    def test_empty_keys_stay_empty(self):
        assert seal({"api_key": ""}, SecretBox(SECRET)) == {"api_key": ""}

    def test_without_a_box_the_payload_is_stored_as_before(self):
        assert seal({"api_key": "sk-1"}, None) == {"api_key": "sk-1"}

    def test_a_plaintext_row_still_loads_and_asks_to_be_rewritten(self):
        opened, needs_rewrite = unseal({"api_key": "sk-legacy"}, SecretBox(SECRET))
        assert opened["api_key"] == "sk-legacy"
        assert needs_rewrite is True

    def test_nothing_to_rewrite_without_a_box(self):
        _, needs_rewrite = unseal({"api_key": "sk-legacy"}, None)
        assert needs_rewrite is False

    def test_an_unreadable_key_is_dropped_not_passed_on(self, caplog):
        sealed = seal({"api_key": "sk-1"}, SecretBox(SECRET))
        with caplog.at_level(logging.ERROR):
            opened, _ = unseal(sealed, SecretBox("wrong-secret"))
        assert opened["api_key"] == ""
        assert "cannot be decrypted" in caplog.text

    def test_an_encrypted_key_without_a_secret_is_dropped(self, caplog):
        sealed = seal({"api_key": "sk-1"}, SecretBox(SECRET))
        with caplog.at_level(logging.ERROR):
            opened, _ = unseal(sealed, None)
        assert opened["api_key"] == ""
        assert "HOWLX_SECRET_KEY is not set" in caplog.text


class TestSettingsStore:
    async def test_a_save_writes_ciphertext(self, monkeypatch, table):
        fake = table()
        store = store_with(monkeypatch, SECRET)
        store.replace(RuntimeSettings(**saved_row(api_key="sk-ant-real")))

        assert await store.persist() is True

        assert "sk-ant-real" not in fake.raw
        assert is_encrypted(fake.stored["api_key"])
        # The live configuration is untouched: requests still get the real key.
        assert store.current.api_key == "sk-ant-real"

    async def test_restore_decrypts(self, monkeypatch, table):
        table(seal(saved_row(api_key="sk-ant-real"), SecretBox(SECRET)))
        store = store_with(monkeypatch, SECRET)

        assert await store.restore() is True
        assert store.current.api_key == "sk-ant-real"
        assert store.provider_config().api_key == "sk-ant-real"

    async def test_a_plaintext_row_is_encrypted_at_the_first_start_with_a_secret(
        self, monkeypatch, table
    ):
        fake = table(saved_row(api_key="sk-legacy", transcription_api_key="sk-whisper"))
        store = store_with(monkeypatch, SECRET)

        assert await store.restore() is True

        assert store.current.api_key == "sk-legacy"
        assert fake.writes == 1
        assert "sk-legacy" not in fake.raw and "sk-whisper" not in fake.raw
        assert is_encrypted(fake.stored["api_key"])
        assert is_encrypted(fake.stored["transcription_api_key"])

    async def test_the_rewrite_does_not_copy_the_environment_key_into_the_table(
        self, monkeypatch, table
    ):
        fake = table(saved_row(api_key="", transcription_api_key="sk-whisper"))
        monkeypatch.setenv("HOWLX_SECRET_KEY", SECRET)
        monkeypatch.setenv("GEMINI_API_KEY", "env-gemini-key")
        store = SettingsStore(Environment())

        await store.restore()

        # Live: the environment key fills the gap, as it always has...
        assert store.current.api_key == "env-gemini-key"
        # ...stored: only what was there, now encrypted.
        assert fake.stored["api_key"] == ""
        assert is_encrypted(fake.stored["transcription_api_key"])
        assert "env-gemini-key" not in fake.raw

    async def test_an_encrypted_row_is_not_rewritten(self, monkeypatch, table):
        fake = table(seal(saved_row(api_key="sk-ant-real"), SecretBox(SECRET)))
        await store_with(monkeypatch, SECRET).restore()
        assert fake.writes == 0

    async def test_without_a_secret_keys_are_stored_as_before(self, monkeypatch, table):
        fake = table(saved_row(api_key="sk-legacy"))
        store = store_with(monkeypatch)

        await store.restore()
        assert fake.writes == 0
        assert store.encrypts_keys is False

        await store.persist()
        assert fake.stored["api_key"] == "sk-legacy"

    async def test_a_changed_secret_falls_back_without_overwriting_the_row(
        self, monkeypatch, table
    ):
        row = seal(saved_row(api_key="sk-ant-real"), SecretBox(SECRET))
        fake = table(row)
        store = store_with(monkeypatch, "a-rotated-secret")

        assert await store.restore() is True

        # The configuration still loads, minus the key it cannot read...
        assert store.current.ai_provider == "claude"
        assert store.current.api_key == ""
        # ...and the ciphertext is left for the right secret to recover.
        assert fake.writes == 0
        assert fake.stored == row
