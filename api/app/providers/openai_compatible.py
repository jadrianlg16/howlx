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
from typing import Any, Sequence

from ._http import HttpTransport, extract_text
from .base import (
    AIProvider,
    Capabilities,
    Message,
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

    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=True,
        system_instructions=True,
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
            data, "choices", 0, "message", "content",
            provider=self.name, model=self.model,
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

    async def aclose(self) -> None:
        await self._transport.aclose()


class OpenAIProvider(OpenAICompatibleProvider):
    """api.openai.com, plus Whisper for transcription."""

    default_base_url = "https://api.openai.com/v1"
    capabilities = Capabilities(
        audio_transcription=True,
        native_json_mode=True,
        system_instructions=True,
    )

    #: Audio uploads are minutes long; the shared default is far too tight.
    transcription_timeout_seconds = 300.0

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
                # The configured model, not a hardcoded "whisper-1".
                #
                # OpenAI's hosted endpoint only has whisper-1, so the literal
                # was invisible there — but any self-hosted service on the same
                # API names its models differently, and pointing this client at
                # one is the entire reason the transcription backend is now
                # configurable. Verified against a local speaches instance:
                # "whisper-1" is remapped to that service's default and fails
                # with "Model 'Systran/faster-whisper-large-v3' is not
                # installed locally", while the configured id transcribes.
                "model": (None, self.model),
                "response_format": (None, "verbose_json"),
                "timestamp_granularities[]": (None, "segment"),
            },
            timeout_seconds=self.transcription_timeout_seconds,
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
    supports_response_format = False
    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=False,
        system_instructions=True,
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
    )

    def __init__(self, config: ProviderConfig) -> None:
        if not config.base_url:
            raise ProviderError(
                "A custom provider needs a base URL",
                provider=config.kind.value,
                model=config.model,
            )
        super().__init__(config)
