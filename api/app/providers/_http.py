"""Shared HTTP plumbing for the REST-based providers.

Kept private to the package: nothing outside ``providers`` should care that
some backends happen to speak HTTP.

Two things live here that every REST provider previously reimplemented, badly
or not at all:

* a **reused** ``AsyncClient`` — the original code opened a fresh one per call,
  paying a TCP and TLS handshake on every completion;
* **retries with backoff** for transient failures, so one 429 no longer surfaces
  to the user as a failed call analysis.
"""

from __future__ import annotations

import asyncio
import logging
import random
from typing import Any, Mapping

import httpx

from .base import ProviderError

logger = logging.getLogger(__name__)

#: Statuses worth retrying: rate limits and transient upstream faults.
RETRYABLE_STATUS = frozenset({408, 409, 425, 429, 500, 502, 503, 504})


class HttpTransport:
    """A small, retrying JSON-over-HTTP client bound to one provider."""

    def __init__(
        self,
        *,
        provider: str,
        model: str,
        base_url: str,
        headers: Mapping[str, str],
        timeout_seconds: float,
        max_retries: int,
    ) -> None:
        self._provider = provider
        self._model = model
        self._max_retries = max(0, max_retries)
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            headers=dict(headers),
            timeout=timeout_seconds,
        )

    async def post_json(
        self,
        path: str,
        payload: dict[str, Any],
        *,
        timeout_seconds: float | None = None,
    ) -> dict[str, Any]:
        """POST JSON and return the decoded body, retrying transient failures."""
        return await self._request("POST", path, json=payload, timeout=timeout_seconds)

    async def post_files(
        self,
        path: str,
        files: Mapping[str, Any],
        *,
        timeout_seconds: float | None = None,
    ) -> dict[str, Any]:
        """POST multipart form data (used for audio upload)."""
        return await self._request("POST", path, files=files, timeout=timeout_seconds)

    async def _request(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        timeout = kwargs.pop("timeout", None)
        if timeout is not None:
            kwargs["timeout"] = timeout

        last_error: ProviderError | None = None

        for attempt in range(self._max_retries + 1):
            try:
                response = await self._client.request(method, path, **kwargs)
                response.raise_for_status()
                return response.json()

            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                retryable = status in RETRYABLE_STATUS
                # Deliberately does not include the response body: provider
                # error payloads sometimes echo the submitted API key back.
                last_error = ProviderError(
                    f"{method} {path} failed",
                    provider=self._provider,
                    model=self._model,
                    status_code=status,
                    retryable=retryable,
                )
                if not retryable:
                    raise last_error from exc

            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_error = ProviderError(
                    f"{method} {path} failed: {type(exc).__name__}",
                    provider=self._provider,
                    model=self._model,
                    retryable=True,
                )

            except ValueError as exc:  # json() on a non-JSON body
                raise ProviderError(
                    f"{method} {path} returned a non-JSON body",
                    provider=self._provider,
                    model=self._model,
                ) from exc

            if attempt < self._max_retries:
                # Exponential backoff with jitter, so concurrent callers that
                # hit the same rate limit don't retry in lockstep.
                delay = (2**attempt) * 0.5 + random.uniform(0, 0.25)
                logger.warning(
                    "%s: %s — retrying in %.2fs (attempt %d/%d)",
                    self._provider,
                    last_error,
                    delay,
                    attempt + 1,
                    self._max_retries,
                )
                await asyncio.sleep(delay)

        assert last_error is not None  # loop always runs at least once
        raise last_error

    async def aclose(self) -> None:
        await self._client.aclose()


def extract_text(
    data: Mapping[str, Any],
    *path: str | int,
    provider: str,
    model: str | None = None,
) -> str:
    """Walk a response body along ``path``, failing loudly if the shape is wrong.

    The original providers indexed straight into
    ``data["choices"][0]["message"]["content"]``. When a backend answered with
    an error object, or an OpenAI-compatible clone shaped its response slightly
    differently, that raised a bare ``KeyError``/``IndexError`` with no
    indication of which provider or which field was at fault.
    """
    cursor: Any = data
    for step in path:
        try:
            cursor = cursor[step]
        except (KeyError, IndexError, TypeError) as exc:
            trail = " -> ".join(str(p) for p in path)
            raise ProviderError(
                f"Unexpected response shape; could not read {trail} "
                f"(available keys: {sorted(data)[:8]})",
                provider=provider,
                model=model,
            ) from exc

    if cursor is None:
        return ""
    if not isinstance(cursor, str):
        raise ProviderError(
            f"Expected text at {' -> '.join(str(p) for p in path)}, got {type(cursor).__name__}",
            provider=provider,
            model=model,
        )
    return cursor
