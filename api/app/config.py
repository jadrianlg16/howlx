"""Runtime configuration.

Two distinct kinds of settings live here.

:class:`Environment` is fixed at process start — credentials, database
coordinates, the admin token. It comes from the environment and never changes
while the service runs.

:class:`RuntimeSettings` is what the admin page edits: which provider, which
model, temperature, where a local runtime lives. It is mutable, shared, and
**persisted** to the ``ai_settings`` table.

It used to be memory-only, on the stated grounds that the environment is the
source of truth. That reasoning fits a deployment configured entirely by
environment variables and not the settings page, whose whole purpose is to
express things the environment does not carry — a base URL for a local Ollama,
a model name only that host has. Measured: configure Ollama, save,
``docker restart`` the API, and the service came back on Gemini with a null
base URL, silently. The environment still supplies the defaults for a first
start and still supplies API keys; the stored row now wins over them once an
operator has saved anything. Keys are kept per provider and endpoint, never
shared between them: see :mod:`app.credentials`.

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

from . import credentials
from .credentials import KEY_SENTINELS, KeyRing, Slot, mask, slot_for
from .providers import (
    DEFAULT_MAX_TOKENS,
    DEFAULT_TEMPERATURE,
    DEFAULT_TIMEOUT_SECONDS,
    ProviderConfig,
    ProviderError,
    ProviderKind,
    get_spec,
)
from .storage import ai_settings
from .storage.encryption import SecretBox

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

    ``api_key`` and ``transcription_api_key`` are only what crosses the wire:
    what the form submitted, or, in the live settings, the key resolved for the
    selected backend. They are never stored as such; the keys themselves live
    in a :class:`~app.credentials.KeyRing`, one per provider and endpoint.
    """

    model_config = ConfigDict(extra="ignore")

    transcription_engine: TranscriptionEngine = TranscriptionEngine.ai_provider

    #: Model id. Meaningful only alongside `ai_provider` — a Gemini model name
    #: sent to OpenAI is a 404, which is why switching provider in the UI should
    #: also reset this to the new provider's default.
    llm_model: str = "gemini-2.5-flash"

    ai_provider: str = ProviderKind.GOOGLE.value
    api_key: str = ""
    base_url: str | None = None
    temperature: float = Field(default=DEFAULT_TEMPERATURE, ge=0.0, le=2.0)
    max_tokens: int = Field(default=DEFAULT_MAX_TOKENS, gt=0, le=32_000)

    #: Ceiling on the input context window for local runtimes, in tokens.
    #: 0/None = no ceiling.
    #:
    #: Ollama-only, and the most consequential setting on the page for anyone
    #: running local models. Ollama truncates the prompt to its context window
    #: **without an error**, so a window that is too small writes the report
    #: from the tail of a long call. A ceiling is not a window: each request
    #: asks for the smallest window that holds it (a KV cache is allocated for
    #: the window declared, so a large fixed one slows every call), the ceiling
    #: caps that to what the hardware can hold, and a call that does not fit
    #: under it is read in parts instead of cut. With no ceiling nothing is
    #: capped and nothing is split. Asking for more than the loaded model
    #: supports is clamped by the runtime, which the settings page warns about.
    context_window: int | None = Field(default=None, ge=0, le=1_048_576)

    # -- transcription backend ------------------------------------------------
    #
    # Transcription and analysis used to be welded to one provider, so the only
    # expressible configurations were "everything on Gemini" or "everything on
    # OpenAI". The two jobs have nothing in common: one turns audio into text
    # and wants a speech model, the other reasons over that text and wants a
    # good LLM. Splitting them makes "local Whisper for the audio, Gemini for
    # the report" a setting rather than a rewrite — and any OpenAI-compatible
    # speech endpoint, including a self-hosted one, is reachable by pointing
    # `transcription_base_url` at it.
    #
    # Empty/None means "use the analysis provider", which is what every
    # existing deployment already does, so this defaults to no change at all.

    #: Provider id for transcription only. None = share the analysis provider.
    transcription_provider: str | None = None
    transcription_model: str | None = None
    transcription_api_key: str = ""
    transcription_base_url: str | None = None

    @field_validator("transcription_provider")
    @classmethod
    def _known_transcription_provider(cls, value: str | None) -> str | None:
        if value in (None, ""):
            return None
        try:
            get_spec(value)
        except ProviderError as exc:
            raise ValueError(str(exc)) from exc
        return value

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

    def to_provider_config(
        self,
        *,
        fallback_api_key: str = "",
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> ProviderConfig:
        """Build the immutable config a provider is constructed from.

        ``fallback_api_key`` lets the environment supply GEMINI_API_KEY without
        the operator having to paste it into the admin form as well.
        """
        return ProviderConfig(
            kind=ProviderKind(self.ai_provider),
            model=self.llm_model,
            api_key=self.effective_api_key or fallback_api_key or None,
            base_url=self.base_url,
            temperature=self.temperature,
            max_tokens=self.max_tokens,
            context_window=self.context_window or None,
            timeout_seconds=timeout_seconds,
        )

    @property
    def effective_api_key(self) -> str:
        """The stored key, with the no-key sentinels read as no key."""
        if self.api_key.strip().lower() in KEY_SENTINELS:
            return ""
        return self.api_key

    @property
    def uses_separate_transcription_provider(self) -> bool:
        return bool(self.transcription_provider)

    def to_transcription_config(
        self,
        *,
        fallback_api_key: str = "",
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> ProviderConfig:
        """The config for the transcription backend.

        Returns the analysis config unchanged when no separate backend is
        configured, so one provider serving both stays the default.
        """
        if not self.transcription_provider:
            return self.to_provider_config(
                fallback_api_key=fallback_api_key, timeout_seconds=timeout_seconds
            )

        return ProviderConfig(
            kind=ProviderKind(self.transcription_provider),
            model=self._transcription_fallback_model(),
            transcription_model=(self.transcription_model or "").strip() or None,
            # A local service usually needs no key, but OpenAI-compatible
            # clients still send an Authorization header, so an empty string is
            # not the same as "no key configured".
            api_key=self.transcription_api_key or fallback_api_key or None,
            base_url=self.transcription_base_url,
            temperature=0.0,
            max_tokens=self.max_tokens,
            timeout_seconds=timeout_seconds,
        )

    def _transcription_fallback_model(self) -> str:
        """The model the transcription backend is built with.

        The one named for it, or else one that backend knows. The analysis
        model is that only when the same provider does both: with the field
        left blank, "OpenAI for the reports, Gemini for the audio" asked Gemini
        for a GPT model. For audio, OpenAI's own endpoint picks its speech
        model by itself; see ``OpenAIProvider.transcription_model``.
        """
        named = (self.transcription_model or "").strip()
        if named or self.transcription_provider in (None, self.ai_provider):
            return named or self.llm_model
        return get_spec(self.transcription_provider).default_model or self.llm_model

    def masked(self) -> RuntimeSettings:
        """A copy safe to return over HTTP.

        ``GET /settings`` used to return the API key in full, unauthenticated.
        Anyone who could reach the service could read the credential straight
        out of the response.
        """

        updates: dict[str, str] = {}
        if self.api_key:
            updates["api_key"] = mask(self.api_key)
        # The transcription key is a credential too; leaking it because it was
        # added after the masking was written is precisely the kind of gap this
        # method exists to close.
        if self.transcription_api_key:
            updates["transcription_api_key"] = mask(self.transcription_api_key)

        return self.model_copy(update=updates) if updates else self


def _positive_float(name: str, default: float) -> float:
    """Read a positive number from the environment, or fall back with a warning.

    A typo in an optional tuning variable should not stop the service starting.
    """
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        value = 0.0
    if value <= 0:
        logger.warning("%s=%r is not a positive number; using %s", name, raw, default)
        return default
    return value


class Environment:
    """Process-level configuration, read once at import."""

    def __init__(self) -> None:
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.openai_api_key = os.getenv("OPENAI_API_KEY", "").strip()

        #: When set, the endpoints that change the AI settings or the scoring
        #: rubric require this bearer token. When unset they stay open — the
        #: service is not published to the host, and the web app forwards them
        #: only to administrators — but startup logs which endpoints are open,
        #: so the exposure is never a surprise.
        self.admin_token = os.getenv("HOWLX_ADMIN_TOKEN", "").strip()

        #: Encrypts the API keys saved from the settings page before they are
        #: stored. Optional: unset, they are stored as entered and startup
        #: says so. See app/storage/encryption.py.
        self.secret_key = os.getenv("HOWLX_SECRET_KEY", "").strip()

        self.log_level = os.getenv("LOG_LEVEL", "INFO").upper()

        #: Per-request ceiling for model calls, in seconds. Transcription keeps
        #: its own longer one; model discovery keeps its own shorter one.
        self.request_timeout_seconds = _positive_float(
            "AI_REQUEST_TIMEOUT_SECONDS", DEFAULT_TIMEOUT_SECONDS
        )

    def keys(self) -> dict[Slot, str]:
        """The environment's keys, each for the one backend it is meant for.

        ``OPENAI_API_KEY`` belongs to OpenAI at its own address. An
        OpenAI-compatible server elsewhere, a self-hosted Whisper included, has
        to be given its own key.
        """
        return {
            slot_for(ProviderKind.GOOGLE.value, None): self.gemini_api_key,
            slot_for(ProviderKind.OPENAI.value, None): self.openai_api_key,
        }


class SettingsStore:
    """Holds the live :class:`RuntimeSettings` and the saved keys behind them."""

    def __init__(self, environment: Environment) -> None:
        self._environment = environment
        self._box = SecretBox.from_secret(environment.secret_key)
        self._keys = KeyRing(environment=environment.keys())
        self._settings = self._with_live_keys(RuntimeSettings())
        #: False until :meth:`restore` has run, so the settings endpoint can
        #: tell the operator their configuration is live-but-not-durable rather
        #: than letting them find out at the next restart.
        self.persistence_available = False
        #: Whether the keys in the stored row are in :attr:`keys`. Until they
        #: are, writing the row would delete them.
        self._keys_loaded = False

    @property
    def current(self) -> RuntimeSettings:
        return self._settings

    @property
    def encrypts_keys(self) -> bool:
        """Whether saved API keys are encrypted at rest."""
        return self._box is not None

    @property
    def keys(self) -> KeyRing:
        return self._keys

    def _with_live_keys(self, settings: RuntimeSettings) -> RuntimeSettings:
        """*settings* carrying the keys resolved for the backends they select."""
        analysis = self._keys.key_for(slot_for(settings.ai_provider, settings.base_url))
        transcription = (
            self._keys.key_for(
                slot_for(settings.transcription_provider, settings.transcription_base_url)
            )
            if settings.transcription_provider
            else ""
        )
        return settings.model_copy(
            update={"api_key": analysis, "transcription_api_key": transcription}
        )

    async def restore(self) -> bool:
        """Load the stored configuration over the environment defaults.

        Called once at start-up. A stored row that no longer validates — a
        provider id removed from the registry, say — is discarded with a
        warning rather than crashing the service: an unusable configuration
        should degrade to the defaults, which at least start.

        Its keys are kept even then. They are worth more than the settings
        around them, which can be chosen again from the page, and the next save
        rewrites the whole row.

        A row in the single-key layout, or one holding plaintext keys while a
        secret is configured, is rewritten in place: the stored row, never the
        live settings, so a key from the environment is not copied into it.
        """
        decoded = await self._load_row()
        if decoded is None:
            # No row is not a failure — it only means nobody has saved yet.
            return False

        try:
            settings = RuntimeSettings.model_validate(decoded.settings)
        except Exception as exc:  # noqa: BLE001 — a bad row must not stop start-up
            logger.warning(
                "Stored AI settings are not valid, ignoring them and keeping their keys: %s", exc
            )
            self._settings = self._with_live_keys(self._settings)
            return False

        self._settings = self._with_live_keys(settings)
        logger.info(
            "Restored saved AI configuration: %s / %s",
            settings.ai_provider,
            settings.llm_model or "(no model set)",
        )

        if decoded.needs_rewrite and await ai_settings.save(
            credentials.encode(decoded.settings, self._keys, self._box)
        ):
            logger.info(
                "Rewrote the stored AI settings: keys stored per provider%s",
                ", encrypted" if self._box else "",
            )
        return True

    async def _load_row(self) -> credentials.Decoded | None:
        """Read the stored row and take in its keys. None when there is none.

        A key entered since then wins over the stored one for the same backend.
        """
        stored = await ai_settings.load()
        self.persistence_available = stored.readable
        self._keys_loaded = stored.readable
        if stored.payload is None:
            return None

        decoded = credentials.decode(stored.payload, self._box)
        self._keys.saved = {**decoded.saved, **self._keys.saved}
        self._keys.unreadable = {
            slot: sealed
            for slot, sealed in decoded.unreadable.items()
            if slot not in self._keys.saved
        }
        return decoded

    async def ensure_keys_loaded(self) -> None:
        """Read the stored keys now if the database was down at start-up.

        Called before a form is resolved against the saved keys, and before
        anything is written: the service starts without the database, and the
        first save after it came back replaced the row, and every key in it,
        with the one key that was in memory.
        """
        if not self._keys_loaded and await self._load_row() is not None:
            self._settings = self._with_live_keys(self._settings)

    async def persist(self) -> bool:
        """Write the live configuration. Returns whether it will survive a restart."""
        await self.ensure_keys_loaded()
        if not self._keys_loaded:
            logger.error("Not saving the AI settings: the stored API keys cannot be read")
            return False
        payload = credentials.encode(self._settings.model_dump(mode="json"), self._keys, self._box)
        saved = await ai_settings.save(payload)
        self.persistence_available = saved
        return saved

    def resolve_key(self, provider: str, base_url: str | None, submitted: str | None) -> str:
        """The key to use for a backend, from what a form submitted for it.

        Read-only: a new key submitted here is used, not saved. Raises
        :class:`~app.credentials.KeyNotAvailable` for a masked key that is not
        the one saved for this backend.
        """
        key, _ = self._keys.resolve(slot_for(provider, base_url), submitted)
        return key

    def resolve_submission(
        self, submitted: RuntimeSettings
    ) -> tuple[RuntimeSettings, dict[Slot, str]]:
        """``(settings to apply, new keys to save)`` for a submitted form.

        Each key is resolved for the backend the form selects, never for the
        one previously selected. Nothing is saved yet: the caller applies the
        result with :meth:`apply` once the configuration has been accepted.
        """
        new_keys: dict[Slot, str] = {}

        slot = slot_for(submitted.ai_provider, submitted.base_url)
        analysis, new = self._keys.resolve(slot, submitted.api_key)
        if new:
            new_keys[slot] = new

        transcription = ""
        if submitted.transcription_provider:
            slot = slot_for(submitted.transcription_provider, submitted.transcription_base_url)
            transcription, new = self._keys.resolve(slot, submitted.transcription_api_key)
            if new:
                new_keys[slot] = new

        settings = submitted.model_copy(
            update={"api_key": analysis, "transcription_api_key": transcription}
        )
        return settings, new_keys

    def apply(self, settings: RuntimeSettings, new_keys: dict[Slot, str]) -> RuntimeSettings:
        """Save *new_keys* and make *settings* live."""
        for slot, key in new_keys.items():
            self._keys.remember(slot, key)
        return self.replace(self._with_live_keys(settings))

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
                previous.ai_provider,
                previous.llm_model,
                settings.ai_provider,
                settings.llm_model,
            )
        return self._settings

    def provider_config(self) -> ProviderConfig:
        """Config for the analysis provider, as the live settings describe it."""
        return self._settings.to_provider_config(
            timeout_seconds=self._environment.request_timeout_seconds,
        )

    def transcription_config(self) -> ProviderConfig:
        """Config for the transcription backend, which may be a different one."""
        return self._settings.to_transcription_config(
            timeout_seconds=self._environment.request_timeout_seconds,
        )


environment = Environment()
settings_store = SettingsStore(environment)
