"""Ollama provider, using its native API.

Ollama also ships an OpenAI-compatible shim, but the native endpoints expose
things the shim does not — notably ``format: "json"`` for reliable structured
output, and ``options`` for per-request generation settings. Since structured
extraction is most of what this application asks a model to do, the native API
is the better fit.

Needs no API key: it talks to a local runtime.
"""

from __future__ import annotations

import logging
from typing import Any, Sequence

from ._http import HttpTransport, extract_text
from .base import (
    AIProvider,
    Capabilities,
    Message,
    ProviderConfig,
    ProviderError,
)

logger = logging.getLogger(__name__)


class OllamaProvider(AIProvider):
    """A locally hosted model served by Ollama."""

    default_base_url = "http://localhost:11434"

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
            # No Content-Type here either — httpx sets it per request, and a
            # client-level value overrides the multipart type on file uploads.
            headers={**config.extra_headers},
            # Local models on CPU are slow; a shared 60s default times out on
            # anything beyond a trivial prompt.
            timeout_seconds=max(config.timeout_seconds, 120.0),
            max_retries=config.max_retries,
        )

    def _options(self, temperature: float | None) -> dict[str, Any]:
        return {
            "temperature": self._resolved_temperature(temperature),
            "num_predict": self.config.max_tokens,
        }

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str | None = None,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        payload: dict[str, Any] = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,
            "options": self._options(temperature),
        }
        if system_prompt:
            payload["system"] = system_prompt
        if json_mode:
            payload["format"] = "json"

        data = await self._transport.post_json("/api/generate", payload)
        return extract_text(data, "response", provider=self.name, model=self.model)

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

        payload = {
            "model": self.model,
            # Ollama's chat endpoint understands system, user and assistant
            # natively, so the history passes through unchanged.
            "messages": [{"role": m.role.value, "content": m.content} for m in messages],
            "stream": False,
            "options": self._options(temperature),
        }
        data = await self._transport.post_json("/api/chat", payload)
        return extract_text(
            data, "message", "content", provider=self.name, model=self.model
        )

    async def aclose(self) -> None:
        await self._transport.aclose()
