"""Runtime configuration.

Two distinct kinds of settings live here.

:class:`Environment` is fixed at process start — credentials, database
coordinates, the admin token. It comes from the environment and never changes
while the service runs.

:class:`RuntimeSettings` is what the admin page edits: which provider, which
model, temperature. It is mutable, shared, and deliberately *not* persisted —
restarting the service returns it to the environment defaults, which is the
behaviour the original had and which the settings UI is written around.

The mutable state is wrapped in :class:`SettingsStore` rather than left as a
module-level global. The old code mutated a bare module variable from a request
handler, so a settings change could land halfway through an in-flight analysis
and a single upload could be transcribed by one provider and analysed by
another.
"""

from __future__ import annotations

import logging
import os
from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .providers import (
    DEFAULT_MAX_TOKENS,
    DEFAULT_TEMPERATURE,
    ProviderConfig,
    ProviderError,
    ProviderKind,
    get_spec,
)

logger = logging.getLogger(__name__)


class TranscriptionEngine(str, Enum):
    """Where transcription comes from.

    Only ``ai_provider`` is implemented. ``whisperx`` is kept because it is part
    of the persisted settings shape the UI sends back, and rejecting it would
    break saving; selecting it returns a clear 501.
    """

    ai_provider = "ai_provider"
    whisperx = "whisperx"


class RuntimeSettings(BaseModel):
    """The live, user-editable model configuration.

    Field names are the public API of ``GET``/``POST /settings`` and are read
    directly by ``AIProviderSettings.tsx`` — renaming one breaks the admin page.
    """

    model_config = ConfigDict(extra="ignore")

    transcription_engine: TranscriptionEngine = TranscriptionEngine.ai_provider

    #: Model id. Meaningful only alongside `ai_provider` — a Gemini model name
    #: sent to OpenAI is a 404, which is why switching provider in the UI should
    #: also reset this to the new provider's default.
    llm_model: str = "gemini-flash-latest"

    ai_provider: str = ProviderKind.GOOGLE.value
    api_key: str = ""
    base_url: str | None = None
    temperature: float = Field(default=DEFAULT_TEMPERATURE, ge=0.0, le=2.0)
    max_tokens: int = Field(default=DEFAULT_MAX_TOKENS, gt=0, le=32_000)

    @field_validator("ai_provider")
    @classmethod
    def _known_provider(cls, value: str) -> str:
        # Re-raised as ValueError on purpose: Pydantic only turns ValueError and
        # AssertionError into validation errors. A ProviderError (a RuntimeError)
        # escapes the validator and surfaces as a 500, when an unrecognised
        # provider name is plainly a 422.
        try:
            get_spec(value)
        except ProviderError as exc:
            raise ValueError(str(exc)) from exc
        return value

    def to_provider_config(self, *, fallback_api_key: str = "") -> ProviderConfig:
        """Build the immutable config a provider is constructed from.

        ``fallback_api_key`` lets the environment supply GEMINI_API_KEY without
        the operator having to paste it into the admin form as well.
        """
        return ProviderConfig(
            kind=ProviderKind(self.ai_provider),
            model=self.llm_model,
            api_key=self.api_key or fallback_api_key or None,
            base_url=self.base_url,
            temperature=self.temperature,
            max_tokens=self.max_tokens,
        )

    def masked(self) -> "RuntimeSettings":
        """A copy safe to return over HTTP.

        ``GET /settings`` used to return the API key in full, unauthenticated.
        Anyone who could reach the service could read the credential straight
        out of the response.
        """
        if not self.api_key:
            return self
        tail = self.api_key[-4:] if len(self.api_key) > 4 else ""
        # ASCII, not a bullet: the masked value round-trips through the admin
        # form and non-UTF-8 clients mangled the multi-byte character.
        return self.model_copy(update={"api_key": f"{'*' * 8}{tail}"})


class Environment:
    """Process-level configuration, read once at import."""

    def __init__(self) -> None:
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.openai_api_key = os.getenv("OPENAI_API_KEY", "").strip()

        #: When set, mutating settings requires this bearer token. When unset,
        #: the endpoints stay open — the service is not published to the host,
        #: only reachable through the web app's /backend/* rewrite — but a
        #: warning is logged at startup so the exposure is never a surprise.
        self.admin_token = os.getenv("HOWLX_ADMIN_TOKEN", "").strip()

        self.log_level = os.getenv("LOG_LEVEL", "INFO").upper()

    def default_api_key_for(self, provider: str) -> str:
        """The environment-supplied key for a provider, if there is one."""
        return {
            ProviderKind.GOOGLE.value: self.gemini_api_key,
            ProviderKind.OPENAI.value: self.openai_api_key,
        }.get(provider, "")


class SettingsStore:
    """Holds the live :class:`RuntimeSettings` behind an explicit accessor."""

    def __init__(self, environment: Environment) -> None:
        self._environment = environment
        self._settings = RuntimeSettings(api_key=environment.gemini_api_key)

    @property
    def current(self) -> RuntimeSettings:
        return self._settings

    def replace(self, settings: RuntimeSettings) -> RuntimeSettings:
        """Swap in a new configuration.

        Replaces the object wholesale rather than mutating fields, so a request
        that already holds a reference keeps a consistent view for its lifetime.
        """
        previous = self._settings
        self._settings = settings
        if previous.ai_provider != settings.ai_provider or previous.llm_model != settings.llm_model:
            logger.info(
                "AI configuration changed: %s/%s -> %s/%s",
                previous.ai_provider, previous.llm_model,
                settings.ai_provider, settings.llm_model,
            )
        return self._settings

    def provider_config(self) -> ProviderConfig:
        return self._settings.to_provider_config(
            fallback_api_key=self._environment.default_api_key_for(self._settings.ai_provider)
        )


environment = Environment()
settings_store = SettingsStore(environment)
