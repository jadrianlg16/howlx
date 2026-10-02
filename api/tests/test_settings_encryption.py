"""API keys saved from the settings page are encrypted at rest.

The ``ai_settings`` row used to hold them exactly as typed, so a database dump
carried every provider key. These tests run the real storage, credentials and
settings code against an in-memory stand-in for the one table.
"""

from __future__ import annotations

import logging

import pytest
from cryptography.fernet import InvalidToken
from settings_table import install_table, make_store

from app.config import RuntimeSettings
from app.credentials import slot_for
from app.storage.encryption import PREFIX, SecretBox, is_encrypted, open_value, seal_value

SECRET = "test-secret-not-for-production"
CLAUDE = ("claude", "https://api.anthropic.com/v1")


def claude_settings(**overrides) -> RuntimeSettings:
    return RuntimeSettings(ai_provider="claude", llm_model="claude-sonnet-4-5", **overrides)


def stored_row(api_key: str, **settings) -> dict:
    """A row in the per-provider layout holding one Claude key."""
    row = claude_settings(**settings).model_dump(mode="json")
    row.pop("api_key")
    row.pop("transcription_api_key")
    row["provider_keys"] = [{"provider": CLAUDE[0], "base_url": CLAUDE[1], "api_key": api_key}]
    return row


async def save_claude_key(store, key: str) -> None:
    settings, new_keys = store.resolve_submission(claude_settings(api_key=key))
    store.apply(settings, new_keys)
    assert await store.persist()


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


class TestSealAndOpen:
    def test_a_value_is_sealed_when_there_is_a_box(self):
        assert is_encrypted(seal_value("sk-1", SecretBox(SECRET)))

    def test_without_a_box_the_value_is_stored_as_before(self):
        assert seal_value("sk-1", None) == "sk-1"

    def test_an_empty_value_stays_empty(self):
        assert seal_value("", SecretBox(SECRET)) == ""

    def test_plaintext_opens_as_itself(self):
        assert open_value("sk-legacy", SecretBox(SECRET), "x") == "sk-legacy"

    def test_the_wrong_secret_opens_nothing(self, caplog):
        sealed = seal_value("sk-1", SecretBox(SECRET))
        with caplog.at_level(logging.ERROR):
            assert open_value(sealed, SecretBox("wrong-secret"), "Claude") is None
        assert "cannot be decrypted" in caplog.text

    def test_no_secret_opens_nothing(self, caplog):
        sealed = seal_value("sk-1", SecretBox(SECRET))
        with caplog.at_level(logging.ERROR):
            assert open_value(sealed, None, "Claude") is None
        assert "HOWLX_SECRET_KEY is not set" in caplog.text


class TestSettingsStore:
    async def test_a_save_writes_ciphertext(self, monkeypatch):
        table = install_table(monkeypatch)
        store = make_store(monkeypatch, secret=SECRET)

        await save_claude_key(store, "sk-ant-real")

        assert "sk-ant-real" not in table.raw
        assert is_encrypted(table.keys()[CLAUDE])
        # The live configuration is untouched: requests still get the real key.
        assert store.provider_config().api_key == "sk-ant-real"

    async def test_restore_decrypts(self, monkeypatch):
        install_table(monkeypatch, stored_row(SecretBox(SECRET).encrypt("sk-ant-real")))
        store = make_store(monkeypatch, secret=SECRET)

        assert await store.restore() is True
        assert store.provider_config().api_key == "sk-ant-real"

    async def test_plaintext_keys_are_encrypted_at_the_first_start_with_a_secret(self, monkeypatch):
        table = install_table(monkeypatch, stored_row("sk-plain"))
        store = make_store(monkeypatch, secret=SECRET)

        await store.restore()

        assert table.writes == 1
        assert "sk-plain" not in table.raw
        assert store.provider_config().api_key == "sk-plain"

    async def test_an_encrypted_row_is_not_rewritten(self, monkeypatch):
        table = install_table(monkeypatch, stored_row(SecretBox(SECRET).encrypt("sk-ant-real")))
        await make_store(monkeypatch, secret=SECRET).restore()
        assert table.writes == 0

    async def test_without_a_secret_keys_are_stored_as_entered(self, monkeypatch):
        table = install_table(monkeypatch)
        store = make_store(monkeypatch)
        assert store.encrypts_keys is False

        await save_claude_key(store, "sk-ant-real")

        assert table.keys()[CLAUDE] == "sk-ant-real"

    async def test_the_environment_key_is_never_written(self, monkeypatch):
        table = install_table(monkeypatch)
        store = make_store(monkeypatch, secret=SECRET, gemini="env-gemini-key")

        # Gemini is selected and its key comes from the environment.
        assert store.provider_config().api_key == "env-gemini-key"
        assert await store.persist()

        assert "provider_keys" in table.stored
        assert table.keys() == {}
        assert "env-gemini-key" not in table.raw

    async def test_a_changed_secret_keeps_the_ciphertext_through_a_save(self, monkeypatch):
        sealed = SecretBox(SECRET).encrypt("sk-ant-real")
        table = install_table(monkeypatch, stored_row(sealed))
        store = make_store(monkeypatch, secret="a-rotated-secret")

        assert await store.restore() is True

        # The configuration loads, minus the key it cannot read...
        assert store.current.ai_provider == "claude"
        assert store.provider_config().api_key is None
        assert store.keys.key_for(slot_for(*CLAUDE)) == ""
        # ...and the ciphertext survives, even a save, for the right secret.
        assert table.writes == 0
        assert await store.persist()
        assert table.keys()[CLAUDE] == sealed
