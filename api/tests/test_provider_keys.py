"""Each API key belongs to one provider and endpoint, and is never sent anywhere else.

The settings used to hold a single ``api_key`` for whichever provider was
selected, and the admin form sends the key back masked to mean "keep it". So
selecting the custom provider, pointing it at an address of your choosing and
pressing Save sent the stored Gemini key there with every request, without
anyone having seen it. ``/test_provider`` and ``/providers/models`` did the same
in one request, without saving anything.

These tests drive the real endpoints in-process. The table is in memory, and
outbound provider HTTP is recorded rather than sent.
"""

from __future__ import annotations

import httpx
import pytest
from settings_table import install_table, make_store

from app import config
from app.credentials import KeyNotAvailable, slot_for
from app.main import create_app
from app.providers import _http
from app.routers import settings as settings_router
from app.storage.encryption import SecretBox, is_encrypted

GEMINI_KEY = "AIza-gemini-secret-1234"
ATTACKER = "https://attacker.example/v1"
REFUSAL = "enter a key for this provider"


@pytest.fixture
def outbound(monkeypatch):
    """Every request a REST provider makes: ``(base_url, Authorization)``."""
    sent: list[tuple[str, str | None]] = []

    async def record(self, method, path, **kwargs):
        base_url = str(self._client.base_url).rstrip("/")
        sent.append((base_url, self._client.headers.get("authorization")))
        return {"choices": [{"message": {"content": "OK"}}], "data": [{"id": "model-a"}]}

    monkeypatch.setattr(_http.HttpTransport, "_request", record)
    return sent


@pytest.fixture
async def api(monkeypatch):
    """A factory for ``(client, store, table)`` wired to the real settings router."""
    clients: list[httpx.AsyncClient] = []

    def build(*, row=None, secret="", gemini="", openai=""):
        table = install_table(monkeypatch, row)
        store = make_store(monkeypatch, secret=secret, gemini=gemini, openai=openai)
        monkeypatch.setattr(settings_router, "settings_store", store)
        monkeypatch.setattr(config.environment, "admin_token", "")
        client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=create_app()), base_url="http://api"
        )
        clients.append(client)
        return client, store, table

    yield build
    for client in clients:
        await client.aclose()


async def save(client, **fields):
    response = await client.post("/settings", json=fields)
    assert response.status_code == 200, response.text
    return response.json()


async def with_saved_gemini_key(api):
    client, store, table = api()
    await save(client, ai_provider="google", llm_model="gemini-2.5-flash", api_key=GEMINI_KEY)
    masked = (await client.get("/settings")).json()["api_key"]
    assert masked == "********1234"
    return client, store, table, masked


def refused(response) -> bool:
    return response.status_code == 400 and REFUSAL in response.json()["detail"].lower()


class TestTheExploit:
    async def test_saving_a_custom_endpoint_with_the_masked_key_is_refused(self, api, outbound):
        client, store, table, masked = await with_saved_gemini_key(api)

        response = await client.post(
            "/settings",
            json={
                "ai_provider": "custom",
                "llm_model": "m",
                "base_url": ATTACKER,
                "api_key": masked,
            },
        )

        assert refused(response)
        # Nothing changed, nothing was sent, nothing was written.
        assert store.current.ai_provider == "google"
        assert store.provider_config().api_key == GEMINI_KEY
        assert outbound == []
        assert ATTACKER not in table.raw

    async def test_the_connection_test_refuses_it_too(self, api, outbound):
        client, *_, masked = await with_saved_gemini_key(api)

        response = await client.post(
            "/test_provider",
            json={"provider": "custom", "model": "m", "base_url": ATTACKER, "api_key": masked},
        )

        assert refused(response)
        assert outbound == []

    async def test_model_discovery_refuses_it_too(self, api, outbound):
        client, *_, masked = await with_saved_gemini_key(api)

        response = await client.post(
            "/providers/models",
            json={"provider": "custom", "base_url": ATTACKER, "api_key": masked},
        )

        assert refused(response)
        assert outbound == []

    async def test_openai_pointed_elsewhere_does_not_get_the_environment_key(self, api, outbound):
        client, *_ = api(openai="sk-env-openai-5678")

        response = await client.post(
            "/test_provider",
            json={
                "provider": "openai",
                "model": "m",
                "base_url": ATTACKER,
                "api_key": "********5678",
            },
        )

        assert refused(response)
        assert outbound == []

    async def test_a_real_key_for_the_new_endpoint_is_what_gets_sent(self, api, outbound):
        client, *_ = await with_saved_gemini_key(api)

        response = await client.post(
            "/test_provider",
            json={"provider": "custom", "model": "m", "base_url": ATTACKER, "api_key": "sk-mine"},
        )

        assert response.status_code == 200 and response.json()["success"] is True
        assert outbound == [(ATTACKER, "Bearer sk-mine")]


class TestKeysStayWithTheirProvider:
    async def test_switching_away_and_back_keeps_each_key(self, api, outbound):
        client, store, table = api()
        await save(client, ai_provider="google", llm_model="gemini-2.5-flash", api_key=GEMINI_KEY)
        await save(
            client, ai_provider="claude", llm_model="claude-sonnet-4-5", api_key="sk-ant-5678"
        )
        # Ollama sends no key, so the masked Claude key the form carries is ignored.
        await save(
            client,
            ai_provider="ollama",
            llm_model="qwen3:30b",
            base_url="http://localhost:11434",
            api_key="********5678",
        )
        assert store.provider_config().api_key is None

        # Back to Gemini with its own mask, then Claude with an empty field.
        await save(
            client, ai_provider="google", llm_model="gemini-2.5-flash", api_key="********1234"
        )
        assert store.provider_config().api_key == GEMINI_KEY
        await save(client, ai_provider="claude", llm_model="claude-sonnet-4-5", api_key="")
        assert store.provider_config().api_key == "sk-ant-5678"

        assert set(table.keys()) == {
            ("google", None),
            ("claude", "https://api.anthropic.com/v1"),
        }

    async def test_another_providers_mask_is_refused_even_where_a_key_is_saved(self, api):
        client, *_ = await with_saved_gemini_key(api)
        await save(
            client, ai_provider="claude", llm_model="claude-sonnet-4-5", api_key="sk-ant-5678"
        )

        response = await client.post(
            "/settings",
            json={
                "ai_provider": "google",
                "llm_model": "gemini-2.5-flash",
                "api_key": "********5678",
            },
        )

        assert refused(response)

    async def test_a_custom_key_is_bound_to_its_base_url(self, api, outbound):
        client, store, _ = api()
        here = "http://llm.internal:8080/v1"
        await save(
            client, ai_provider="custom", llm_model="m", base_url=here, api_key="sk-here-9999"
        )

        moved = await client.post(
            "/settings",
            json={
                "ai_provider": "custom",
                "llm_model": "m",
                "base_url": ATTACKER,
                "api_key": "********9999",
            },
        )
        assert refused(moved)

        # The same address, spelled with a trailing slash, is the same endpoint.
        await save(
            client, ai_provider="custom", llm_model="m", base_url=here + "/", api_key="********9999"
        )
        assert store.provider_config().api_key == "sk-here-9999"

    async def test_the_settings_page_learns_which_backends_have_keys(self, api):
        client, *_ = await with_saved_gemini_key(api)
        body = (await client.get("/settings")).json()
        assert body["available_keys"] == [
            {"provider": "google", "base_url": None, "source": "saved"}
        ]
        assert GEMINI_KEY not in str(body)


class TestTheCurrentSettingsPage:
    """The request shapes AIProviderSettings.tsx sends today."""

    async def test_load_then_save_unchanged(self, api):
        client, store, _, _ = await with_saved_gemini_key(api)

        # The page spreads the whole GET response into its state and posts it back.
        loaded = (await client.get("/settings")).json()
        payload = {**loaded, "base_url": None, "context_window": 0, "transcription_provider": None}
        response = await client.post("/settings", json=payload)

        assert response.status_code == 200
        assert store.provider_config().api_key == GEMINI_KEY

    async def test_switching_to_ollama_keeps_working(self, api):
        client, store, _, _ = await with_saved_gemini_key(api)
        loaded = (await client.get("/settings")).json()

        # handleProviderChange keeps api_key, so the Gemini mask comes along.
        payload = {
            **loaded,
            "ai_provider": "ollama",
            "llm_model": "qwen3:30b",
            "base_url": "http://host.docker.internal:11434",
            "context_window": 0,
            "transcription_provider": None,
        }
        response = await client.post("/settings", json=payload)

        assert response.status_code == 200
        assert store.current.ai_provider == "ollama"

    async def test_switching_to_a_custom_endpoint_needs_a_key_entered(self, api, outbound):
        client, *_ = await with_saved_gemini_key(api)
        loaded = (await client.get("/settings")).json()

        payload = {
            **loaded,
            "ai_provider": "custom",
            "llm_model": "m",
            "base_url": "http://llm.internal:8080/v1",
            "context_window": 0,
            "transcription_provider": None,
        }
        assert refused(await client.post("/settings", json=payload))
        # An empty field is accepted: no key is saved there, so none is sent.
        response = await client.post("/settings", json={**payload, "api_key": ""})
        assert response.status_code == 200


class TestMigration:
    """Rows written before keys were stored per provider."""

    @staticmethod
    def legacy_row(**fields) -> dict:
        row = {
            "transcription_engine": "ai_provider",
            "llm_model": "claude-sonnet-4-5",
            "ai_provider": "claude",
            "api_key": "sk-ant-legacy-1234",
            "base_url": None,
            "temperature": 0.1,
            "max_tokens": 4000,
            "context_window": None,
            "transcription_provider": "openai",
            "transcription_model": "whisper-1",
            "transcription_api_key": "sk-whisper-5678",
            "transcription_base_url": None,
        }
        row.update(fields)
        return row

    async def test_a_single_key_row_moves_to_its_own_provider(self, monkeypatch):
        table = install_table(monkeypatch, self.legacy_row())
        store = make_store(monkeypatch, gemini="env-gemini")

        assert await store.restore() is True

        assert store.provider_config().api_key == "sk-ant-legacy-1234"
        assert store.transcription_config().api_key == "sk-whisper-5678"
        # Each key went to exactly one backend, and nowhere else.
        assert table.keys() == {
            ("claude", "https://api.anthropic.com/v1"): "sk-ant-legacy-1234",
            ("openai", "https://api.openai.com/v1"): "sk-whisper-5678",
        }
        assert "api_key" not in table.stored and "transcription_api_key" not in table.stored
        with pytest.raises(KeyNotAvailable):
            store.resolve_key("custom", ATTACKER, "********1234")
        with pytest.raises(KeyNotAvailable):
            store.resolve_key("google", None, "********1234")

    async def test_an_encrypted_single_key_row_migrates_and_stays_encrypted(self, monkeypatch):
        secret = "migration-secret"
        sealed = SecretBox(secret).encrypt("sk-ant-legacy-1234")
        table = install_table(
            monkeypatch, self.legacy_row(api_key=sealed, transcription_provider=None)
        )
        store = make_store(monkeypatch, secret=secret)

        await store.restore()

        assert store.provider_config().api_key == "sk-ant-legacy-1234"
        stored = table.keys()
        assert list(stored) == [("claude", "https://api.anthropic.com/v1")]
        assert is_encrypted(stored[("claude", "https://api.anthropic.com/v1")])

    async def test_an_unused_transcription_key_is_not_carried_over(self, monkeypatch):
        table = install_table(monkeypatch, self.legacy_row(transcription_provider=None))
        await make_store(monkeypatch).restore()
        assert list(table.keys()) == [("claude", "https://api.anthropic.com/v1")]

    async def test_a_sentinel_is_not_migrated_as_a_key(self, monkeypatch):
        table = install_table(
            monkeypatch,
            self.legacy_row(
                ai_provider="ollama", api_key="not-needed", transcription_provider=None
            ),
        )
        await make_store(monkeypatch).restore()
        assert table.keys() == {}


def test_slots_ignore_trailing_slashes_and_host_case():
    assert slot_for("custom", "HTTP://LLM.Internal:8080/v1/") == slot_for(
        "custom", "http://llm.internal:8080/v1"
    )
    assert slot_for("openai", None) == slot_for("openai", "https://api.openai.com/v1")
    assert slot_for("openai", None) != slot_for("openai", ATTACKER)
