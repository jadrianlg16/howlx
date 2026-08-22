"""Construction and description of providers.

One table, :data:`_REGISTRY`, maps each :class:`ProviderKind` to its
implementation and the metadata the admin UI needs. The old factory was an
``if/elif`` chain in one function and a hand-maintained list of provider names
in another, so adding a backend meant editing several places and the UI's
description of a provider could drift from what it actually did.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Mapping, Type

from .anthropic import ClaudeProvider
from .base import (
    AIProvider,
    Capabilities,
    ProviderConfig,
    ProviderError,
    ProviderKind,
)
from .google import GoogleProvider
from .ollama import OllamaProvider
from .openai_compatible import CustomProvider, LMStudioProvider, OpenAIProvider

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class ProviderSpec:
    """Everything the settings UI needs to describe one provider."""

    kind: ProviderKind
    implementation: Type[AIProvider]
    label: str
    #: Shown under the provider picker.
    description: str
    #: Sensible starting point when the user switches provider.
    default_model: str
    #: Selectable models, offered by the admin UI. The page used to hardcode
    #: its own list, which went stale — it still offered gemini-1.5-flash long
    #: after Google retired it. Served from here so there is one source.
    models: tuple[str, ...]
    #: Whether the UI should demand an API key before saving.
    requires_api_key: bool
    #: Whether the UI should offer a base-URL field.
    accepts_base_url: bool

    @property
    def capabilities(self) -> Capabilities:
        return self.implementation.capabilities


_REGISTRY: Mapping[ProviderKind, ProviderSpec] = {
    ProviderKind.GOOGLE: ProviderSpec(
        kind=ProviderKind.GOOGLE,
        implementation=GoogleProvider,
        label="Google Gemini",
        description=(
            "Default. Transcribes audio and generates the analysis, so the whole "
            "pipeline runs on one free key from Google AI Studio."
        ),
        # Pinned deliberately, and NOT to gemini-flash-latest.
        #
        # Pinned versions do rot — this project shipped on gemini-1.5-flash and
        # both that and gemini-2.0-flash now return 404 "no longer available" —
        # so the moving alias looks like the safer default. It is not, on a free
        # key: the alias currently resolves to gemini-3.6-flash, whose free tier
        # allows 20 requests. One upload costs three calls (transcribe, relabel
        # speakers, report), so a free key is exhausted after ~6 uploads.
        #
        # gemini-2.5-flash has a workable free quota and handled a real 11.6MB
        # two-minute call end to end. Switch to an alias once you are on a paid
        # key, where the quota stops mattering.
        default_model="gemini-2.5-flash",
        models=(
            "gemini-flash-latest",
            "gemini-flash-lite-latest",
            "gemini-pro-latest",
            "gemini-2.5-flash",
            "gemini-2.5-pro",
        ),
        requires_api_key=True,
        accepts_base_url=False,
    ),
    ProviderKind.OPENAI: ProviderSpec(
        kind=ProviderKind.OPENAI,
        implementation=OpenAIProvider,
        label="OpenAI",
        description=(
            "GPT models for analysis, Whisper for transcription. Paid. Whisper "
            "returns no speaker information, so turns are attributed from the "
            "text afterwards — weaker than the Gemini path on multi-speaker calls."
        ),
        default_model="gpt-4o-mini",
        models=("gpt-4o-mini", "gpt-4o", "gpt-4.1", "gpt-4.1-mini"),
        requires_api_key=True,
        accepts_base_url=True,
    ),
    ProviderKind.CLAUDE: ProviderSpec(
        kind=ProviderKind.CLAUDE,
        implementation=ClaudeProvider,
        label="Anthropic Claude",
        description="Strong at analysis. Cannot transcribe — pair it with another provider.",
        default_model="claude-sonnet-4-5",
        models=("claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"),
        requires_api_key=True,
        accepts_base_url=True,
    ),
    ProviderKind.OLLAMA: ProviderSpec(
        kind=ProviderKind.OLLAMA,
        implementation=OllamaProvider,
        label="Ollama (local)",
        description="Runs entirely on your machine. No key, no data leaves the host.",
        default_model="llama3.1",
        models=("llama3.1", "llama3.2", "mistral", "qwen2.5"),
        requires_api_key=False,
        accepts_base_url=True,
    ),
    ProviderKind.LM_STUDIO: ProviderSpec(
        kind=ProviderKind.LM_STUDIO,
        implementation=LMStudioProvider,
        label="LM Studio (local)",
        description="Local server with an OpenAI-compatible endpoint. No key needed.",
        default_model="local-model",
        models=(),
        requires_api_key=False,
        accepts_base_url=True,
    ),
    ProviderKind.CUSTOM: ProviderSpec(
        kind=ProviderKind.CUSTOM,
        implementation=CustomProvider,
        label="Custom endpoint",
        description="Any OpenAI-compatible API. Requires a base URL.",
        default_model="",
        models=(),
        requires_api_key=False,
        accepts_base_url=True,
    ),
}


def get_spec(kind: ProviderKind | str) -> ProviderSpec:
    """Look up a provider's metadata, accepting the wire string or the enum."""
    if isinstance(kind, str):
        try:
            kind = ProviderKind(kind)
        except ValueError as exc:
            supported = ", ".join(p.value for p in ProviderKind)
            raise ProviderError(
                f"Unknown provider {kind!r}; supported: {supported}",
                provider=str(kind),
            ) from exc
    return _REGISTRY[kind]


def create_provider(config: ProviderConfig) -> AIProvider:
    """Instantiate the provider described by *config*."""
    spec = get_spec(config.kind)
    logger.debug("Creating %s provider with model %s", spec.label, config.model)
    return spec.implementation(config)


def describe_providers() -> list[dict[str, object]]:
    """Serialise the registry for ``GET /providers``.

    Capabilities are read off the implementation class, so the UI can never
    advertise a feature the code does not actually have.
    """
    return [
        {
            "id": spec.kind.value,
            "label": spec.label,
            "description": spec.description,
            "default_model": spec.default_model,
            # Empty means "the backend cannot enumerate them" — LM Studio and
            # custom endpoints serve whatever the operator has loaded, so the
            # UI should offer a free-text field rather than a picker.
            "models": list(spec.models),
            "requires_api_key": spec.requires_api_key,
            "accepts_base_url": spec.accepts_base_url,
            "supports_audio": spec.capabilities.audio_transcription,
            # Reported separately because they are different answers: the
            # OpenAI path transcribes but cannot hear who is speaking.
            "supports_diarization": spec.capabilities.audio_diarization,
            "supports_json_mode": spec.capabilities.native_json_mode,
        }
        for spec in _REGISTRY.values()
    ]


def available_provider_ids() -> list[str]:
    """Just the wire identifiers, for the legacy ``/providers`` response shape."""
    return [spec.kind.value for spec in _REGISTRY.values()]
