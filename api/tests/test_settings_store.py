"""What the settings page may save, and what a save must not lose.

The service starts without its database on purpose, and a stored row can stop
validating after an upgrade. Either way it runs on defaults with the operator's
API keys out of sight, and the next save used to write that state over the row:
one press of Save and every stored key was gone.
"""

from __future__ import annotations

import json

import httpx
import pytest
from settings_table import install_table, make_store

from app import config
from app.config import RuntimeSettings
from app.main import create_app
from app.providers import _http
from app.providers.openai_compatible import OpenAIProvider
from app.routers import settings as settings_router
from app.services import context_shortfall
from app.storage import db

CLAUDE_KEY = "sk-ant-1111"
GEMINI_KEY = "AIza-2222"

ROW = {
    "ai_provider": "google",
    "llm_model": "gemini-2.5-flash",
    "provider_keys": [
        {"provider": "google", "base_url": None, "api_key": GEMINI_KEY},
        {"provider": "claude", "base_url": "https://api.anthropic.com/v1", "api_key": CLAUDE_KEY},
    ],
}


@pytest.fixture
async def page(monkeypatch):
    """The settings endpoints over a stored row: ``(client, store, table)``."""
    table = install_table(monkeypatch, ROW)
    store = make_store(monkeypatch)
    monkeypatch.setattr(settings_router, "settings_store", store)
    monkeypatch.setattr(config.environment, "admin_token", "")
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
        yield client, store, table


@pytest.fixture
def sent(monkeypatch):
    """The JSON of every request a REST provider makes."""
    requests: list[dict] = []

    async def record(self, method, path, **kwargs):
        requests.append(kwargs.get("json") or {})
        return {"response": "OK"}

    monkeypatch.setattr(_http.HttpTransport, "_request", record)
    return requests


def stored_keys(table) -> set[str]:
    return set(table.keys().values())


class TestASaveKeepsTheStoredKeys:
    async def test_when_the_database_was_down_at_start_up(self, page, monkeypatch):
        client, store, table = page

        async def down(sql, *args):
            raise OSError("connection refused")

        with monkeypatch.context() as outage:
            outage.setattr(db, "fetch_one", down)
            assert await store.restore() is False

        response = await client.post(
            "/settings", json={"ai_provider": "ollama", "llm_model": "llama3.1:8b"}
        )

        assert response.json()["persisted"] is True
        assert table.stored["ai_provider"] == "ollama"
        assert stored_keys(table) == {GEMINI_KEY, CLAUDE_KEY}

    async def test_when_the_stored_settings_no_longer_validate(self, page):
        client, store, table = page
        table.raw = json.dumps({**ROW, "max_tokens": 64_000})

        assert await store.restore() is False
        # The defaults are in force, with the saved key behind them.
        assert store.provider_config().api_key == GEMINI_KEY

        await client.post("/settings", json={"ai_provider": "ollama", "llm_model": "llama3.1:8b"})
        assert stored_keys(table) == {GEMINI_KEY, CLAUDE_KEY}

    async def test_a_key_entered_meanwhile_wins_over_the_stored_one(self, page):
        client, _, table = page
        await client.post(
            "/settings",
            json={"ai_provider": "google", "llm_model": "gemini-2.5-flash", "api_key": "AIza-new"},
        )
        assert stored_keys(table) == {"AIza-new", CLAUDE_KEY}

    async def test_nothing_is_written_while_the_keys_cannot_be_read(self, page, monkeypatch):
        client, _, table = page
        before = table.raw

        async def down(sql, *args):
            raise OSError("connection refused")

        monkeypatch.setattr(db, "fetch_one", down)
        response = await client.post(
            "/settings", json={"ai_provider": "ollama", "llm_model": "llama3.1:8b"}
        )

        # Live, and said to be unsaved, rather than saved over the keys.
        assert response.status_code == 200
        assert response.json()["persisted"] is False
        assert table.raw == before


class TestTheWindowHasToHoldTheAnswerToo:
    @pytest.mark.parametrize(
        ("ceiling", "max_tokens", "works"),
        [
            (None, 32_000, True),
            (0, 32_000, True),
            (8192, 4000, True),
            (4096, 1000, True),
            (4096, 4000, False),
            (8192, 8000, False),
        ],
    )
    def test_the_two_limits_are_judged_together(self, ceiling, max_tokens, works):
        assert (context_shortfall(ceiling, max_tokens) is None) is works

    async def test_saving_refuses_the_pair_and_names_both(self, page):
        client, store, _ = page
        response = await client.post(
            "/settings",
            json={
                "ai_provider": "ollama",
                "llm_model": "llama3.1:8b",
                "context_window": 8192,
                "max_tokens": 8000,
            },
        )
        assert response.status_code == 400
        detail = response.json()["detail"].lower()
        assert "context window" in detail and "max tokens" in detail
        assert store.current.ai_provider != "ollama"

    async def test_the_connection_test_refuses_it_without_asking_the_model(self, page, sent):
        client, *_ = page
        response = await client.post(
            "/test_provider",
            json={
                "provider": "ollama",
                "model": "llama3.1:8b",
                "context_window": 8192,
                "max_tokens": 8000,
            },
        )
        assert response.json()["success"] is False
        assert "max tokens" in response.json()["error"].lower()
        assert sent == []

    async def test_the_connection_test_asks_with_the_max_tokens_in_use(self, page, sent):
        client, store, _ = page
        store.replace(RuntimeSettings(max_tokens=1234))
        body = {"provider": "ollama", "model": "llama3.1:8b", "context_window": 8192}

        await client.post("/test_provider", json=body)
        await client.post("/test_provider", json={**body, "max_tokens": 777})

        assert [r["options"]["num_predict"] for r in sent] == [1234, 777]


class TestTheTranscriptionModel:
    def test_blank_uses_a_model_the_transcription_provider_knows(self):
        settings = RuntimeSettings(
            ai_provider="openai", llm_model="gpt-4o-mini", transcription_provider="google"
        )
        assert settings.to_transcription_config().model == "gemini-2.5-flash"

    def test_blank_with_openai_is_its_speech_model(self):
        settings = RuntimeSettings(
            ai_provider="google", llm_model="gemini-2.5-flash", transcription_provider="openai"
        )
        provider = OpenAIProvider(settings.to_transcription_config())
        assert provider.transcription_model == "whisper-1"

    def test_a_named_one_is_kept(self):
        settings = RuntimeSettings(
            transcription_provider="openai", transcription_model="Systran/faster-whisper-small"
        )
        provider = OpenAIProvider(settings.to_transcription_config())
        assert provider.transcription_model == "Systran/faster-whisper-small"

    async def test_a_server_of_ones_own_needs_it_named(self, page):
        client, store, _ = page
        body = {
            "ai_provider": "ollama",
            "llm_model": "llama3.1:8b",
            "transcription_provider": "openai",
            "transcription_base_url": "http://127.0.0.1:8000/v1",
        }

        refused = await client.post("/settings", json=body)
        assert refused.status_code == 400
        assert "model" in refused.json()["detail"]
        assert store.current.transcription_provider is None

        named = {**body, "transcription_model": "Systran/faster-whisper-small"}
        assert (await client.post("/settings", json=named)).status_code == 200


async def test_the_settings_page_does_not_say_that_a_port_is_open_but_silent(monkeypatch):
    # A slow model has its own message when it is writing a report. Here the
    # address is whatever was typed, and "connected, no answer" describes it.
    async def silent(self, method, path, **kwargs):
        raise httpx.ReadTimeout("no answer")

    monkeypatch.setattr(httpx.AsyncClient, "request", silent)
    body = {"provider": "ollama", "model": "m", "base_url": "http://127.0.0.1:5432"}

    # The test client is httpx too, so the routes are called directly.
    tested = await settings_router.test_provider(body, None)
    listed = await settings_router.list_provider_models(body, None)

    assert _http.UNREACHABLE in tested["error"]
    assert _http.UNREACHABLE in listed["error"]
