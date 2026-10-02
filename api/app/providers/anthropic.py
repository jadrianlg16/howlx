"""Anthropic Claude provider.

Close to the OpenAI dialect but different in three ways that matter, which is
why it does not reuse :class:`OpenAICompatibleProvider`:

* the system prompt is a **top-level field**, not a message;
* the conversation **must begin with a user turn**;
* there is no native JSON mode, so JSON is requested in the prompt.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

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

#: Pinned because Anthropic dates its API contract.
ANTHROPIC_API_VERSION = "2023-06-01"

_JSON_INSTRUCTION = "\n\nRespond with valid JSON only, and no surrounding prose."


class ClaudeProvider(AIProvider):
    """Claude via the Messages API."""

    default_base_url = "https://api.anthropic.com/v1"

    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=False,
        system_instructions=True,
        model_discovery=True,
    )

    def __init__(self, config: ProviderConfig) -> None:
        super().__init__(config)
        if not config.api_key:
            raise ProviderError(
                "Claude requires an API key",
                provider=config.kind.value,
                model=config.model,
            )
        self._transport = HttpTransport(
            provider=self.name,
            model=self.model,
            base_url=config.base_url or self.default_base_url,
            headers={
                "x-api-key": config.api_key,
                "anthropic-version": ANTHROPIC_API_VERSION,
                # Set per request by httpx; see openai_compatible._build_headers.
                **config.extra_headers,
            },
            timeout_seconds=config.timeout_seconds,
            max_retries=config.max_retries,
            secret=config.api_key,
        )

    def _payload(
        self,
        messages: list[dict[str, str]],
        *,
        system: str | None,
        temperature: float | None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "max_tokens": self.config.max_tokens,
            "temperature": self._resolved_temperature(temperature),
            "messages": messages,
        }
        if system:
            payload["system"] = system
        return payload

    async def _complete(self, payload: dict[str, Any]) -> str:
        data = await self._transport.post_json("/messages", payload)
        return extract_text(
            data, "content", 0, "text", provider=self.name, model=self.model
        )

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str | None = None,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        if json_mode:
            prompt = f"{prompt}{_JSON_INSTRUCTION}"
        return await self._complete(
            self._payload(
                [{"role": "user", "content": prompt}],
                system=system_prompt,
                temperature=temperature,
            )
        )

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

        system = "\n\n".join(m.content for m in messages if m.role is Role.SYSTEM).strip() or None
        turns = [
            {"role": "assistant" if m.role is Role.ASSISTANT else "user", "content": m.content}
            for m in messages
            if m.role is not Role.SYSTEM
        ]

        if not turns:
            raise ProviderError(
                "generate_chat needs at least one user or assistant turn",
                provider=self.name,
                model=self.model,
            )

        # The Messages API rejects a conversation that opens with an assistant
        # turn. The previous adapter passed the history through untouched, so a
        # chat resumed from a stored assistant greeting 400'd every time.
        if turns[0]["role"] == "assistant":
            logger.debug("Dropping leading assistant turn; Claude requires a user first")
            turns = turns[1:]
            if not turns:
                raise ProviderError(
                    "Conversation contains only assistant turns",
                    provider=self.name,
                    model=self.model,
                )

        return await self._complete(
            self._payload(turns, system=system, temperature=temperature)
        )

    async def list_models(self) -> list[ModelInfo]:
        """``GET /models``, which the Messages API serves alongside completion.

        Anthropic retires model ids on a published schedule, so the three names
        in the registry are a snapshot with an expiry date. Asking the key is
        the only answer that stays right.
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
            if not isinstance(entry, dict):
                continue
            identifier = entry.get("id")
            if not isinstance(identifier, str) or not identifier:
                continue
            models.append(
                ModelInfo(
                    id=identifier,
                    label=str(entry.get("display_name") or identifier),
                    family="anthropic",
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def aclose(self) -> None:
        await self._transport.aclose()
