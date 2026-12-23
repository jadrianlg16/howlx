"""Ollama provider, using its native API.

Ollama also ships an OpenAI-compatible shim, but the native endpoints expose
things the shim does not — notably ``format: "json"`` for reliable structured
output, ``options`` for per-request generation settings, and ``/api/tags`` for
asking the host what it actually has pulled. Since structured extraction is
most of what this application asks a model to do, the native API is the better
fit.

Needs no API key: it talks to a local runtime.
"""

from __future__ import annotations

import logging
import os
from collections.abc import Sequence
from pathlib import Path
from typing import Any, ClassVar

from .. import prompt_budget
from ._http import HttpTransport, extract_text
from .base import (
    AIProvider,
    Capabilities,
    Message,
    ModelInfo,
    ProviderConfig,
    ProviderError,
)

logger = logging.getLogger(__name__)

#: Port Ollama serves on. Not configurable here — it is part of the URL the
#: operator supplies when it differs.
DEFAULT_PORT = 11434


def _in_container() -> bool:
    """Whether this process is running inside a container.

    Docker creates ``/.dockerenv``; other runtimes show the container manager
    in cgroup paths. Checked rather than assumed because the answer decides
    what ``localhost`` means, and getting it wrong produces a connection
    refused that looks like "Ollama is not running" when Ollama is running
    fine — on the host, one network namespace away.
    """
    if Path("/.dockerenv").exists():
        return True
    try:
        return "docker" in Path("/proc/self/cgroup").read_text()
    except OSError:
        return False


def resolve_default_base_url() -> str:
    """Where to look for Ollama when the operator has not said.

    Three answers, in order:

    1. ``OLLAMA_BASE_URL``, for an Ollama that is neither on this host nor
       reachable at the conventional name — another machine on the LAN, say.
    2. ``host.docker.internal`` when containerised. Inside the API container
       ``localhost`` is the container, so the previous default could not have
       worked under ``docker compose`` at all: the field was blank and the
       fallback pointed at a port nothing in that namespace listens on.
    3. ``localhost`` when running directly on the machine.

    Deliberately no hardcoded host address: 2 and 3 are both conventional
    names, so the same image runs unmodified on any machine.
    """
    configured = os.getenv("OLLAMA_BASE_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    host = "host.docker.internal" if _in_container() else "localhost"
    return f"http://{host}:{DEFAULT_PORT}"


class OllamaProvider(AIProvider):
    """A locally hosted model served by Ollama."""

    capabilities = Capabilities(
        audio_transcription=False,
        native_json_mode=True,
        system_instructions=True,
        model_discovery=True,
    )

    @classmethod
    def base_url_hint(cls) -> str:
        return resolve_default_base_url()

    def __init__(self, config: ProviderConfig) -> None:
        super().__init__(config)
        self._transport = HttpTransport(
            provider=self.name,
            model=self.model,
            base_url=config.base_url or self.base_url_hint(),
            # No Content-Type here either — httpx sets it per request, and a
            # client-level value overrides the multipart type on file uploads.
            headers={**config.extra_headers},
            # Local models on CPU are slow; a shared 60s default times out on
            # anything beyond a trivial prompt.
            timeout_seconds=max(config.timeout_seconds, 120.0),
            max_retries=config.max_retries,
            # The same prompt on the same hardware takes the same time again.
            retry_timeouts=False,
        )

    #: Learned characters-per-token, per model, shared across instances.
    #:
    #: Providers are built per request, so an instance attribute would throw
    #: away every calibration the moment the request ended. Keyed by model
    #: because tokenisers differ: the same Spanish transcript is a different
    #: number of tokens to Gemma and to Qwen.
    _chars_per_token: ClassVar[dict[str, float]] = {}

    def _ratio(self) -> float:
        return self._chars_per_token.get(self.model, prompt_budget.DEFAULT_CHARS_PER_TOKEN)

    @property
    def chars_per_token(self) -> float:
        """The learned ratio, when it is denser than the starting guess.

        Attributing speakers comes first and is mostly JSON, which this model
        may turn into far more tokens than prose. Splitting the same call with
        the guess then produced parts that :meth:`_plan_window`, which had
        learned better, refused.

        Only ever downwards. A ratio learned from English prose is too
        optimistic for the next call in Spanish, and a part cut with it would
        run past the window.
        """
        return min(self._ratio(), prompt_budget.DEFAULT_CHARS_PER_TOKEN)

    def _plan_window(self, *parts: str) -> int | None:
        """The ``num_ctx`` to ask for, derived from what is being sent.

        Not the operator's setting. That is a *ceiling* — the largest window
        their hardware can serve without pushing the model into system RAM —
        and sending it on every request means a two-line prompt allocates a
        32k KV cache it will never touch, at roughly half the throughput
        (measured: 42.8 tok/s at 4096 against 22.9 at 32768, same prompt, same
        model, on an 8GB card).

        Returns ``None`` when there is nothing to derive from, which leaves
        Ollama on its own default rather than a number invented here.
        """
        prompt_tokens = sum(
            prompt_budget.estimate_tokens(part, chars_per_token=self._ratio())
            for part in parts
            if part
        )
        if not prompt_tokens:
            return None

        try:
            return prompt_budget.plan_context_window(
                prompt_tokens,
                self.config.max_tokens,
                ceiling=self.config.context_window,
            )
        except prompt_budget.ContextTooSmall as exc:
            # Deliberately fatal rather than clamped.
            #
            # Clamping is what a runtime does on its own: it accepts the
            # prompt, silently drops the front of it, and answers from what is
            # left. The report then describes the last few minutes of a call in
            # the confident register of a summary of all of it. Callers that
            # can split their input catch this and do so; the rest get an error
            # they can act on.
            raise ProviderError(
                f"This prompt does not fit the configured context window ({exc}). "
                "Raise the context window in AI settings, or choose a model with "
                "a larger one.",
                provider=self.name,
                model=self.model,
            ) from exc

    def _options(self, temperature: float | None, *parts: str) -> dict[str, Any]:
        options: dict[str, Any] = {
            "temperature": self._resolved_temperature(temperature),
            "num_predict": self.config.max_tokens,
        }
        window = self._plan_window(*parts)
        if window:
            options["num_ctx"] = window
        return options

    def _learn(self, data: dict[str, Any], sent: str) -> None:
        """Correct the token estimate from what the runtime actually counted.

        ``prompt_eval_count`` is the true token count of the prompt just
        processed, returned for free on every response. Folding it back means
        the estimate converges on this model and this operator's language
        instead of staying at a worst-case guess chosen for safety.
        """
        actual = data.get("prompt_eval_count")
        if not isinstance(actual, int) or actual <= 0:
            return
        self._chars_per_token[self.model] = prompt_budget.calibrate(
            self._ratio(), characters=len(sent), actual_tokens=actual
        )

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
            "options": self._options(temperature, prompt, system_prompt or ""),
        }
        if system_prompt:
            payload["system"] = system_prompt
        if json_mode:
            payload["format"] = "json"

        data = await self._transport.post_json("/api/generate", payload)
        self._learn(data, prompt + (system_prompt or ""))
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

        conversation = "".join(m.content for m in messages)
        payload = {
            "model": self.model,
            # Ollama's chat endpoint understands system, user and assistant
            # natively, so the history passes through unchanged.
            "messages": [{"role": m.role.value, "content": m.content} for m in messages],
            "stream": False,
            "options": self._options(temperature, conversation),
        }
        data = await self._transport.post_json("/api/chat", payload)
        self._learn(data, conversation)
        return extract_text(data, "message", "content", provider=self.name, model=self.model)

    async def list_models(self) -> list[ModelInfo]:
        """Everything pulled on the host, as ``ollama list`` would show it.

        ``/api/tags`` returns the tagged name — ``gemma3:27b``, not ``gemma3``
        — which is the string the API needs, and the reason a curated list can
        never substitute for this call: an untagged name resolves to
        ``:latest``, which is usually not what the operator pulled.
        """
        data = await self._transport.get_json("/api/tags", timeout_seconds=10.0)
        raw = data.get("models")
        if not isinstance(raw, list):
            raise ProviderError(
                "Unexpected /api/tags response: no 'models' array",
                provider=self.name,
                model=self.model,
            )

        models: list[ModelInfo] = []
        for entry in raw:
            if not isinstance(entry, dict):
                continue
            name = entry.get("name") or entry.get("model")
            if not name:
                continue
            details = entry.get("details") if isinstance(entry.get("details"), dict) else {}
            caps = entry.get("capabilities")
            models.append(
                ModelInfo(
                    id=str(name),
                    label=str(name),
                    size_bytes=entry.get("size") if isinstance(entry.get("size"), int) else None,
                    parameter_size=details.get("parameter_size"),
                    quantization=details.get("quantization_level"),
                    family=details.get("family"),
                    context_length=(
                        details.get("context_length")
                        if isinstance(details.get("context_length"), int)
                        else None
                    ),
                    capabilities=tuple(str(c) for c in caps) if isinstance(caps, list) else (),
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def aclose(self) -> None:
        await self._transport.aclose()
