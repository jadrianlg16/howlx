"""Provider-agnostic contract for the language models HOWLX talks to.

Everything above this layer — analysis, chat, RAG — depends only on
:class:`AIProvider` and never on a vendor SDK. That is what makes the runtime
provider switch in the admin settings page safe: swapping the implementation
cannot change the shape of what callers get back.

Design rules for implementations:

* **Never invent data on failure.** Raise :class:`ProviderError`. An earlier
  version of the OpenAI transcription path caught every exception and returned
  a segment whose text was ``"[Transcription failed: ...]"``, which then flowed
  into the report and the database looking exactly like a real transcript.
* **Never block the event loop.** Vendor SDKs that only expose sync calls must
  be wrapped with :func:`run_blocking`.
* **Declare capabilities instead of raising NotImplementedError.** Callers ask
  :attr:`capabilities` up front rather than discovering support by crashing.
"""

from __future__ import annotations

import asyncio
import functools
import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Sequence, TypeVar

logger = logging.getLogger(__name__)

T = TypeVar("T")

#: Ceiling on a single completion. Previously hardcoded as a bare ``4000`` in
#: seven separate call sites, which made the configured value dead config.
DEFAULT_MAX_TOKENS = 4000

#: Transcription needs its own, far larger ceiling.
#:
#: A transcript is not a completion — its length is set by how long the
#: recording is, not by how verbose the model feels. Sharing DEFAULT_MAX_TOKENS
#: with the report and chat prompts capped transcription at roughly 7-10
#: minutes of audio: past that the JSON was cut off mid-array, schema
#: validation failed, and the upload came back as a generic 502 after a long
#: wait. Sized for the models actually in use (Gemini 2.5 Flash allows 64k
#: output) and kept separate so lowering the completion ceiling for cost does
#: not silently shorten the longest call the product can handle.
DEFAULT_TRANSCRIPTION_MAX_TOKENS = 32_000

#: Low by design: every prompt in this app asks for structured extraction, not
#: prose, so determinism matters more than variety.
DEFAULT_TEMPERATURE = 0.1


class ProviderKind(str, Enum):
    """Identifiers accepted by the settings API and the admin UI.

    The string values are part of the persisted configuration and the public
    HTTP surface — renaming one is a breaking change.
    """

    GOOGLE = "google"
    OPENAI = "openai"
    CLAUDE = "claude"
    OLLAMA = "ollama"
    LM_STUDIO = "lm_studio"
    CUSTOM = "custom"


class Role(str, Enum):
    """The three conversation roles, normalised across vendors.

    Each provider maps these onto its own wire format. Getting this wrong is
    silent and expensive: the previous Gemini adapter collapsed every
    non-``user`` role to ``"model"``, so a system prompt arrived as though the
    model had said it itself.
    """

    SYSTEM = "system"
    USER = "user"
    ASSISTANT = "assistant"


@dataclass(frozen=True, slots=True)
class Message:
    """One turn in a conversation."""

    role: Role
    content: str

    @classmethod
    def from_dict(cls, raw: dict[str, str]) -> "Message":
        """Build from the loose ``{"role": ..., "content": ...}`` dicts that
        arrive over HTTP, defaulting unknown roles to ``user``.

        Defaulting rather than raising is deliberate: an unrecognised role is
        far more likely to be a client typo than an attempt to inject a system
        instruction, and treating it as user input is the safe reading.
        """
        raw_role = (raw.get("role") or "").strip().lower()
        try:
            role = Role(raw_role)
        except ValueError:
            logger.debug("Unknown message role %r; treating as user", raw_role)
            role = Role.USER
        return cls(role=role, content=raw.get("content") or "")


@dataclass(frozen=True, slots=True)
class Capabilities:
    """What a provider can actually do.

    Callers branch on these instead of calling a method and handling
    ``NotImplementedError``, so an unsupported feature is a decision rather
    than an exception.
    """

    #: Can turn audio bytes into a transcript.
    audio_transcription: bool = False
    #: Whether that transcription separates speakers FROM THE AUDIO.
    #:
    #: Not the same question as audio_transcription, and the difference is not
    #: cosmetic. Gemini hears the call and attributes turns to the voices in
    #: it. Whisper returns text with no speaker information at all, so the
    #: OpenAI path guesses attribution from the words afterwards — it cannot
    #: tell two people apart when the transcript alone does not, and it has no
    #: confidence signal to say so. Both used to report the same
    #: `audio_transcription: true` to the settings page, which presented them
    #: as interchangeable.
    audio_diarization: bool = False
    #: Honours a request for a JSON-only response at the API level. Providers
    #: without it fall back to asking in the prompt, which is weaker.
    native_json_mode: bool = False
    #: Accepts a dedicated system instruction rather than a prepended user turn.
    system_instructions: bool = True


@dataclass(frozen=True, slots=True)
class ProviderConfig:
    """Everything needed to construct a provider.

    Grouping these into one object keeps the factory signature stable as
    providers gain options, and gives every implementation the same defaults.
    """

    kind: ProviderKind
    model: str
    api_key: str | None = None
    base_url: str | None = None
    temperature: float = DEFAULT_TEMPERATURE
    max_tokens: int = DEFAULT_MAX_TOKENS
    #: Output ceiling for transcription only. See the constant for why it is
    #: not the same number as ``max_tokens``.
    transcription_max_tokens: int = DEFAULT_TRANSCRIPTION_MAX_TOKENS
    #: Per-request ceiling. Transcription overrides this — audio uploads are
    #: minutes long and legitimately slow.
    timeout_seconds: float = 60.0
    #: Retries for transient failures (429, 5xx, connection resets). The
    #: original code had none, so a single rate-limit blip surfaced as a failed
    #: analysis.
    max_retries: int = 2
    extra_headers: dict[str, str] = field(default_factory=dict)


class ProviderError(RuntimeError):
    """A provider call failed.

    Carries enough context to be logged usefully and turned into an HTTP
    response, without leaking the raw vendor payload (which can echo the API
    key back) to the client.
    """

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        model: str | None = None,
        status_code: int | None = None,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.model = model
        self.status_code = status_code
        self.retryable = retryable

    def __str__(self) -> str:
        parts = [f"{self.provider}"]
        if self.model:
            parts.append(self.model)
        if self.status_code is not None:
            parts.append(f"HTTP {self.status_code}")
        return f"[{' / '.join(parts)}] {super().__str__()}"


class UnsupportedCapabilityError(ProviderError):
    """The provider was asked for something it does not support."""


async def run_blocking(func: Callable[..., T], /, *args: Any, **kwargs: Any) -> T:
    """Run a synchronous SDK call on a worker thread.

    Some vendor SDKs (notably ``google.generativeai``) expose only blocking
    methods. Calling them directly inside ``async def`` stalls the whole event
    loop for the duration of the request — with one uvicorn worker, that means
    the entire service stops serving while a single completion is in flight.
    """
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, functools.partial(func, *args, **kwargs))


class AIProvider(ABC):
    """The single interface the rest of the application programs against."""

    #: Overridden by each subclass to declare what it supports.
    capabilities: Capabilities = Capabilities()

    def __init__(self, config: ProviderConfig) -> None:
        self.config = config

    @property
    def name(self) -> str:
        return self.config.kind.value

    @property
    def model(self) -> str:
        return self.config.model

    @abstractmethod
    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str | None = None,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        """Complete a single prompt.

        When ``json_mode`` is set the caller expects parseable JSON. Providers
        with :attr:`Capabilities.native_json_mode` enforce it at the API level;
        the rest append an instruction to the prompt, which is best-effort —
        callers must still validate.
        """

    @abstractmethod
    async def generate_chat(
        self,
        messages: Sequence[Message],
        *,
        temperature: float | None = None,
    ) -> str:
        """Continue a multi-turn conversation.

        Implementations must preserve the full history. The old custom-provider
        adapter forwarded only the last message, silently discarding context,
        and raised ``IndexError`` on an empty list.
        """

    async def transcribe_audio(
        self,
        audio_data: bytes,
        mime_type: str,
        *,
        system_prompt: str | None = None,
    ) -> str:
        """Transcribe audio, returning a JSON string of diarized segments.

        Only providers declaring :attr:`Capabilities.audio_transcription`
        override this.
        """
        raise UnsupportedCapabilityError(
            "This provider cannot transcribe audio",
            provider=self.name,
            model=self.model,
        )

    async def health_check(self) -> str:
        """Round-trip the smallest possible prompt, to prove credentials work.

        Used by the admin settings page's "Test connection" button. Note this
        spends real quota, so it must never be wired into a container
        healthcheck.
        """
        return await self.generate_text("Reply with the single word: OK", temperature=0.0)

    async def aclose(self) -> None:
        """Release any long-lived resources (HTTP pools, sessions)."""

    def _resolved_temperature(self, override: float | None) -> float:
        return self.config.temperature if override is None else override

    def __repr__(self) -> str:
        return f"<{type(self).__name__} model={self.model!r}>"
