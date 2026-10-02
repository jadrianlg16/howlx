"""API keys, each stored for the backend it was entered for.

A key belongs to a provider *and* the endpoint it is sent to. The settings used
to hold one ``api_key`` for whatever provider happened to be selected, and the
admin form sends the key back masked (``********1234``) to mean "keep the one
you have". Together those meant that switching provider kept the old key: pick
the custom provider, point it at ``https://attacker.example/v1``, press Save,
and the stored Gemini key went to that address with every request. Nobody had
to see the key to exfiltrate it.

Keys now live in a :class:`KeyRing`, one per :class:`Slot` — the provider plus
its normalised base URL, for providers that take one. A key is only ever
resolved for the slot it was saved under, so a masked value means "the key
saved for *this* backend", and a backend with nothing saved is told to ask for
one. The environment's keys fill only the slot they are for: ``GEMINI_API_KEY``
for Gemini, ``OPENAI_API_KEY`` for OpenAI at its own address, never for an
OpenAI-compatible server somewhere else.

The module also owns how keys are laid out in the stored row, including the
migration from the single-key layout (see :func:`decode`).
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from .providers import ProviderError, get_spec
from .storage.encryption import SecretBox, is_encrypted, open_value, seal_value

logger = logging.getLogger(__name__)

#: Values the admin page has historically sent to mean "this backend needs no
#: key". Read as absent rather than stored, because storing one destroys a real
#: key: selecting Ollama wrote the literal string ``not-needed`` over the saved
#: GEMINI_API_KEY, and because that string is truthy it also beat the
#: environment fallback.
KEY_SENTINELS = frozenset({"not-needed", "not needed", "none", "n/a"})

#: The stored row's list of per-backend keys.
KEYS_FIELD = "provider_keys"

#: Where the single-key layout kept its two keys.
LEGACY_KEY_FIELDS = ("api_key", "transcription_api_key")


def mask(secret: str) -> str:
    """What the API returns in place of a key: eight asterisks and the last four.

    ASCII, not a bullet: the masked value round-trips through the admin form,
    and non-UTF-8 clients mangled the multi-byte character.
    """
    tail = secret[-4:] if len(secret) > 4 else ""
    return f"{'*' * 8}{tail}"


def is_masked(value: str) -> bool:
    return value.startswith("*")


def is_sentinel(value: str) -> bool:
    return value.strip().lower() in KEY_SENTINELS


def normalise_url(url: str) -> str:
    """One spelling per endpoint, so a trailing slash cannot split a slot in two."""
    url = url.strip()
    parts = urlsplit(url)
    if not parts.scheme or not parts.netloc:
        return url.rstrip("/")
    return urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), parts.query, "")
    )


@dataclass(frozen=True, slots=True)
class Slot:
    """The backend a key belongs to: a provider and, if it takes one, its URL."""

    provider: str
    endpoint: str | None = None

    def describe(self) -> str:
        label = get_spec(self.provider).label
        return f"{label} at {self.endpoint}" if self.endpoint else label


def slot_for(provider: str, base_url: str | None) -> Slot:
    """The slot a provider and base URL resolve to.

    Raises :class:`ProviderError` for an unknown provider. For providers that
    take a base URL, an empty one means the provider's default, so leaving the
    field blank and typing the default address name the same slot.
    """
    spec = get_spec(provider)
    if not spec.accepts_base_url:
        return Slot(spec.kind.value)
    url = (base_url or "").strip() or (spec.default_base_url or "")
    return Slot(spec.kind.value, normalise_url(url) or None)


class KeyNotAvailable(ValueError):
    """A masked key was submitted for a backend that has no key saved."""


@dataclass
class KeyRing:
    """The keys the operator has saved, one per slot, and the environment's.

    ``unreadable`` holds ciphertext that this process cannot decrypt (the
    secret changed or is missing). It is never used, but it is written back
    unchanged, so restoring the right secret recovers it.
    """

    environment: Mapping[Slot, str] = field(default_factory=dict)
    saved: dict[Slot, str] = field(default_factory=dict)
    unreadable: dict[Slot, str] = field(default_factory=dict)

    def key_for(self, slot: Slot) -> str:
        """The key for *slot*: the saved one, else the environment's, else ""."""
        return self.saved.get(slot) or self.environment.get(slot, "")

    def remember(self, slot: Slot, key: str) -> None:
        self.saved[slot] = key
        self.unreadable.pop(slot, None)

    def resolve(self, slot: Slot, submitted: str | None) -> tuple[str, str | None]:
        """``(key to use, new key to save)`` for what the form sent for *slot*.

        * A real value is a new key for this slot.
        * A masked value must be the mask of the key this slot already has.
          Anything else is a mask of some other backend's key, and is refused
          rather than resolved — unless the provider never sends a key, in
          which case there is nothing to protect and it is ignored.
        * An empty value, or one of the "no key" sentinels, keeps this slot's
          key (or the environment's), which is what pressing Save without
          touching the field has always meant.
        """
        value = (submitted or "").strip()
        if value and not is_masked(value) and not is_sentinel(value):
            return value, value

        known = self.key_for(slot)
        if value and is_masked(value):
            if known and value == mask(known):
                return known, None
            if not get_spec(slot.provider).uses_api_key:
                return "", None
            problem = (
                f"The masked key sent is not the one saved for {slot.describe()}"
                if known
                else f"No API key is saved for {slot.describe()}"
            )
            raise KeyNotAvailable(f"{problem}. Enter a key for this provider.")
        return known, None

    def available(self) -> list[dict[str, Any]]:
        """Which slots have a usable key, and where it comes from. No key material."""
        out = [
            {"provider": s.provider, "base_url": s.endpoint, "source": "saved"} for s in self.saved
        ]
        out += [
            {"provider": s.provider, "base_url": s.endpoint, "source": "environment"}
            for s, key in self.environment.items()
            if key and s not in self.saved
        ]
        return out


@dataclass(frozen=True, slots=True)
class Decoded:
    """A stored row, split into its settings and its keys."""

    settings: dict[str, Any]
    saved: dict[Slot, str]
    unreadable: dict[Slot, str]
    #: True when the row should be written again: it uses the single-key
    #: layout, or holds a plaintext key that a configured secret would encrypt.
    needs_rewrite: bool


def decode(payload: Mapping[str, Any], box: SecretBox | None) -> Decoded:
    """Read a stored row, in either layout.

    The single-key layout kept ``api_key`` for the provider the row selected
    and ``transcription_api_key`` for its separate transcription backend, if it
    had one. Each migrates to exactly that backend's slot, so an existing key
    is neither lost nor offered to any other provider. A transcription key
    without a separate transcription backend was never used, and is dropped.
    """
    settings = {k: v for k, v in payload.items() if k != KEYS_FIELD and k not in LEGACY_KEY_FIELDS}
    saved: dict[Slot, str] = {}
    unreadable: dict[Slot, str] = {}
    needs_rewrite = False

    def take(slot: Slot, raw: Any) -> None:
        nonlocal needs_rewrite
        if not isinstance(raw, str) or not raw.strip() or is_sentinel(raw) or slot in saved:
            return
        if not is_encrypted(raw) and box is not None:
            needs_rewrite = True
        opened = open_value(raw, box, slot.describe())
        if opened is None:
            unreadable[slot] = raw
        else:
            saved[slot] = opened

    if KEYS_FIELD in payload:
        entries = payload.get(KEYS_FIELD)
        for entry in entries if isinstance(entries, list) else []:
            if not isinstance(entry, dict):
                continue
            provider = str(entry.get("provider"))
            try:
                get_spec(provider)
            except ProviderError:
                logger.warning("Ignoring a stored key for unknown provider %r", provider)
                continue
            take(Slot(provider, entry.get("base_url") or None), entry.get("api_key"))
        return Decoded(settings, saved, unreadable, needs_rewrite)

    pairs = [("api_key", "ai_provider", "base_url")]
    if payload.get("transcription_provider"):
        pairs.append(("transcription_api_key", "transcription_provider", "transcription_base_url"))
    for key_field, provider_field, url_field in pairs:
        provider = payload.get(provider_field)
        if not payload.get(key_field) or not isinstance(provider, str):
            continue
        try:
            slot = slot_for(provider, payload.get(url_field))
        except ProviderError:
            logger.warning("Dropping a stored key for unknown provider %r", provider)
            continue
        take(slot, payload.get(key_field))

    # The single-key layout is always rewritten, even with nothing to migrate,
    # so its key fields do not linger in the row.
    return Decoded(settings, saved, unreadable, needs_rewrite=True)


def encode(settings: Mapping[str, Any], keys: KeyRing, box: SecretBox | None) -> dict[str, Any]:
    """The row to store: the settings, and the saved keys sealed per slot.

    Only saved keys are written. The environment's are not the store's to keep,
    and the live settings' ``api_key`` fields, which may hold one, are dropped.
    """
    payload = {k: v for k, v in settings.items() if k not in LEGACY_KEY_FIELDS}
    entries: Iterable[tuple[Slot, str]] = [
        *((slot, seal_value(key, box)) for slot, key in keys.saved.items()),
        *keys.unreadable.items(),
    ]
    payload[KEYS_FIELD] = [
        {"provider": slot.provider, "base_url": slot.endpoint, "api_key": stored}
        for slot, stored in entries
    ]
    return payload
