"""Providers that speak the OpenAI ``/chat/completions`` dialect.

OpenAI, LM Studio, a custom self-hosted endpoint, and Ollama's compatibility
shim are the *same wire protocol*. The original code had them as four separate
classes with byte-for-byte identical ``generate_text`` and ``generate_chat``
bodies — roughly 150 duplicated lines, and four places to fix every bug.

Here there is one implementation. Each concrete provider is a handful of lines
declaring what differs: the default base URL, how the key is presented, and
whether the backend really honours native JSON mode.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from typing import Any
from urllib.parse import urlsplit

from ._http import HttpTransport, extract_text
from .base import (
    AIProvider,
    Capabilities,
    Message,
    ModelInfo,
    ProviderConfig,
    ProviderError,
    Role,
)

logger = logging.getLogger(__name__)


class OpenAICompatibleProvider(AIProvider):
    """Base implementation for any OpenAI-compatible chat endpoint."""

    #: Used when the config supplies no ``base_url``.
    default_base_url: str = "https://api.openai.com/v1"
    #: Some local runtimes accept the parameter and ignore it, producing prose
    #: where JSON was promised. Those set this to ``False`` so we fall back to
    #: instructing the model in the prompt instead.
    supports_response_format: bool = True
    #: Whether a request that got no answer in time is worth sending again.
    retry_timeouts: bool = True

    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=True,
        system_instructions=True,
        model_discovery=True,
    )

    def __init__(self, config: ProviderConfig) -> None:
        super().__init__(config)
        self._transport = HttpTransport(
            provider=self.name,
            model=self.model,
            base_url=config.base_url or self.default_base_url,
            headers=self._build_headers(),
            timeout_seconds=config.timeout_seconds,
            max_retries=config.max_retries,
            secret=config.api_key,
            retry_timeouts=self.retry_timeouts,
        )

    # -- wire format ---------------------------------------------------------

    def _build_headers(self) -> dict[str, str]:
        # Deliberately no Content-Type. These headers are installed on the
        # SHARED httpx client, and httpx merges client headers before
        # encoding a request body: a pre-set application/json wins over the
        # multipart type post_files() needs, so the boundary is discarded and
        # the audio upload goes out as JSON. Whisper transcription could never
        # succeed. httpx sets the right Content-Type per request for both
        # json= and files= when we leave it alone.
        headers = {**self.config.extra_headers}
        if self.config.api_key:
            headers["Authorization"] = f"Bearer {self.config.api_key}"
        return headers

    def _build_payload(
        self,
        messages: Sequence[Message],
        *,
        temperature: float | None,
        json_mode: bool,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role.value, "content": m.content} for m in messages],
            "temperature": self._resolved_temperature(temperature),
            # Reads the configured value rather than a hardcoded literal.
            "max_tokens": self.config.max_tokens,
        }
        if json_mode and self.supports_response_format:
            payload["response_format"] = {"type": "json_object"}
        return payload

    async def _complete(
        self,
        messages: Sequence[Message],
        *,
        temperature: float | None,
        json_mode: bool = False,
    ) -> str:
        payload = self._build_payload(messages, temperature=temperature, json_mode=json_mode)
        data = await self._transport.post_json("/chat/completions", payload)
        return extract_text(
            data,
            "choices",
            0,
            "message",
            "content",
            provider=self.name,
            model=self.model,
        )

    # -- interface -----------------------------------------------------------

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str | None = None,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        messages: list[Message] = []
        if system_prompt:
            messages.append(Message(Role.SYSTEM, system_prompt))

        if json_mode and not self.supports_response_format:
            prompt = f"{prompt}\n\nRespond with valid JSON only, and no surrounding prose."

        messages.append(Message(Role.USER, prompt))
        return await self._complete(messages, temperature=temperature, json_mode=json_mode)

    async def generate_chat(
        self,
        messages: Sequence[Message],
        *,
        temperature: float | None = None,
    ) -> str:
        if not messages:
            raise ProviderError(
                "generate_chat requires at least one message",
                provider=self.name,
                model=self.model,
            )
        # The full history goes to the model — this dialect represents system,
        # user and assistant turns natively, so nothing needs collapsing.
        return await self._complete(messages, temperature=temperature)

    #: Ids matching any of these are hidden from the analysis-model picker.
    #: They are real models, just not ones that can write a call report —
    #: offering them is offering a configuration that fails on the next upload.
    non_chat_markers: tuple[str, ...] = (
        "embed",
        "whisper",
        "tts-",
        "dall-e",
        "moderation",
        "rerank",
        "image",
        "audio",
        "realtime",
        "transcribe",
    )

    async def list_models(self) -> list[ModelInfo]:
        """``GET /models``, which every implementation of this dialect serves.

        LM Studio and llama.cpp answer with whatever the operator has loaded —
        exactly the list the settings page previously had no way to obtain and
        so left as a free-text box with no hint of what was valid.
        """
        data = await self._transport.get_json("/models", timeout_seconds=20.0)
        raw = data.get("data")
        if not isinstance(raw, list):
            raise ProviderError(
                "Unexpected /models response: no 'data' array",
                provider=self.name,
                model=self.model,
            )

        models: list[ModelInfo] = []
        for entry in raw:
            identifier = entry.get("id") if isinstance(entry, dict) else entry
            if not isinstance(identifier, str) or not identifier:
                continue
            lowered = identifier.lower()
            if any(marker in lowered for marker in self.non_chat_markers):
                continue
            owner = entry.get("owned_by") if isinstance(entry, dict) else None
            models.append(
                ModelInfo(
                    id=identifier,
                    label=identifier,
                    family=owner if isinstance(owner, str) else None,
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def aclose(self) -> None:
        await self._transport.aclose()


class OpenAIProvider(OpenAICompatibleProvider):
    """api.openai.com, plus Whisper for transcription."""

    default_base_url = "https://api.openai.com/v1"
    capabilities = Capabilities(
        audio_transcription=True,
        native_json_mode=True,
        system_instructions=True,
        model_discovery=True,
    )

    #: Audio uploads are minutes long; the shared default is far too tight.
    transcription_timeout_seconds = 300.0

    #: The model for audio at OpenAI's own address when none was named. The
    #: newer transcription models there do not return timed segments, which the
    #: transcript is built from.
    hosted_transcription_model = "whisper-1"

    @staticmethod
    def is_openai(base_url: str | None) -> bool:
        """Whether *base_url* is OpenAI itself, rather than a compatible server."""
        if not (base_url or "").strip():
            return True
        host = urlsplit(base_url.strip()).hostname or ""
        return host == "api.openai.com" or host.endswith(".api.openai.com")

    @property
    def transcription_model(self) -> str:
        """The model to send with the audio.

        The one named for transcription, if there is one. Otherwise ``model``
        is the one that writes the reports, and OpenAI does not transcribe with
        a chat model, so "OpenAI for everything" failed on every upload. A
        compatible server elsewhere is sent ``model`` as it is: it names its
        models its own way, and only the operator knows how.
        """
        if self.config.transcription_model:
            return self.config.transcription_model
        if self.is_openai(self.config.base_url):
            return self.hosted_transcription_model
        return self.model

    async def transcribe_audio(
        self,
        audio_data: bytes,
        mime_type: str,
        *,
        system_prompt: str | None = None,
    ) -> str:
        """Transcribe with Whisper and return diarized segments as JSON.

        Whisper does not diarize. It returns time-aligned segments, and this
        makes a second pass to attribute them to speakers.

        Failures raise. The previous implementation swallowed every exception
        and returned a segment reading ``"[Transcription failed: ...]"``, which
        was then analysed, scored and written to the database as though a real
        conversation had taken place.
        """
        whisper = await self._transport.post_files(
            "/audio/transcriptions",
            files={
                "file": ("audio", audio_data, mime_type),
                # Not a hardcoded "whisper-1": a self-hosted service on the
                # same API names its models differently, and pointing this
                # client at one is the entire reason the transcription backend
                # is configurable. Verified against a local speaches instance:
                # "whisper-1" is remapped to that service's default and fails
                # with "Model 'Systran/faster-whisper-large-v3' is not
                # installed locally", while the configured id transcribes.
                "model": (None, self.transcription_model),
                "response_format": (None, "verbose_json"),
                "timestamp_granularities[]": (None, "segment"),
            },
            # The same rule as Gemini's: never shorter than the configured
            # per-request deadline.
            timeout_seconds=max(self.transcription_timeout_seconds, self.config.timeout_seconds),
        )

        # Deliberately NOT attributed here.
        #
        # Whisper returns no speaker information, so somebody has to infer it
        # from the words — but that is a reasoning task, and this object is the
        # SPEECH backend. Doing it here meant posting /chat/completions to
        # whatever served the audio: fine when that is OpenAI, and a 500 the
        # moment it is a self-hosted speech-only service, which is the entire
        # point of a configurable transcription backend. It also meant asking
        # faster-whisper-small to reason about a conversation.
        #
        # The pipeline owns the attribution pass now, and runs it on the
        # ANALYSIS provider. See CallAnalyzer.transcribe.
        return json.dumps({"segments": self._segments_from_whisper(whisper)})

    @staticmethod
    def _segments_from_whisper(whisper: dict[str, Any]) -> list[dict[str, Any]]:
        """Normalise Whisper's response into our segment shape.

        Every segment starts attributed to ``SPEAKER_00``. The old code numbered
        them ``SPEAKER_00``, ``SPEAKER_01``, ``SPEAKER_02``… by *segment index*,
        which asserted that every consecutive utterance came from a different
        person — nonsense on any real call, and worse than admitting we don't
        know yet.
        """
        raw_segments = whisper.get("segments") or []
        if raw_segments:
            return [
                {
                    "speaker": "SPEAKER_00",
                    "text": (seg.get("text") or "").strip(),
                    "start": float(seg.get("start") or 0.0),
                    "end": float(seg.get("end") or 0.0),
                }
                for seg in raw_segments
            ]

        return [
            {
                "speaker": "SPEAKER_00",
                "text": (whisper.get("text") or "").strip(),
                "start": 0.0,
                "end": float(whisper.get("duration") or 0.0),
            }
        ]


class LMStudioProvider(OpenAICompatibleProvider):
    """LM Studio's local server.

    Ships an OpenAI-compatible endpoint but accepts ``response_format`` without
    reliably honouring it, so JSON is requested in the prompt instead.
    """

    default_base_url = "http://localhost:1234/v1"
    #: LM Studio's own port. Same as above, kept separate from the URL so the
    #: containerised variant is built rather than string-patched.
    port = 1234

    @classmethod
    def base_url_hint(cls) -> str:
        """localhost, unless we are in a container — where it means us.

        The same trap Ollama's default fell into: LM Studio runs on the
        operator's machine, and from inside the API container localhost:1234
        is a port nothing in that namespace listens on.
        """
        from .ollama import _in_container

        host = "host.docker.internal" if _in_container() else "localhost"
        return f"http://{host}:{cls.port}/v1"

    supports_response_format = False
    #: The operator's own machine: as slow the second time as the first.
    retry_timeouts = False
    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=False,
        system_instructions=True,
        model_discovery=True,
    )

    def _build_headers(self) -> dict[str, str]:
        headers = super()._build_headers()
        # LM Studio ignores auth entirely; the placeholder its UI suggests would
        # otherwise be sent as a real bearer token.
        if self.config.api_key in {None, "", "not-needed"}:
            headers.pop("Authorization", None)
        return headers


class CustomProvider(OpenAICompatibleProvider):
    """Any other OpenAI-compatible endpoint, configured entirely by the user."""

    supports_response_format = False
    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=False,
        system_instructions=True,
        # Best effort: the dialect specifies /models, but a minimal
        # implementation may not serve it. Discovery reports the failure
        # rather than the page pretending the endpoint has nothing.
        model_discovery=True,
    )

    @classmethod
    def base_url_hint(cls) -> None:
        """Nothing to suggest, and suggesting anything here is wrong.

        Without this override the class inherits OpenAI's URL, so the settings
        page pre-filled ``https://api.openai.com/v1`` into "Custom endpoint" —
        an address the operator did not choose, for the one provider defined by
        pointing somewhere else. Left empty, the field shows a placeholder and
        the constructor below refuses to build without a real answer.
        """
        return None

    def __init__(self, config: ProviderConfig) -> None:
        if not config.base_url:
            raise ProviderError(
                "A custom provider needs a base URL",
                provider=config.kind.value,
                model=config.model,
            )
        super().__init__(config)
