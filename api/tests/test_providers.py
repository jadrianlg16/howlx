"""Provider message mapping and payload construction.

These cover the bugs that were silent in production: a system prompt fed to
Gemini as though the model had said it, a temperature argument that went
nowhere, and three copies of the same OpenAI client drifting apart.
"""

from __future__ import annotations

from typing import ClassVar

import pytest

from app.providers import (
    Message,
    ProviderConfig,
    ProviderError,
    ProviderKind,
    Role,
    create_provider,
    describe_providers,
    get_spec,
)
from app.providers.openai_compatible import OpenAICompatibleProvider


def cfg(kind=ProviderKind.OPENAI, **kw):
    return ProviderConfig(kind=kind, model="m", api_key="k", **kw)


class TestMessageNormalisation:
    def test_unknown_role_becomes_user(self):
        # Safer than raising: an unrecognised role is far more likely a client
        # typo than an attempt to smuggle in a system instruction.
        assert Message.from_dict({"role": "wizard", "content": "hi"}).role is Role.USER

    def test_missing_content_is_empty_not_none(self):
        assert Message.from_dict({"role": "user"}).content == ""


class TestOpenAICompatiblePayload:
    def test_full_history_is_sent(self):
        provider = OpenAICompatibleProvider(cfg())
        payload = provider._build_payload(
            [Message(Role.SYSTEM, "sys"), Message(Role.USER, "a"), Message(Role.ASSISTANT, "b")],
            temperature=None,
            json_mode=False,
        )
        assert [m["role"] for m in payload["messages"]] == ["system", "user", "assistant"]

    def test_max_tokens_comes_from_config_not_a_literal(self):
        provider = OpenAICompatibleProvider(cfg(max_tokens=123))
        payload = provider._build_payload(
            [Message(Role.USER, "x")], temperature=None, json_mode=False
        )
        assert payload["max_tokens"] == 123

    def test_temperature_override_wins(self):
        provider = OpenAICompatibleProvider(cfg(temperature=0.1))
        payload = provider._build_payload(
            [Message(Role.USER, "x")], temperature=0.9, json_mode=False
        )
        assert payload["temperature"] == 0.9

    def test_json_mode_only_when_backend_supports_it(self):
        native = OpenAICompatibleProvider(cfg())
        assert "response_format" in native._build_payload(
            [Message(Role.USER, "x")], temperature=None, json_mode=True
        )

        class NoNativeJson(OpenAICompatibleProvider):
            supports_response_format = False

        assert "response_format" not in NoNativeJson(cfg())._build_payload(
            [Message(Role.USER, "x")], temperature=None, json_mode=True
        )


class FakeGeminiModel:
    """Stands in for ``genai.GenerativeModel``: records each call, answers "ok"."""

    #: Every instance, newest last; reset by the ``gemini`` fixture.
    built: ClassVar[list[FakeGeminiModel]] = []

    def __init__(self, model_name, system_instruction=None, generation_config=None):
        self.model_name = model_name
        self.system_instruction = system_instruction
        self.generation_config = generation_config
        self.calls: list[dict] = []
        FakeGeminiModel.built.append(self)

    def generate_content(self, contents, request_options=None):
        self.calls.append({"contents": contents, "request_options": request_options})

        class Response:
            candidates: ClassVar[list] = []
            text = "ok"

        return Response()


@pytest.fixture
def gemini(monkeypatch):
    """A real GoogleProvider whose SDK calls land in FakeGeminiModel."""
    from app.providers import google as google_module
    from app.providers.google import GoogleProvider

    FakeGeminiModel.built = []
    monkeypatch.setattr(google_module.genai, "GenerativeModel", FakeGeminiModel)
    monkeypatch.setattr(google_module.genai, "configure", lambda **_: None)

    def build(**kw):
        return GoogleProvider(cfg(kind=ProviderKind.GOOGLE, **kw))

    return build


def last_call(model_list: list) -> dict:
    return model_list[-1].calls[-1]


class TestGoogleRoleMapping:
    """The regression that mattered most: system prompts arriving as model turns."""

    async def test_system_is_hoisted_not_turned_into_a_model_turn(self, gemini):
        await gemini().generate_chat([Message(Role.SYSTEM, "be terse"), Message(Role.USER, "hi")])

        model = FakeGeminiModel.built[-1]
        assert model.system_instruction == "be terse"
        assert model.calls[-1]["contents"] == [{"role": "user", "parts": ["hi"]}]

    async def test_assistant_maps_to_model(self, gemini):
        await gemini().generate_chat([Message(Role.ASSISTANT, "prior"), Message(Role.USER, "next")])

        history = last_call(FakeGeminiModel.built)["contents"]
        assert [turn["role"] for turn in history] == ["model", "user"]


class TestGoogleTimeouts:
    """Gemini calls go through the SDK, not HttpTransport, so the deadline has
    to be passed on every call. Text and chat used to pass none, and fell back
    to the SDK's own 600-second default."""

    async def test_text_generation_carries_the_configured_timeout(self, gemini):
        await gemini(timeout_seconds=12.5).generate_text("hola")
        assert last_call(FakeGeminiModel.built)["request_options"] == {"timeout": 12.5}

    async def test_chat_carries_the_configured_timeout(self, gemini):
        await gemini(timeout_seconds=7.0).generate_chat([Message(Role.USER, "hola")])
        assert last_call(FakeGeminiModel.built)["request_options"] == {"timeout": 7.0}

    async def test_the_default_applies_when_none_is_configured(self, gemini):
        from app.providers import DEFAULT_TIMEOUT_SECONDS

        await gemini().generate_text("hola")
        assert last_call(FakeGeminiModel.built)["request_options"] == {
            "timeout": DEFAULT_TIMEOUT_SECONDS
        }

    async def test_transcription_keeps_its_longer_deadline(self, gemini):
        provider = gemini()
        await provider.transcribe_audio(b"OggS", "audio/ogg")
        assert last_call(FakeGeminiModel.built)["request_options"] == {
            "timeout": provider.transcription_timeout_seconds
        }

    async def test_a_longer_configured_timeout_also_lifts_transcription(self, gemini):
        await gemini(timeout_seconds=900.0).transcribe_audio(b"OggS", "audio/ogg")
        assert last_call(FakeGeminiModel.built)["request_options"] == {"timeout": 900.0}


class TestOpenAITranscriptionTimeout:
    async def _sent_timeout(self, timeout_seconds: float) -> float:
        from app.providers.openai_compatible import OpenAIProvider

        provider = OpenAIProvider(cfg(timeout_seconds=timeout_seconds))
        seen: dict[str, float] = {}

        async def post_files(path, files, *, timeout_seconds=None):
            seen["timeout"] = timeout_seconds
            return {"segments": [{"text": "hola", "start": 0.0, "end": 1.0}]}

        provider._transport.post_files = post_files
        await provider.transcribe_audio(b"RIFF", "audio/wav")
        return seen["timeout"]

    async def test_transcription_keeps_its_longer_deadline(self):
        assert await self._sent_timeout(60.0) == 300.0

    async def test_a_longer_configured_timeout_also_lifts_transcription(self):
        assert await self._sent_timeout(900.0) == 900.0


class TestGoogleModelDiscovery:
    async def test_the_listing_is_fetched_off_the_event_loop_with_a_deadline(
        self, gemini, monkeypatch
    ):
        """genai.list_models is a generator, so iterating it is what makes the
        requests. Iterated on the event loop, it stalled the single worker."""
        import threading

        from app.providers import google as google_module

        seen: dict = {}

        def list_models(*, request_options=None):
            seen["thread"] = threading.get_ident()
            seen["request_options"] = request_options

            class Entry:
                name = "models/gemini-2.5-flash"
                display_name = "Gemini 2.5 Flash"
                supported_generation_methods = ("generateContent",)
                input_token_limit = 1_048_576

            yield Entry()

        monkeypatch.setattr(google_module.genai, "list_models", list_models)

        models = await gemini().list_models()

        assert [m.id for m in models] == ["gemini-2.5-flash"]
        assert seen["thread"] != threading.get_ident()
        assert seen["request_options"] == {"timeout": google_module._DISCOVERY_TIMEOUT}


class TestRequestTimeoutSetting:
    def test_the_environment_sets_the_timeout_for_every_request(self, monkeypatch):
        from app.config import Environment, SettingsStore

        monkeypatch.setenv("AI_REQUEST_TIMEOUT_SECONDS", "90")
        store = SettingsStore(Environment())

        assert store.provider_config().timeout_seconds == 90.0
        assert store.transcription_config().timeout_seconds == 90.0

    @pytest.mark.parametrize("raw", ["", "abc", "0", "-5"])
    def test_an_unusable_value_falls_back_to_the_default(self, monkeypatch, raw):
        from app.config import Environment
        from app.providers import DEFAULT_TIMEOUT_SECONDS

        monkeypatch.setenv("AI_REQUEST_TIMEOUT_SECONDS", raw)
        assert Environment().request_timeout_seconds == DEFAULT_TIMEOUT_SECONDS


class TestClaudeTurnOrder:
    """The Messages API rejects a conversation that opens with an assistant turn."""

    @staticmethod
    def _provider_capturing(sent: list[dict]):
        from app.providers.anthropic import ClaudeProvider

        provider = ClaudeProvider(cfg(kind=ProviderKind.CLAUDE))

        async def complete(payload):
            sent.append(payload)
            return "ok"

        provider._complete = complete
        return provider

    async def test_leading_assistant_turn_is_dropped(self):
        sent: list[dict] = []
        provider = self._provider_capturing(sent)

        await provider.generate_chat(
            [
                Message(Role.SYSTEM, "sys"),
                Message(Role.ASSISTANT, "hello"),
                Message(Role.USER, "hi"),
            ]
        )

        assert [turn["role"] for turn in sent[0]["messages"]] == ["user"]
        assert sent[0]["system"] == "sys"

    async def test_only_assistant_turns_is_an_error(self):
        provider = self._provider_capturing([])
        with pytest.raises(ProviderError):
            await provider.generate_chat([Message(Role.ASSISTANT, "hello")])


class TestRegistry:
    def test_every_provider_is_constructible_and_described(self):
        described = {d["id"] for d in describe_providers()}
        assert described == {p.value for p in ProviderKind}

    def test_capabilities_come_from_the_implementation(self):
        # The UI must not be able to advertise a capability the class lacks.
        for spec in (get_spec(p) for p in ProviderKind):
            described = next(d for d in describe_providers() if d["id"] == spec.kind.value)
            capabilities = spec.implementation.capabilities
            assert described["supports_audio"] == capabilities.audio_transcription

    def test_unknown_provider_is_rejected(self):
        with pytest.raises(ProviderError):
            get_spec("not-a-provider")

    def test_google_requires_a_key(self):
        with pytest.raises(ProviderError, match="API key"):
            create_provider(ProviderConfig(kind=ProviderKind.GOOGLE, model="m"))

    def test_custom_requires_a_base_url(self):
        with pytest.raises(ProviderError, match="base URL"):
            create_provider(ProviderConfig(kind=ProviderKind.CUSTOM, model="m"))


class TestWhisperSegments:
    def test_segments_are_not_numbered_by_index(self):
        """Every segment starts unattributed.

        The old code assigned SPEAKER_00, SPEAKER_01, SPEAKER_02... by segment
        index, asserting every consecutive utterance came from a new person.
        """
        from app.providers.openai_compatible import OpenAIProvider

        whisper = {"segments": [{"text": f"line {i}", "start": i, "end": i + 1} for i in range(4)]}
        segments = OpenAIProvider._segments_from_whisper(whisper)
        assert {s["speaker"] for s in segments} == {"SPEAKER_00"}

    def test_attribution_is_rejected_if_it_rewrites_the_text(self):
        # The guard moved to the pipeline with the attribution pass it protects:
        # inferring speakers from words is a reasoning task and belongs on the
        # analysis model, not on whatever served the audio.
        from app.services.analysis import _attribution_is_consistent

        original = [{"speaker": "SPEAKER_00", "text": "hello", "start": 0.0, "end": 1.0}]
        paraphrased = [{"speaker": "SPEAKER_01", "text": "hi there", "start": 0.0, "end": 1.0}]
        relabelled = [{"speaker": "SPEAKER_01", "text": "hello", "start": 0.0, "end": 1.0}]

        assert not _attribution_is_consistent(original, paraphrased)
        assert _attribution_is_consistent(original, relabelled)
        assert not _attribution_is_consistent(original, original + original)


class TestGoogleRetries:
    """Gemini bypasses HttpTransport, so it needs its own retry behaviour.

    It is the default provider and one upload spends three calls, so on a free
    key the per-minute quota can trip mid-upload — failing an analysis that
    would have succeeded seconds later.
    """

    def test_status_is_read_from_the_attribute_or_the_message(self):
        from app.providers.google import _status_of

        class WithCode(Exception):
            code = 429

        assert _status_of(WithCode()) == 429
        assert _status_of(Exception("429 You exceeded your current quota")) == 429
        assert _status_of(Exception("504 Deadline expired")) == 504
        assert _status_of(Exception("no status here")) is None

    def test_servers_own_retry_hint_is_honoured(self):
        from app.providers.google import _retry_delay

        exc = Exception("429 quota exceeded. Please retry in 31.541927296s.")
        delay = _retry_delay(exc, attempt=0)
        # The hint plus a second of slack, not a blind exponential 1s.
        assert 32.0 <= delay <= 33.0

    def test_backoff_is_capped(self):
        from app.providers.google import _MAX_BACKOFF_SECONDS, _retry_delay

        # A daily-quota error can suggest hours; waiting that long is a hang.
        exc = Exception("429 quota exceeded. Please retry in 86400s.")
        assert _retry_delay(exc, attempt=0) == _MAX_BACKOFF_SECONDS

    def test_falls_back_to_exponential_backoff_without_a_hint(self):
        from app.providers.google import _retry_delay

        assert 1.0 <= _retry_delay(Exception("503 unavailable"), attempt=0) <= 1.5
        assert 4.0 <= _retry_delay(Exception("503 unavailable"), attempt=2) <= 4.5

    @pytest.mark.asyncio
    async def test_retries_then_succeeds(self):
        from app.providers import google as google_module

        calls = {"n": 0}

        async def flaky():
            calls["n"] += 1
            if calls["n"] < 3:
                raise Exception("429 quota exceeded. Please retry in 0.01s.")
            return "ok"

        # Patch sleep so the test does not actually wait.
        original_sleep = google_module.asyncio.sleep
        google_module.asyncio.sleep = lambda _: original_sleep(0)
        try:
            result = await google_module._with_retries(flaky, attempts=3, what="test")
        finally:
            google_module.asyncio.sleep = original_sleep

        assert result == "ok"
        assert calls["n"] == 3

    @pytest.mark.asyncio
    async def test_non_retryable_status_raises_immediately(self):
        from app.providers import google as google_module

        calls = {"n": 0}

        async def forbidden():
            calls["n"] += 1
            raise Exception("403 API key not valid")

        with pytest.raises(Exception, match="403"):
            await google_module._with_retries(forbidden, attempts=3, what="test")

        # A bad key is not going to fix itself; retrying only delays the error.
        assert calls["n"] == 1

    @pytest.mark.asyncio
    async def test_gives_up_after_the_configured_attempts(self):
        from app.providers import google as google_module

        calls = {"n": 0}

        async def always_429():
            calls["n"] += 1
            raise Exception("429 quota exceeded. Please retry in 0.01s.")

        original_sleep = google_module.asyncio.sleep
        google_module.asyncio.sleep = lambda _: original_sleep(0)
        try:
            with pytest.raises(Exception, match="429"):
                await google_module._with_retries(always_429, attempts=2, what="test")
        finally:
            google_module.asyncio.sleep = original_sleep

        assert calls["n"] == 3  # initial attempt + 2 retries


class TestMultipartTransport:
    """Audio upload must go out as multipart, not as the client's JSON type.

    `_build_headers` used to set ``Content-Type: application/json`` on the
    SHARED httpx client. httpx merges client headers before encoding the body
    and `Request._prepare()` applies the body's own headers with `setdefault`,
    so the pre-existing value won and the multipart boundary was discarded:
    OpenAI received a JSON content type wrapped around a form body, answered
    400, and 400 is not retryable — so Whisper transcription failed on every
    single upload while the settings UI advertised `supports_audio: true`.
    """

    def _provider(self):
        return OpenAICompatibleProvider(cfg())

    def test_client_headers_do_not_pin_a_content_type(self):
        client = self._provider()._transport._client
        assert "content-type" not in {k.lower() for k in client.headers}
        # The auth header still has to survive.
        assert client.headers.get("authorization") == "Bearer k"

    async def test_file_upload_sends_a_matching_boundary(self):
        import httpx

        seen: dict[str, object] = {}

        async def handler(request: httpx.Request) -> httpx.Response:
            seen["content_type"] = request.headers.get("content-type")
            seen["body"] = request.content
            return httpx.Response(200, json={"text": "ok"})

        transport = self._provider()._transport
        transport._client._transport = httpx.MockTransport(handler)

        await transport.post_files(
            "/audio/transcriptions",
            {
                "file": ("call.wav", b"RIFFDATA", "audio/wav"),
                "model": (None, "whisper-1"),
            },
        )

        content_type = str(seen["content_type"])
        assert content_type.startswith("multipart/form-data; boundary=")

        boundary = content_type.split("boundary=", 1)[1]
        assert bytes(seen["body"]).startswith(f"--{boundary}".encode())


class TestTranscriptionOutputCeiling:
    """A transcript's length comes from the recording, not from the prompt.

    Transcription shared DEFAULT_MAX_TOKENS (4,000) with the report and chat
    prompts, which capped it at roughly 7-10 minutes of audio. Past that Gemini
    stopped mid-array, `response.text` still returned the truncated string, and
    the failure surfaced as an opaque schema error at the end of a long wait.
    """

    def _provider(self):
        from app.providers.google import GoogleProvider

        return GoogleProvider(cfg(kind=ProviderKind.GOOGLE))

    def test_transcription_ceiling_is_separate_and_larger(self):
        from app.providers.base import DEFAULT_MAX_TOKENS, DEFAULT_TRANSCRIPTION_MAX_TOKENS

        config = cfg(kind=ProviderKind.GOOGLE)
        assert config.transcription_max_tokens == DEFAULT_TRANSCRIPTION_MAX_TOKENS
        assert config.transcription_max_tokens > DEFAULT_MAX_TOKENS

    def test_truncation_is_reported_as_truncation(self):
        class Reason:
            name = "MAX_TOKENS"

        class Candidate:
            finish_reason = Reason()

        class Response:
            candidates: ClassVar[list] = [Candidate()]
            # A truncated response still carries text, which is exactly why
            # this used to sail through and die further down as a JSON error.
            text = '[{"speaker": "Agent", "text": "half a transcr'

        with pytest.raises(ProviderError) as excinfo:
            self._provider()._text_of(Response())

        assert "output limit" in str(excinfo.value)

    def test_a_complete_response_still_passes_through(self):
        class Reason:
            name = "STOP"

        class Candidate:
            finish_reason = Reason()

        class Response:
            candidates: ClassVar[list] = [Candidate()]
            text = "done"

        assert self._provider()._text_of(Response()) == "done"


class TestTranscriptionModelId:
    """The transcription request must name the CONFIGURED model.

    It was hardcoded to "whisper-1", which is invisible against OpenAI's hosted
    endpoint because that is the model it needs. Point the same client at a
    self-hosted service on the same API — which is the entire reason the
    transcription backend is configurable — and the literal is wrong. Verified
    against a local speaches instance: "whisper-1" is remapped to that
    service's default and fails with "Model 'Systran/faster-whisper-large-v3'
    is not installed locally".
    """

    async def test_the_configured_model_is_sent(self):
        import httpx

        from app.providers.openai_compatible import OpenAIProvider

        seen: dict[str, object] = {}

        async def handler(request: httpx.Request) -> httpx.Response:
            seen["body"] = request.content
            return httpx.Response(
                200,
                json={"segments": [{"text": "hola", "start": 0.0, "end": 1.0}]},
            )

        provider = OpenAIProvider(
            ProviderConfig(
                kind=ProviderKind.OPENAI,
                model="Systran/faster-whisper-small",
                api_key="k",
                base_url="http://whisper:8000/v1",
            )
        )
        provider._transport._client._transport = httpx.MockTransport(handler)

        await provider.transcribe_audio(b"RIFF", "audio/wav")

        body = bytes(seen["body"])
        assert b"Systran/faster-whisper-small" in body
        assert b"whisper-1" not in body

    @pytest.mark.parametrize(
        "base_url", [None, "https://api.openai.com/v1", "https://eu.api.openai.com/v1/"]
    )
    async def test_openai_itself_is_not_sent_the_chat_model(self, base_url):
        # OpenAI for everything: the model configured is the one that writes
        # the reports, and /audio/transcriptions does not take it.
        from app.providers.openai_compatible import OpenAIProvider

        provider = OpenAIProvider(
            ProviderConfig(
                kind=ProviderKind.OPENAI, model="gpt-4o-mini", api_key="k", base_url=base_url
            )
        )
        sent: dict[str, object] = {}

        async def post_files(path, files, **kwargs):
            sent.update(files)
            return {"segments": [{"text": "hola", "start": 0.0, "end": 1.0}]}

        provider._transport.post_files = post_files
        await provider.transcribe_audio(b"RIFF", "audio/wav")

        assert sent["model"] == (None, "whisper-1")


class TestSlowModels:
    """A model that takes too long is not an address that is wrong."""

    @staticmethod
    async def attempts(monkeypatch, provider, failure) -> tuple[int, ProviderError]:
        from app.providers import _http

        async def no_wait(seconds):
            return None

        monkeypatch.setattr(_http.asyncio, "sleep", no_wait)
        calls = 0

        async def fail(method, path, **kwargs):
            nonlocal calls
            calls += 1
            raise failure

        provider._transport._client.request = fail
        with pytest.raises(ProviderError) as caught:
            await provider.generate_text("hi")
        return calls, caught.value

    @pytest.mark.parametrize("kind", [ProviderKind.OLLAMA, ProviderKind.LM_STUDIO])
    async def test_a_local_one_is_asked_once_and_the_message_says_why(self, monkeypatch, kind):
        import httpx

        from app.providers import ProviderTimeout
        from app.providers._http import UNREACHABLE

        provider = create_provider(cfg(kind=kind, timeout_seconds=150))
        calls, error = await self.attempts(monkeypatch, provider, httpx.ReadTimeout("slow"))

        assert calls == 1
        assert isinstance(error, ProviderTimeout)
        assert "150 seconds" in str(error)
        assert "AI_REQUEST_TIMEOUT_SECONDS" in str(error)
        assert UNREACHABLE not in str(error)

    async def test_a_hosted_one_is_asked_again(self, monkeypatch):
        import httpx

        provider = create_provider(cfg(max_retries=2))
        calls, error = await self.attempts(monkeypatch, provider, httpx.ReadTimeout("slow"))

        assert calls == 3
        assert "60 seconds" in str(error)

    async def test_not_connecting_is_still_an_address_problem(self, monkeypatch):
        import httpx

        from app.providers._http import UNREACHABLE

        provider = create_provider(cfg(kind=ProviderKind.OLLAMA, max_retries=1))
        calls, error = await self.attempts(monkeypatch, provider, httpx.ConnectTimeout("no"))

        assert calls == 2
        assert UNREACHABLE in str(error)
