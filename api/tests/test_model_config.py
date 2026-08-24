"""Model configuration: discovery, the context window, and the key sentinel.

Every case here corresponds to something the AI settings page got wrong against
a real machine running Ollama 0.31 with eleven models pulled:

* the page offered four model names, none of which existed on that host, and
  gave no way to type one that did;
* it never asked the host what it had;
* its default base URL could not work from inside a container;
* choosing a keyless provider overwrote the stored Gemini key with the string
  ``not-needed``;
* the whole configuration was lost on the next restart.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.config import RuntimeSettings
from app.providers import (
    ModelInfo,
    ProviderConfig,
    ProviderError,
    ProviderKind,
    describe_providers,
    discover_models,
    get_spec,
)
from app.providers.ollama import OllamaProvider, resolve_default_base_url


def ollama_cfg(**kw: Any) -> ProviderConfig:
    return ProviderConfig(kind=ProviderKind.OLLAMA, model="qwen3:30b", **kw)


class FakeTransport:
    """Stands in for HttpTransport, recording calls and replaying canned JSON."""

    def __init__(self, response: Any = None, error: Exception | None = None) -> None:
        self._response = response
        self._error = error
        self.gets: list[str] = []
        self.posts: list[tuple[str, dict[str, Any]]] = []

    async def get_json(self, path: str, **_: Any) -> Any:
        self.gets.append(path)
        if self._error:
            raise self._error
        return self._response

    async def post_json(self, path: str, payload: dict[str, Any], **_: Any) -> Any:
        self.posts.append((path, payload))
        if self._error:
            raise self._error
        return self._response

    async def aclose(self) -> None:
        pass


#: A trimmed copy of a real /api/tags body from Ollama 0.31.1.
TAGS_BODY = {
    "models": [
        {
            "name": "qwen3:30b",
            "model": "qwen3:30b",
            "size": 18556700761,
            "details": {
                "family": "qwen3moe",
                "parameter_size": "30.5B",
                "quantization_level": "Q4_K_M",
                "context_length": 40960,
            },
            "capabilities": ["completion", "tools"],
        },
        {
            "name": "nomic-embed-text:latest",
            "size": 274302450,
            "details": {
                "family": "nomic-bert",
                "parameter_size": "137M",
                "quantization_level": "F16",
                "context_length": 2048,
            },
            "capabilities": ["embedding"],
        },
        {
            "name": "llama3.1:8b",
            "size": 4920753328,
            "details": {
                "family": "llama",
                "parameter_size": "8.0B",
                "quantization_level": "Q4_K_M",
            },
            "capabilities": ["completion", "tools"],
        },
    ]
}


class TestOllamaDiscovery:
    async def test_tagged_names_are_returned_verbatim(self):
        provider = OllamaProvider(ollama_cfg())
        provider._transport = FakeTransport(TAGS_BODY)

        ids = [m.id for m in await provider.list_models()]

        # The tag is the whole point. A host with llama3.1:8b does NOT have
        # "llama3.1" — that resolves to :latest and 404s — which is exactly how
        # the old hardcoded list managed to be wrong about a working machine.
        assert ids == ["llama3.1:8b", "nomic-embed-text:latest", "qwen3:30b"]

    async def test_metadata_survives(self):
        provider = OllamaProvider(ollama_cfg())
        provider._transport = FakeTransport(TAGS_BODY)

        found = {m.id: m for m in await provider.list_models()}
        qwen = found["qwen3:30b"]

        assert qwen.parameter_size == "30.5B"
        assert qwen.quantization == "Q4_K_M"
        assert qwen.context_length == 40960
        assert qwen.capabilities == ("completion", "tools")

    async def test_embedding_models_are_flagged_not_dropped(self):
        provider = OllamaProvider(ollama_cfg())
        provider._transport = FakeTransport(TAGS_BODY)

        found = {m.id: m for m in await provider.list_models()}

        # Present, so the operator can see it is there, but marked — choosing
        # an embedding model as the analysis model fails every upload.
        assert found["nomic-embed-text:latest"].is_embedding_only is True
        assert found["qwen3:30b"].is_embedding_only is False

    async def test_a_response_without_models_is_an_error_not_an_empty_list(self):
        provider = OllamaProvider(ollama_cfg())
        provider._transport = FakeTransport({"unexpected": True})

        # "This host has no models" and "this is not an Ollama" are different
        # answers, and the page shows them differently.
        with pytest.raises(ProviderError):
            await provider.list_models()


class TestModelInfo:
    def test_embedding_detection_falls_back_to_the_name(self):
        # Older Ollama builds report no capabilities array at all.
        assert ModelInfo(id="nomic-embed-text:latest").is_embedding_only is True
        assert ModelInfo(id="gemma3:27b").is_embedding_only is False

    def test_a_model_that_embeds_and_completes_is_usable(self):
        assert (
            ModelInfo(id="x", capabilities=("embedding", "completion")).is_embedding_only is False
        )

    def test_serialises_for_the_settings_page(self):
        payload = ModelInfo(id="gemma3:27b", parameter_size="27.4B").as_dict()
        assert payload["id"] == "gemma3:27b"
        assert payload["label"] == "gemma3:27b"  # defaults to the id
        assert payload["embedding_only"] is False
        json.dumps(payload)  # must survive the response encoder


class TestContextWindow:
    def test_the_setting_caps_the_window_rather_than_fixing_it(self):
        # Changed from "num_ctx == the setting" once the cost of an oversized
        # window was measured: the KV cache is allocated for the window
        # declared, not the tokens used, so sending 32768 for every request
        # halved throughput on short ones. The setting is now a ceiling and the
        # window is derived per request — see tests/test_prompt_budget.py.
        provider = OllamaProvider(ollama_cfg(context_window=32768))
        window = provider._options(None, "a short prompt")["num_ctx"]
        assert window <= 32768

    def test_num_ctx_is_omitted_when_there_is_nothing_to_size_from(self):
        # Absent, not zero: Ollama must keep its own default rather than be
        # handed a number this application invented.
        assert "num_ctx" not in OllamaProvider(ollama_cfg())._options(None)

    def test_settings_carry_it_into_the_provider_config(self):
        settings = RuntimeSettings(ai_provider="ollama", llm_model="qwen3:30b", context_window=8192)
        assert settings.to_provider_config().context_window == 8192

    def test_zero_means_the_backend_default(self):
        settings = RuntimeSettings(ai_provider="ollama", llm_model="q", context_window=0)
        assert settings.to_provider_config().context_window is None


class TestBaseUrlResolution:
    def test_the_environment_wins(self, monkeypatch):
        monkeypatch.setenv("OLLAMA_BASE_URL", "http://ollama.lan:11434/")
        assert resolve_default_base_url() == "http://ollama.lan:11434"

    def test_localhost_off_container(self, monkeypatch):
        monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)
        monkeypatch.setattr("app.providers.ollama._in_container", lambda: False)
        assert resolve_default_base_url() == "http://localhost:11434"

    def test_the_host_gateway_inside_a_container(self, monkeypatch):
        monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)
        monkeypatch.setattr("app.providers.ollama._in_container", lambda: True)
        # Inside the API container, localhost is the container. The previous
        # default pointed there, so it could never reach an Ollama on the host.
        assert resolve_default_base_url() == "http://host.docker.internal:11434"

    def test_the_catalogue_offers_the_resolved_url(self):
        ollama = next(p for p in describe_providers() if p["id"] == "ollama")
        # Previously absent from the payload entirely, so the field rendered as
        # an empty box labelled "Base URL *" with no hint of a valid value.
        assert str(ollama["default_base_url"]).endswith(":11434")
        assert ollama["supports_model_discovery"] is True
        assert ollama["accepts_context_window"] is True


class TestNoKeySentinel:
    @pytest.mark.parametrize("sentinel", ["not-needed", "NOT-NEEDED", " none ", "n/a"])
    def test_sentinels_read_as_no_key(self, sentinel):
        assert RuntimeSettings(api_key=sentinel).effective_api_key == ""

    def test_a_real_key_is_untouched(self):
        assert RuntimeSettings(api_key="AIzaSyReal").effective_api_key == "AIzaSyReal"

    def test_the_environment_key_still_applies_behind_a_sentinel(self):
        # The bug this closes: selecting Ollama stored "not-needed" over the
        # saved key, and because that string is truthy it also beat the
        # environment fallback, so Gemini failed until the process restarted.
        settings = RuntimeSettings(ai_provider="google", api_key="not-needed")
        assert settings.to_provider_config(fallback_api_key="env-key").api_key == "env-key"


class TestDiscoveryEndpointBehaviour:
    async def test_an_unreachable_backend_answers_rather_than_raising(self):
        result = await discover_models(
            ollama_cfg(base_url="http://127.0.0.1:1/", max_retries=0, timeout_seconds=1.0)
        )
        # A wrong base URL is the likeliest reason to press Refresh. It has to
        # come back as a message next to the field, not as a 500.
        assert result["source"] == "catalogue"
        assert result["error"]

    async def test_a_malformed_url_answers_too(self):
        result = await discover_models(ollama_cfg(base_url="not a url", max_retries=0))
        # httpx raises InvalidURL, which is not a ProviderError — the broad
        # catch in discover_models is what keeps this a 200 with a reason.
        assert result["source"] == "catalogue"
        assert result["error"]

    async def test_the_catalogue_fallback_is_labelled_as_such(self):
        result = await discover_models(
            ollama_cfg(base_url="http://127.0.0.1:1/", max_retries=0, timeout_seconds=1.0)
        )
        # Ollama's catalogue is deliberately empty — there is no name worth
        # guessing — and "we guessed" must never be reported as "the host said".
        assert result["models"] == []
        assert result["source"] != "live"


class TestRegistryNoLongerLies:
    def test_ollama_suggests_no_models(self):
        # Regression guard. The four names that used to live here — llama3.1,
        # llama3.2, mistral, qwen2.5 — matched nothing on a real host, and
        # llama3.1 in particular was a default that 404s.
        assert get_spec(ProviderKind.OLLAMA).models == ()

    def test_every_provider_declares_whether_it_can_be_asked(self):
        for provider in describe_providers():
            assert isinstance(provider["supports_model_discovery"], bool)
            assert "default_base_url" in provider


class TestKeyFieldsPerProvider:
    def test_the_catalogue_says_which_providers_can_take_a_key(self):
        described = {p["id"]: p for p in describe_providers()}
        assert {k for k, p in described.items() if p["uses_api_key"]} == {
            "google",
            "openai",
            "claude",
            "lm_studio",
            "custom",
        }
        # Optional, not required: these can be keyless, so the page should
        # offer the field without demanding it.
        assert described["custom"]["requires_api_key"] is False
        assert described["lm_studio"]["requires_api_key"] is False


class TestBaseUrlHintsPerProvider:
    """Each provider's pre-fill has to be an address that could work."""

    def test_custom_suggests_nothing(self):
        custom = next(p for p in describe_providers() if p["id"] == "custom")
        # It inherited OpenAI's URL, so "Custom endpoint" pre-filled
        # https://api.openai.com/v1 — an address the operator did not choose,
        # for the one provider defined by pointing somewhere else.
        assert custom["default_base_url"] is None

    def test_lm_studio_is_reachable_from_a_container(self, monkeypatch):
        monkeypatch.setattr("app.providers.ollama._in_container", lambda: True)
        lm = get_spec(ProviderKind.LM_STUDIO).default_base_url
        # Same trap as Ollama's: LM Studio runs on the operator's machine, and
        # localhost inside the API container is the API container.
        assert lm == "http://host.docker.internal:1234/v1"

    def test_lm_studio_is_localhost_off_container(self, monkeypatch):
        monkeypatch.setattr("app.providers.ollama._in_container", lambda: False)
        assert get_spec(ProviderKind.LM_STUDIO).default_base_url == "http://localhost:1234/v1"

    def test_gemini_stays_pinned_and_is_not_the_moving_alias(self):
        google = next(p for p in describe_providers() if p["id"] == "google")
        # The settings page selects default_model, not models[0]. The first
        # list entry is gemini-flash-latest, whose free-tier quota runs out
        # after roughly six uploads — see the comment in registry.py.
        assert google["default_model"] == "gemini-2.5-flash"
        assert google["models"][0] != google["default_model"]


class TestContextPresets:
    """The ceiling is offered as hardware tiers, not a number to derive.

    The correct value is (VRAM - weights) / KV-cache-per-token, and that last
    term follows the model's attention design rather than its parameter count:
    measured on one 8 GB card, llama3.1:8b costs 143.6 KiB per token of context
    against gemma3:27b's 4.8, so the 27B model holds the larger window. Asking
    an operator to compute that in a form field was the wrong question.
    """

    def presets(self) -> list[dict]:
        ollama = next(p for p in describe_providers() if p["id"] == "ollama")
        return ollama["context_presets"]

    def test_ollama_offers_them(self):
        assert len(self.presets()) >= 4

    def test_every_preset_is_labelled_and_explained(self):
        for preset in self.presets():
            assert preset["label"]
            assert preset["detail"]
            assert isinstance(preset["tokens"], int)

    def test_no_ceiling_is_offered_first(self):
        # It is the default and the least surprising: size each request, cap
        # nothing, split nothing.
        assert self.presets()[0]["tokens"] == 0

    def test_the_tiers_ascend(self):
        tokens = [p["tokens"] for p in self.presets()]
        assert tokens == sorted(tokens)

    def test_every_preset_is_a_window_a_runtime_would_accept(self):
        from app.prompt_budget import CONTEXT_BUCKETS

        for preset in self.presets():
            if preset["tokens"]:
                assert preset["tokens"] in CONTEXT_BUCKETS

    def test_providers_without_a_settable_window_offer_none(self):
        # A hosted model's context is fixed by the vendor; a picker there is
        # noise that implies a control the operator does not have.
        for provider in describe_providers():
            if not provider["accepts_context_window"]:
                assert provider["context_presets"] == []

    def test_a_preset_value_still_validates_as_a_setting(self):
        # The picker is sugar over the same integer field, so nothing about the
        # stored shape changes and no migration is needed.
        for preset in self.presets():
            settings = RuntimeSettings(
                ai_provider="ollama", llm_model="q", context_window=preset["tokens"]
            )
            assert settings.context_window == preset["tokens"]
