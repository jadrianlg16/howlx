"""FastAPI dependencies.

Routers declare what they need as parameters and get it injected, rather than
reaching for module globals. That is what makes the handlers testable: a test
overrides ``get_provider`` with a stub and never touches the network.

Each request gets a provider built from the settings as they were when the
request arrived, and closes it on the way out. Constructing per request sounds
wasteful but is not — the expensive resource is the HTTP connection pool inside
the transport, and building one is cheap. In exchange, a settings change made
mid-flight cannot alter a pipeline that is already running.
"""

from __future__ import annotations

import hmac
import logging
from collections.abc import AsyncIterator, Iterable
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from .config import RuntimeSettings, environment, settings_store
from .providers import AIProvider, ProviderError, create_provider
from .services import CallAnalyzer
from .storage import rubrics

logger = logging.getLogger(__name__)


def get_settings() -> RuntimeSettings:
    """The live runtime settings."""
    return settings_store.current


async def get_provider() -> AsyncIterator[AIProvider]:
    """Build a provider for this request, and release it afterwards.

    Configuration errors surface as 503 rather than 500: the service is fine,
    it simply has not been given a usable model configuration yet, and the
    operator needs to fix settings rather than read a traceback.
    """
    try:
        provider = create_provider(settings_store.provider_config())
    except ProviderError as exc:
        logger.error("Cannot construct AI provider: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"AI provider is not configured: {exc}",
        ) from exc

    try:
        yield provider
    finally:
        await provider.aclose()


async def get_transcriber() -> AsyncIterator[AIProvider | None]:
    """The transcription backend, when it is a different one.

    Yields None when transcription shares the analysis provider — the default,
    and the only thing that was possible before — so the common case builds and
    closes exactly one provider, as it always did.
    """
    settings = settings_store.current
    if not settings.uses_separate_transcription_provider:
        yield None
        return

    try:
        provider = create_provider(settings_store.transcription_config())
    except ProviderError as exc:
        logger.error("Cannot construct the transcription provider: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Transcription provider is not configured: {exc}",
        ) from exc

    try:
        yield provider
    finally:
        await provider.aclose()


async def get_analyzer(
    provider: Annotated[AIProvider, Depends(get_provider)],
    transcriber: Annotated[AIProvider | None, Depends(get_transcriber)],
) -> CallAnalyzer:
    """The call-analysis pipeline, bound to this request's providers and rubric.

    The rubric is resolved here, once per request, rather than inside the
    report stage — so an activation landing mid-analysis cannot change the
    policy the call in flight is being scored against.
    """
    return CallAnalyzer(provider, transcriber, rubric=await rubrics.active_body())


async def require_admin(
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    """Gate the endpoints that change configuration, when a token is set.

    ``POST /settings`` rewrites the provider, the API key and the base URL for
    every subsequent request, and the rubric endpoints change how every future
    call is scored. Set ``HOWLX_ADMIN_TOKEN`` to require
    ``Authorization: Bearer <token>`` on all of them.

    With no token set they stay open, because the service is not published to
    the host and the web app only forwards them to administrators; requiring
    one unconditionally would lock people out of a local stack. Startup logs
    which endpoints are open.
    """
    if not environment.admin_token:
        return

    expected = f"Bearer {environment.admin_token}"
    # Constant-time, so response timing does not leak how much of a guess matched.
    if not hmac.compare_digest((authorization or "").encode(), expected.encode()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Admin token required",
            headers={"WWW-Authenticate": "Bearer"},
        )


def admin_gated_routes(routers: Iterable[APIRouter]) -> list[str]:
    """``"METHOD /path"`` for every route that depends on :func:`require_admin`.

    Read off the routers rather than written down, so the startup warning
    about an unset token always names the endpoints it actually leaves open.
    """

    def gated(dependant: Dependant) -> bool:
        return any(
            dep.call is require_admin or gated(dep) for dep in dependant.dependencies
        )

    found: list[str] = []
    for router in routers:
        for route in router.routes:
            if isinstance(route, APIRoute) and gated(route.dependant):
                found.extend(f"{method} {route.path}" for method in sorted(route.methods))
    return found


SettingsDep = Annotated[RuntimeSettings, Depends(get_settings)]
ProviderDep = Annotated[AIProvider, Depends(get_provider)]
AnalyzerDep = Annotated[CallAnalyzer, Depends(get_analyzer)]
AdminDep = Annotated[None, Depends(require_admin)]
