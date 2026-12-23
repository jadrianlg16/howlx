"""Language-model providers behind one interface.

Import from this package, never from the individual modules — the concrete
classes are an implementation detail and the set of them changes.

    from app.providers import ProviderConfig, ProviderKind, create_provider

    provider = create_provider(
        ProviderConfig(kind=ProviderKind.GOOGLE, model="gemini-2.5-flash", api_key=key)
    )
    report = await provider.generate_text(prompt, json_mode=True)
"""

from .base import (
    DEFAULT_MAX_TOKENS,
    DEFAULT_TEMPERATURE,
    DEFAULT_TIMEOUT_SECONDS,
    AIProvider,
    Capabilities,
    Message,
    ModelInfo,
    ProviderConfig,
    ProviderError,
    ProviderKind,
    ProviderTimeout,
    Role,
    UnsupportedCapabilityError,
)
from .registry import (
    ProviderSpec,
    available_provider_ids,
    create_provider,
    describe_providers,
    discover_models,
    get_spec,
)

__all__ = [
    "DEFAULT_MAX_TOKENS",
    "DEFAULT_TEMPERATURE",
    "DEFAULT_TIMEOUT_SECONDS",
    "AIProvider",
    "Capabilities",
    "Message",
    "ModelInfo",
    "ProviderConfig",
    "ProviderError",
    "ProviderKind",
    "ProviderSpec",
    "ProviderTimeout",
    "Role",
    "UnsupportedCapabilityError",
    "available_provider_ids",
    "create_provider",
    "describe_providers",
    "discover_models",
    "get_spec",
]
