"""Construction and description of providers.

One table, :data:`_REGISTRY`, maps each :class:`ProviderKind` to its
implementation and the metadata the admin UI needs. The old factory was an
``if/elif`` chain in one function and a hand-maintained list of provider names
in another, so adding a backend meant editing several places and the UI's
description of a provider could drift from what it actually did.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass

from ._http import without_timing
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
class ContextPreset:
    """One selectable context ceiling, named after the hardware that fits it."""

    #: Tokens. 0 means "no ceiling": size every request, never split a call.
    tokens: int
    label: str
    detail: str


#: Ceilings offered instead of a bare number field.
#:
#: The operator knows what card is in the machine. They do not know, and
#: should not have to work out, that the answer is
#: ``(VRAM - weights) / KV-cache-per-token``, where the last term depends on
#: the model's attention design rather than its parameter count. Measured on an
#: 8 GB card: llama3.1:8b costs 143.6 KiB per token of context, qwen3:30b costs
#: 98.0, and gemma3:27b costs 4.8, so a 27B model can hold a far larger window
#: than an 8B one, and no single number is right for all of them.
#:
#: These are therefore **safe defaults for a typical dense model at that VRAM**,
#: not a computed optimum, and they are a fixed catalogue the operator chooses
#: from: nothing here detects the machine it runs on. Being conservative costs
#: long calls only: a ceiling lower than the hardware could serve means they are
#: read in more parts, which is slower and scores them from notes. A ceiling
#: higher than the hardware can serve is the expensive mistake, because the
#: model is pushed into system RAM and every request pays for it.
#:
#: A custom value stays available for anyone who has measured their own, and
#: the model's advertised context is shown next to the picker so an obvious
#: mismatch is visible. The copy is Spanish, like the rest of what the settings
#: page shows from the catalogue.
CONTEXT_PRESETS: tuple[ContextPreset, ...] = (
    ContextPreset(
        0,
        "Sin techo",
        "Cada petición se dimensiona por separado, pero nada se limita y ninguna "
        "llamada se lee por partes: una llamada demasiado larga para tu hardware "
        "vuelve a depender de que el runtime la recorte en silencio. Solo tiene "
        "sentido en una máquina con memoria de sobra.",
    ),
    ContextPreset(
        8192,
        "8 GB de VRAM",
        "Clase RTX 3060/4060. Mantiene un modelo de 8B completo en la GPU. "
        "Medido con un modelo de 8B: 8,192 se queda al 100% en GPU y 16,384 manda "
        "un 13% a la RAM del sistema.",
    ),
    ContextPreset(
        16384,
        "12 GB de VRAM",
        "Clase RTX 3060 de 12 GB / 4070. Cómodo para un modelo de 8B, o para uno "
        "de 12B con atención de ventana deslizante.",
    ),
    ContextPreset(
        32768,
        "16 GB de VRAM",
        "Clase RTX 4060 Ti de 16 GB / 4080. Unas dos horas de conversación en una "
        "sola pasada con la mayoría de los modelos.",
    ),
    ContextPreset(
        65536,
        "24 GB de VRAM",
        "Clase RTX 3090/4090. Un modelo de 27B con atención de ventana deslizante "
        "cabe con holgura en esta ventana.",
    ),
    ContextPreset(
        131072,
        "32 GB o más de VRAM, o un modelo de contexto largo",
        "Solo vale la pena si el modelo anuncia una ventana así de grande: la "
        "página muestra la que soporta el modelo elegido.",
    ),
)


@dataclass(frozen=True, slots=True)
class ProviderSpec:
    """Everything the settings UI needs to describe one provider."""

    kind: ProviderKind
    implementation: type[AIProvider]
    label: str
    #: Shown under the provider picker.
    description: str
    #: Sensible starting point when the user switches provider.
    default_model: str
    #: Suggested models, offered by the admin UI **as a starting point only**.
    #:
    #: Not a whitelist, and no longer the primary source. The page used to
    #: hardcode its own list, which went stale; moving it here fixed the
    #: duplication but not the staleness — a list written in source cannot know
    #: what an operator has pulled, and for Ollama it was wrong on every count
    #: (four names, none of them present on a host with eleven models). The
    #: page now asks the backend via ``POST /providers/models`` and falls back
    #: to this only when that fails, so an unreachable Ollama still leaves
    #: something to type against.
    models: tuple[str, ...]
    #: Whether the UI should demand an API key before saving.
    requires_api_key: bool
    #: Whether the UI should offer a base-URL field.
    accepts_base_url: bool
    #: Note rendered under the base-URL field. Where a wrong-but-plausible URL
    #: is the likeliest mistake, saying so beats a blank box.
    base_url_hint_note: str = ""
    #: Whether the implementation ever sends an API key. False only where there
    #: is nothing to send it in (Ollama), so a key submitted for it can be
    #: ignored rather than refused.
    uses_api_key: bool = True

    @property
    def capabilities(self) -> Capabilities:
        return self.implementation.capabilities

    @property
    def context_presets(self) -> tuple[ContextPreset, ...]:
        """Ceilings to offer, for providers where the operator sets one."""
        return CONTEXT_PRESETS if self.kind is ProviderKind.OLLAMA else ()

    @property
    def default_base_url(self) -> str | None:
        """Pre-fill for the base-URL field, resolved at request time.

        A property rather than a stored string: Ollama's answer depends on
        whether this process is containerised.
        """
        return self.implementation.base_url_hint()


_REGISTRY: Mapping[ProviderKind, ProviderSpec] = {
    ProviderKind.GOOGLE: ProviderSpec(
        kind=ProviderKind.GOOGLE,
        implementation=GoogleProvider,
        label="Google Gemini",
        description=(
            "Por defecto. Transcribe el audio y genera el análisis, así que todo "
            "el flujo funciona con una sola key gratuita de Google AI Studio."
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
            "Modelos GPT para el análisis y Whisper para la transcripción. De pago. "
            "Whisper no distingue hablantes, así que los turnos se infieren del "
            "texto después: más débil que Gemini en llamadas con varias voces."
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
        description="Bueno para el análisis. No transcribe: combínalo con otro proveedor.",
        default_model="claude-sonnet-4-5",
        models=("claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"),
        requires_api_key=True,
        accepts_base_url=True,
    ),
    ProviderKind.OLLAMA: ProviderSpec(
        kind=ProviderKind.OLLAMA,
        implementation=OllamaProvider,
        label="Ollama (local)",
        description=(
            "Corre por completo en tu máquina: sin key y sin que los datos salgan "
            "del equipo. Actualiza la lista de modelos para ver los que este host "
            "tiene descargados; es la única lista exacta."
        ),
        # Empty on purpose, and not a regression.
        #
        # There is no model name that is right to suggest here. Ollama serves
        # only what the operator has pulled, and its ids carry a tag: a host
        # with llama3.1:8b does not have "llama3.1", which resolves to
        # :latest and 404s. Every name previously offered — llama3.1,
        # llama3.2, mistral, qwen2.5 — was a broken default on a machine with
        # eleven working models. Discovery answers this properly; a guess here
        # would only re-create the failure it replaced.
        default_model="",
        models=(),
        requires_api_key=False,
        uses_api_key=False,
        accepts_base_url=True,
        base_url_hint_note=(
            "Viene con la dirección que funciona desde donde corre HowlX: dentro "
            "de un contenedor, localhost es el contenedor, así que un Ollama en "
            "tu máquina es host.docker.internal. OLLAMA_BASE_URL cambia el valor "
            "por defecto de toda la instalación."
        ),
    ),
    ProviderKind.LM_STUDIO: ProviderSpec(
        kind=ProviderKind.LM_STUDIO,
        implementation=LMStudioProvider,
        label="LM Studio (local)",
        description=(
            "Servidor local con un endpoint compatible con OpenAI. No necesita key. "
            "Actualizar la lista muestra lo que LM Studio tiene cargado."
        ),
        default_model="",
        models=(),
        requires_api_key=False,
        accepts_base_url=True,
        base_url_hint_note=(
            "Incluye el sufijo /v1. Desde un contenedor, host.docker.internal "
            "llega al LM Studio de tu máquina."
        ),
    ),
    ProviderKind.CUSTOM: ProviderSpec(
        kind=ProviderKind.CUSTOM,
        implementation=CustomProvider,
        label="Endpoint personalizado",
        description="Cualquier API compatible con OpenAI. Requiere una URL base.",
        default_model="",
        models=(),
        requires_api_key=False,
        accepts_base_url=True,
        base_url_hint_note="La URL hasta /v1 incluido.",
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
            # Suggestions, not the truth. Empty means there is no name worth
            # guessing and the operator should press Refresh — see the comment
            # on ProviderSpec.models.
            "models": list(spec.models),
            "requires_api_key": spec.requires_api_key,
            # Whether a key can be sent at all. A provider that takes one but
            # does not require it (Custom, LM Studio) wants an optional field;
            # Ollama never sends one.
            "uses_api_key": spec.uses_api_key,
            "accepts_base_url": spec.accepts_base_url,
            "default_base_url": spec.default_base_url,
            "base_url_note": spec.base_url_hint_note,
            "supports_model_discovery": spec.capabilities.model_discovery,
            # Only local runtimes let the client choose the context window;
            # everywhere else it is fixed by the vendor and the field is noise.
            "accepts_context_window": spec.kind is ProviderKind.OLLAMA,
            # Offered instead of a bare number, because the number is a
            # function of VRAM and the model's attention design and nobody
            # should have to derive it. See CONTEXT_PRESETS.
            "context_presets": [
                {"tokens": p.tokens, "label": p.label, "detail": p.detail}
                for p in spec.context_presets
            ],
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


async def discover_models(config: ProviderConfig) -> dict[str, object]:
    """Ask a candidate backend what it can run, without saving anything.

    Backs the settings page's Refresh button. Returns a payload rather than
    raising, because "your Ollama is not reachable at this URL" is an *answer*
    the operator needs to read next to the field they got wrong — not a 500.

    ``source`` distinguishes what the backend said from what this repository
    guessed. Collapsing the two is how the page came to present four invented
    Ollama names as though the host had confirmed them.
    """
    spec = get_spec(config.kind)
    fallback = [{"id": name, "label": name} for name in spec.models]

    if not spec.capabilities.model_discovery:
        return {
            "models": fallback,
            "source": "catalogue",
            "error": None,
            "base_url": config.base_url or spec.default_base_url,
        }

    provider = None
    try:
        provider = create_provider(config)
        models = await provider.list_models()
        return {
            "models": [m.as_dict() for m in models],
            "source": "live",
            "error": None,
            "base_url": config.base_url or spec.default_base_url,
        }
    except ProviderError as exc:
        logger.info("Model discovery failed for %s: %s", spec.kind.value, exc)
        return {
            "models": fallback,
            "source": "catalogue",
            "error": without_timing(exc),
            "base_url": config.base_url or spec.default_base_url,
        }
    except Exception as exc:  # noqa: BLE001
        # Deliberately broad. A typo in the base URL reaches httpx as
        # InvalidURL, not ProviderError, and a 500 for "you typed the address
        # wrong" tells the operator nothing about the field they need to fix.
        # The exception itself stays in the log: its type and text described
        # whatever answered at that address, which is not the page's business.
        logger.warning("Model discovery for %s raised %r", spec.kind.value, exc)
        return {
            "models": fallback,
            "source": "catalogue",
            "error": "Could not ask this backend for its models. Check the base URL.",
            "base_url": config.base_url or spec.default_base_url,
        }
    finally:
        if provider is not None:
            await provider.aclose()
