"""Encryption at rest for the API keys in the stored AI settings.

The admin page saves provider API keys, and they persist in the ``ai_settings``
row. With ``HOWLX_SECRET_KEY`` set, each key is encrypted before the row is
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
write. Which values are keys, and how they are laid out in the row, is
:mod:`app.credentials`' business; this module only seals and opens strings.
"""

from __future__ import annotations

import base64
import logging
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

logger = logging.getLogger(__name__)

#: Marks a value this module encrypted. Versioned so the scheme can change
#: without guessing which rows were written by which one.
PREFIX = "enc:v1:"

#: Binds the derived key to this one purpose: the same secret used anywhere else
#: yields an unrelated key.
_HKDF_INFO = b"howlx ai_settings credentials v1"


class SecretBox:
    """Encrypts and decrypts individual API keys."""

    def __init__(self, secret: str) -> None:
        if not secret:
            raise ValueError("an empty secret cannot encrypt anything")
        key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=_HKDF_INFO).derive(
            secret.encode("utf-8")
        )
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


def seal_value(value: str, box: SecretBox | None) -> str:
    """*value* as it should be stored: encrypted when a box is available.

    Without a box the value is stored as it is, which is how keys were stored
    before this module existed.
    """
    if box is None or not value or is_encrypted(value):
        return value
    return box.encrypt(value)


def open_value(value: str, box: SecretBox | None, what: str) -> str | None:
    """Plaintext for a stored value, or ``None`` when it cannot be decrypted.

    A plaintext value is returned as it is. An encrypted one that cannot be
    opened (no secret configured, or a different one) is reported in the log
    and returned as ``None``: the caller must not use it, and should keep the
    ciphertext so that restoring the right secret recovers it.
    """
    if not is_encrypted(value):
        return value
    if box is None:
        logger.error("The stored key for %s is encrypted but HOWLX_SECRET_KEY is not set", what)
        return None
    try:
        return box.decrypt(value)
    except InvalidToken:
        logger.error(
            "The stored key for %s cannot be decrypted with this HOWLX_SECRET_KEY. "
            "Restore the previous secret, or enter the key again in AI settings.",
            what,
        )
        return None
