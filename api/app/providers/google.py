"""Google Gemini provider.

The default backend for HOWLX, and the only one that both transcribes audio and
generates the analysis, so the whole pipeline can run on a single free API key.

Three properties of the ``google.generativeai`` SDK shape this adapter:

* **It is synchronous.** Every call is wrapped in :func:`run_blocking` so a
  completion doesn't stall the event loop. With one uvicorn worker — which is
  required, because request state is process-local — a blocking call means the
  service stops answering entirely while a model is thinking.
* **Credentials are process-global.** ``genai.configure()`` mutates module
  state rather than returning a client, so a second provider with a different
  key would silently hijack the first. Every call re-asserts the key under a
  lock; see :meth:`_configured`.
* **It does not go through** :class:`~app.providers._http.HttpTransport`, so it
  gets none of that layer's retry behaviour for free. :func:`_with_retries`
  supplies it — see below for why that matters more here than anywhere else.
"""

from __future__ import annotations

import asyncio
import logging
import random
import re
from collections.abc import Awaitable, Callable, Sequence
from typing import Any, TypeVar

import google.generativeai as genai
from google.generativeai import GenerationConfig

from .base import (
    AIProvider,
    Capabilities,
    Message,
    ModelInfo,
    ProviderConfig,
    ProviderError,
    Role,
    run_blocking,
)

logger = logging.getLogger(__name__)

T = TypeVar("T")

#: Serialises the global ``genai.configure()`` against concurrent requests.
_CONFIGURE_LOCK = asyncio.Lock()

#: Transient upstream conditions. Matched on the numeric status in the message
#: because the SDK raises google.api_core exceptions whose classes we would
#: otherwise have to import and pin — 429 rate limit, 500/503 backend blips,
#: 504 deadline (which a long audio upload hits legitimately).
_RETRYABLE_STATUS = (429, 500, 502, 503, 504)

#: Gemini tells you exactly how long to wait: the error carries
#: "Please retry in 31.5s". Honouring it beats guessing — a blind exponential
#: backoff either gives up too early or sleeps far longer than needed.
_RETRY_HINT = re.compile(r"retry in ([0-9]+(?:\.[0-9]+)?)s", re.IGNORECASE)

#: Deadline for listing models, which backs a button someone is waiting on.
#: The same as the REST providers' discovery requests.
_DISCOVERY_TIMEOUT = 20.0

#: Never sleep longer than this for a single attempt, however large the hint.
#: A free-tier daily quota reports a delay measured in hours; waiting is not a
#: recovery, it is a hang.
_MAX_BACKOFF_SECONDS = 60.0


def _status_of(exc: Exception) -> int | None:
    """Best-effort HTTP status for an SDK exception."""
    for attribute in ("code", "status_code"):
        value = getattr(exc, attribute, None)
        if isinstance(value, int):
            return value
    match = re.search(r"(?<![0-9])([45][0-9]{2})(?![0-9])", str(exc))
    return int(match.group(1)) if match else None


def _retry_delay(exc: Exception, attempt: int) -> float:
    """How long to wait: the server's own hint, else exponential backoff."""
    hint = _RETRY_HINT.search(str(exc))
    if hint:
        # +1s of slack: retrying at exactly the boundary tends to race the
        # server's own quota window and fail again.
        return min(float(hint.group(1)) + 1.0, _MAX_BACKOFF_SECONDS)
    return min((2**attempt) + random.uniform(0, 0.5), _MAX_BACKOFF_SECONDS)


async def _with_retries[T](
    operation: Callable[[], Awaitable[T]],
    *,
    attempts: int,
    what: str,
) -> T:
    """Run *operation*, retrying transient failures.

    The REST providers get this from HttpTransport. Gemini talks through its
    own SDK and so had none — which mattered because it is the default
    provider, and one upload spends three calls (transcribe, relabel speakers,
    report). On a free key that is enough to trip the per-minute quota mid-way
    through a single upload, failing an analysis that would have succeeded a
    few seconds later.
    """
    last: Exception | None = None

    for attempt in range(attempts + 1):
        try:
            return await operation()
        except Exception as exc:
            status = _status_of(exc)
            if status not in _RETRYABLE_STATUS or attempt == attempts:
                raise
            last = exc
            delay = _retry_delay(exc, attempt)
            logger.warning(
                "Gemini %s failed with %s; retrying in %.1fs (attempt %d/%d)",
                what,
                status,
                delay,
                attempt + 1,
                attempts,
            )
            await asyncio.sleep(delay)

    raise last  # unreachable; the loop either returns or raises


class GoogleProvider(AIProvider):
    """Gemini via ``google.generativeai``."""

    capabilities = Capabilities(
        audio_transcription=True,
        audio_diarization=True,
        native_json_mode=True,
        system_instructions=True,
        model_discovery=True,
    )

    #: Audio uploads are minutes long and legitimately slow.
    transcription_timeout_seconds = 300.0

    def __init__(self, config: ProviderConfig) -> None:
        super().__init__(config)
        if not config.api_key:
            raise ProviderError(
                "Gemini requires an API key — set GEMINI_API_KEY",
                provider=config.kind.value,
                model=config.model,
            )

    # -- SDK plumbing --------------------------------------------------------

    async def _configured(self) -> None:
        """Point the SDK's global state at *this* provider's key.

        Cheap, and the only way to stay correct if the process ever holds more
        than one Gemini provider — which happens the moment someone hits
        "Test connection" with a different key while a request is in flight.
        """
        async with _CONFIGURE_LOCK:
            genai.configure(api_key=self.config.api_key)

    def _model_for(
        self,
        *,
        system_prompt: str | None,
        json_mode: bool,
        temperature: float,
        max_output_tokens: int | None = None,
    ) -> genai.GenerativeModel:
        """Build a model handle carrying this call's configuration.

        Constructed per call rather than cached on the instance: the previous
        adapter built one model in ``__init__`` with no generation config, then
        used it for chat — so ``temperature`` was accepted as a parameter and
        then quietly ignored on every chat request.
        """
        return genai.GenerativeModel(
            self.model,
            system_instruction=system_prompt or None,
            generation_config=GenerationConfig(
                temperature=temperature,
                max_output_tokens=max_output_tokens or self.config.max_tokens,
                response_mime_type="application/json" if json_mode else "text/plain",
            ),
        )

    def _request_options(self, timeout_seconds: float | None = None) -> dict[str, float]:
        """Per-call options for ``generate_content``: a deadline.

        Without one the SDK applies its own default of 600 seconds, so a
        request the backend never answers held a worker thread, and the
        caller, for ten minutes. A timeout surfaces as a 504, which
        :func:`_with_retries` treats as transient.
        """
        return {"timeout": timeout_seconds or self.config.timeout_seconds}

    def _finish_reason(self, response: Any) -> str | None:
        """Name of the first candidate's finish reason, if the SDK exposes one."""
        candidates = getattr(response, "candidates", None) or []
        if not candidates:
            return None
        reason = getattr(candidates[0], "finish_reason", None)
        if reason is None:
            return None
        return getattr(reason, "name", None) or str(reason)

    def _text_of(self, response: Any) -> str:
        """Read the text out of a response, explaining refusals properly.

        ``response.text`` raises a bare ``ValueError`` when the model returns no
        candidate — most often a safety block. Surfacing that as "unexpected
        error" sent people hunting for bugs that weren't there.
        """
        # A response truncated at the output ceiling still has `.text`, so it
        # sails past this method and dies later as an unhelpful JSON/schema
        # error. For transcription that is the single most likely failure on a
        # long recording, and the cause is worth naming.
        if (self._finish_reason(response) or "").upper().endswith("MAX_TOKENS"):
            raise ProviderError(
                "the model hit its output limit and the response was truncated "
                "— the recording is likely too long for one pass",
                provider=self.name,
                model=self.model,
            )

        try:
            return response.text or ""
        except ValueError as exc:
            feedback = getattr(response, "prompt_feedback", None)
            reason = getattr(feedback, "block_reason", None)
            detail = f"; blocked as {reason}" if reason else ""
            raise ProviderError(
                f"Gemini returned no content{detail}",
                provider=self.name,
                model=self.model,
            ) from exc

    # -- interface -----------------------------------------------------------

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str | None = None,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        await self._configured()
        model = self._model_for(
            system_prompt=system_prompt,
            json_mode=json_mode,
            temperature=self._resolved_temperature(temperature),
        )
        try:
            response = await _with_retries(
                lambda: run_blocking(
                    model.generate_content, prompt, request_options=self._request_options()
                ),
                attempts=self.config.max_retries,
                what="text generation",
            )
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(
                f"Text generation failed: {exc}", provider=self.name, model=self.model
            ) from exc
        return self._text_of(response)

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

        # Gemini takes the system prompt out of band, as `system_instruction`.
        # The previous adapter mapped every non-user role to "model", so system
        # prompts arrived as though Gemini had produced them itself — the model
        # was reading its own instructions as prior output rather than as
        # direction, which is exactly as unreliable as it sounds.
        system_prompt = (
            "\n\n".join(m.content for m in messages if m.role is Role.SYSTEM).strip() or None
        )

        history = [
            {"role": "model" if m.role is Role.ASSISTANT else "user", "parts": [m.content]}
            for m in messages
            if m.role is not Role.SYSTEM
        ]
        if not history:
            raise ProviderError(
                "generate_chat needs at least one user or assistant turn",
                provider=self.name,
                model=self.model,
            )

        await self._configured()
        model = self._model_for(
            system_prompt=system_prompt,
            json_mode=False,
            temperature=self._resolved_temperature(temperature),
        )
        try:
            response = await _with_retries(
                lambda: run_blocking(
                    model.generate_content, history, request_options=self._request_options()
                ),
                attempts=self.config.max_retries,
                what="chat generation",
            )
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(
                f"Chat generation failed: {exc}", provider=self.name, model=self.model
            ) from exc
        return self._text_of(response)

    async def list_models(self) -> list[ModelInfo]:
        """Which Gemini models this key can actually call.

        Worth asking rather than listing. This project shipped pinned to
        ``gemini-1.5-flash``; both that and ``gemini-2.0-flash`` now answer
        404 "no longer available", and the settings page went on offering them
        for months because the list lived in the source. The curated names in
        the registry remain as an offline fallback, but the key itself is the
        authority on what it can reach today.
        """
        await self._configured()
        try:
            # genai.list_models is a generator: calling it fetches nothing, and
            # the pages arrive while it is iterated. So the iteration is what
            # has to happen on the worker thread, or the requests run on the
            # event loop and stall the whole service until Google answers.
            entries = await run_blocking(
                lambda: list(
                    genai.list_models(request_options=self._request_options(_DISCOVERY_TIMEOUT))
                )
            )
        except Exception as exc:
            raise ProviderError(
                f"Could not list models: {exc}", provider=self.name, model=self.model
            ) from exc

        models: list[ModelInfo] = []
        for entry in entries:
            methods = set(getattr(entry, "supported_generation_methods", ()) or ())
            # Embedding and token-counting endpoints share the listing. Only
            # models that can generate content can write a report.
            if "generateContent" not in methods:
                continue
            # The API returns "models/gemini-2.5-flash"; the config field and
            # every call site use the bare id.
            identifier = str(getattr(entry, "name", "")).removeprefix("models/")
            if not identifier:
                continue
            limit = getattr(entry, "input_token_limit", None)
            models.append(
                ModelInfo(
                    id=identifier,
                    label=str(getattr(entry, "display_name", "") or identifier),
                    family="google",
                    context_length=limit if isinstance(limit, int) else None,
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def transcribe_audio(
        self,
        audio_data: bytes,
        mime_type: str,
        *,
        system_prompt: str | None = None,
    ) -> str:
        """Transcribe and diarize in a single pass.

        Gemini is multimodal, so unlike the Whisper path this returns speaker
        attribution directly rather than needing a second labelling call.
        """
        await self._configured()
        model = self._model_for(
            system_prompt=system_prompt,
            json_mode=True,
            temperature=0.0,  # transcription is extraction, never invention
            # A transcript's length comes from the recording, not the prompt.
            max_output_tokens=self.config.transcription_max_tokens,
        )
        parts = [
            "Transcribe this audio to JSON.",
            {"inline_data": {"mime_type": mime_type, "data": audio_data}},
        ]
        try:
            response = await _with_retries(
                lambda: run_blocking(
                    model.generate_content,
                    parts,
                    request_options=self._request_options(
                        max(self.transcription_timeout_seconds, self.config.timeout_seconds)
                    ),
                ),
                attempts=self.config.max_retries,
                what="audio transcription",
            )
        except ProviderError:
            raise
        except Exception as exc:
            # Raises rather than returning placeholder text. A fabricated
            # transcript is indistinguishable downstream from a real one.
            raise ProviderError(
                f"Audio transcription failed: {exc}",
                provider=self.name,
                model=self.model,
            ) from exc
        return self._text_of(response)
