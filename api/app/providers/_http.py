"""Shared HTTP plumbing for the REST-based providers.

Kept private to the package: nothing outside ``providers`` should care that
some backends happen to speak HTTP.

Two things live here that every REST provider previously reimplemented, badly
or not at all:

* a **reused** ``AsyncClient`` — the original code opened a fresh one per call,
  paying a TCP and TLS handshake on every completion;
* **retries with backoff** for transient failures, so one 429 no longer surfaces
  to the user as a failed call analysis.

Every connection is made through :class:`~.egress.GuardedTransport`, which
refuses base URLs that point at metadata or internal service addresses; see
:mod:`.egress`.
"""

from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import Mapping
from typing import Any

import httpx

from .base import ProviderError, ProviderTimeout
from .egress import POLICY, DestinationNotAllowed, EgressPolicy, GuardedTransport

logger = logging.getLogger(__name__)

#: Statuses worth retrying: rate limits and transient upstream faults.
RETRYABLE_STATUS = frozenset({408, 409, 425, 429, 500, 502, 503, 504})

#: The one thing a caller learns when no HTTP response came back.
#:
#: Connection refused, reset, timed out, spoke something other than HTTP: each
#: used to be named in the error (``ConnectError``, ``RemoteProtocolError``,
#: ``ReadTimeout``), and with an arbitrary base URL that made the settings
#: page a port scanner — a refused port, an open non-HTTP one (Postgres) and a
#: filtered one all read differently. The specific cause is logged instead.
#:
#: One case is told apart, as :class:`~.base.ProviderTimeout`: the connection
#: was made and the answer never came. For somebody waiting on a report that is
#: a slow model, and "could not be reached" sent them to check an address that
#: was right. The settings endpoints, which take an arbitrary address and
#: answer at once, turn it back into this text; see :func:`without_timing`.
UNREACHABLE = "the provider could not be reached at the configured base URL"


def without_timing(error: ProviderError) -> str:
    """The text of *error* for an endpoint that accepts any base URL."""
    if not isinstance(error, ProviderTimeout):
        return str(error)
    return str(ProviderError(UNREACHABLE, provider=error.provider, model=error.model))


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
        secret: str | None = None,
        policy: EgressPolicy | None = None,
        retry_timeouts: bool = True,
    ) -> None:
        self._provider = provider
        self._model = model
        self._max_retries = max(0, max_retries)
        #: Off for local runtimes. A hosted service that stalls once usually
        #: answers the next time; a model that is too slow for this machine
        #: only makes the operator wait three times as long for the same error.
        self._retry_timeouts = retry_timeouts
        #: Redacted out of any error text before it reaches the caller. See
        #: :meth:`_error_detail` for why error bodies are quoted at all.
        self._secret = secret or None
        policy = policy or POLICY

        # The scheme and the host name are checked here, so a bad URL fails
        # when the provider is built (and when settings are saved); the
        # addresses it resolves to are checked on every connection.
        try:
            policy.check_url_shape(base_url)
        except DestinationNotAllowed as exc:
            logger.warning("%s: refused base URL: %s", provider, exc.detail)
            raise ProviderError(str(exc), provider=provider, model=model) from exc

        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            headers=dict(headers),
            timeout=timeout_seconds,
            # Never follow a redirect: a provider that answers with one is
            # misconfigured, and following it would connect wherever it points.
            follow_redirects=False,
            # An explicit transport also stops httpx routing through an
            # HTTP(S)_PROXY from the environment, which would connect on the
            # policy's behalf to a destination the policy never saw.
            transport=GuardedTransport(policy),
        )

    async def get_json(
        self,
        path: str,
        *,
        params: Mapping[str, Any] | None = None,
        timeout_seconds: float | None = None,
    ) -> dict[str, Any]:
        """GET JSON and return the decoded body.

        Added for model discovery: asking a backend what it can actually run
        is a GET everywhere it is supported at all.
        """
        kwargs: dict[str, Any] = {"timeout": timeout_seconds}
        if params is not None:
            kwargs["params"] = dict(params)
        return await self._request("GET", path, **kwargs)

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
                detail = self._error_detail(exc.response)
                last_error = ProviderError(
                    f"{method} {path} failed{f': {detail}' if detail else ''}",
                    provider=self._provider,
                    model=self._model,
                    status_code=status,
                    retryable=retryable,
                )
                if not retryable:
                    raise last_error from exc

            except DestinationNotAllowed as exc:
                logger.warning(
                    "%s: refused to connect for %s %s: %s",
                    self._provider,
                    method,
                    path,
                    exc.detail,
                )
                raise ProviderError(str(exc), provider=self._provider, model=self._model) from exc

            except httpx.ReadTimeout as exc:
                allowed = kwargs.get("timeout") or self._client.timeout.read
                logger.warning(
                    "%s: %s %s gave no answer within %ss", self._provider, method, path, allowed
                )
                last_error = ProviderTimeout(
                    f"the model did not answer within {allowed:g} seconds. Use a smaller "
                    f"or faster one, or set AI_REQUEST_TIMEOUT_SECONDS above {allowed:g}",
                    provider=self._provider,
                    model=self._model,
                    retryable=self._retry_timeouts,
                )
                if not self._retry_timeouts:
                    raise last_error from exc

            except (httpx.TimeoutException, httpx.TransportError) as exc:
                logger.warning(
                    "%s: %s %s%s failed: %s: %s",
                    self._provider,
                    method,
                    # httpx keeps the base URL with a trailing slash.
                    str(self._client.base_url).rstrip("/"),
                    path,
                    type(exc).__name__,
                    exc,
                )
                last_error = ProviderError(
                    f"{method} {path} failed: {UNREACHABLE}",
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

    def _error_detail(self, response: httpx.Response) -> str:
        """The provider's own explanation of a failure, made safe to show.

        Error bodies used to be dropped entirely, on the grounds that a
        provider payload can echo the submitted API key back. True, and the
        cost was that every failure read ``POST /api/generate failed`` — which
        is precisely the case where the operator most needs the reason. Ollama
        answers a mistyped model with ``model "llama3.1" not found, try pulling
        it first``; that sentence is the difference between a fix and a guess.

        So the body is quoted, but only the message field, capped, and with the
        configured key redacted first.
        """
        try:
            body: Any = response.json()
        except ValueError:
            body = response.text

        # Vendors disagree on where the message lives: Ollama and LM Studio use
        # "error", OpenAI nests it, FastAPI backends use "detail".
        for _ in range(3):
            if isinstance(body, dict):
                for key in ("error", "message", "detail"):
                    if key in body:
                        body = body[key]
                        break
                else:
                    break
            else:
                break

        text = body if isinstance(body, str) else ""
        text = " ".join(text.split())
        if self._secret and self._secret in text:
            text = text.replace(self._secret, "[redacted]")
        return text[:200]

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
