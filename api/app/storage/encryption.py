"""Encryption at rest for the credentials in the stored AI settings.

The admin page saves provider API keys, and they persist in the ``ai_settings``
row. With ``HOWLX_SECRET_KEY`` set, those fields are encrypted before the row is
written and decrypted when it is read, so a database dump or a backup carries
ciphertext instead of usable keys. The secret itself never touches the
database.

Fernet (AES-128-CBC with an HMAC-SHA256 tag) does the work, so a tampered or
truncated value fails to decrypt rather than decrypting to garbage. The Fernet
key is derived from ``HOWLX_SECRET_KEY`` with HKDF-SHA256, which assumes the
secret is random rather than a memorable password: generate one with
``openssl rand -base64 32``.

An encrypted value is stored as ``enc:v1:<token>``. Anything without that
prefix is a plaintext value written before encryption existed, or while no
secret was configured; it still loads, and the store re-encrypts it on the next
write.
"""

from __future__ import annotations

import base64
import logging
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

logger = logging.getLogger(__name__)

#: The settings fields that hold credentials. Everything else in the row (the
#: provider, the model, a base URL) is configuration and stays readable.
SECRET_FIELDS = ("api_key", "transcription_api_key")

#: Marks a value this module encrypted. Versioned so the scheme can change
#: without guessing which rows were written by which one.
PREFIX = "enc:v1:"

#: Binds the derived key to this one purpose: the same secret used anywhere else
#: yields an unrelated key.
_HKDF_INFO = b"howlx ai_settings credentials v1"


class SecretBox:
    """Encrypts and decrypts the credential fields of a settings payload."""

    def __init__(self, secret: str) -> None:
        if not secret:
            raise ValueError("an empty secret cannot encrypt anything")
        key = HKDF(
            algorithm=hashes.SHA256(), length=32, salt=None, info=_HKDF_INFO
        ).derive(secret.encode("utf-8"))
        self._fernet = Fernet(base64.urlsafe_b64encode(key))

    @classmethod
    def from_secret(cls, secret: str) -> SecretBox | None:
        """A box for *secret*, or ``None`` when no secret is configured."""
        return cls(secret) if secret else None

    def encrypt(self, value: str) -> str:
        return PREFIX + self._fernet.encrypt(value.encode("utf-8")).decode("ascii")

    def decrypt(self, value: str) -> str:
        """Plaintext for a value :meth:`encrypt` produced.

        Raises :class:`cryptography.fernet.InvalidToken` when the value was
        encrypted with a different secret, or has been altered.
        """
        return self._fernet.decrypt(value.removeprefix(PREFIX).encode("ascii")).decode("utf-8")


def is_encrypted(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(PREFIX)


def seal(payload: dict[str, Any], box: SecretBox | None) -> dict[str, Any]:
    """A copy of *payload* ready to store: credentials encrypted when possible.

    Without a box the payload is stored as it is, which is how it was stored
    before this module existed.
    """
    if box is None:
        return dict(payload)
    sealed = dict(payload)
    for field in SECRET_FIELDS:
        value = sealed.get(field)
        if isinstance(value, str) and value and not is_encrypted(value):
            sealed[field] = box.encrypt(value)
    return sealed


def unseal(payload: dict[str, Any], box: SecretBox | None) -> tuple[dict[str, Any], bool]:
    """``(plaintext payload, needs_rewrite)`` for a stored payload.

    ``needs_rewrite`` is true when a box is available and the row still holds a
    plaintext credential, so the caller can replace it with ciphertext.

    A credential that cannot be decrypted (no secret configured, or a different
    one) is dropped with an error in the log rather than passed on: the service
    falls back to the environment's key, and the operator can re-enter it. The
    stored ciphertext is left alone, so restoring the right secret recovers it.
    """
    opened = dict(payload)
    needs_rewrite = False
    for field in SECRET_FIELDS:
        value = opened.get(field)
        if not isinstance(value, str) or not value:
            continue
        if not is_encrypted(value):
            needs_rewrite = needs_rewrite or box is not None
            continue
        if box is None:
            logger.error(
                "The stored %s is encrypted but HOWLX_SECRET_KEY is not set; ignoring it", field
            )
            opened[field] = ""
            continue
        try:
            opened[field] = box.decrypt(value)
        except InvalidToken:
            logger.error(
                "The stored %s cannot be decrypted with this HOWLX_SECRET_KEY; ignoring it. "
                "Restore the previous secret, or enter the key again in AI settings.",
                field,
            )
            opened[field] = ""
    return opened, needs_rewrite
