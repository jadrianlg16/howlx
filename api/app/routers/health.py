"""Liveness, database reachability, and a deliberately expensive provider probe."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Response, status

from ..dependencies import ProviderDep, SettingsDep
from ..providers import ProviderError
from ..storage import db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


@router.get("/")
async def root() -> dict[str, str]:
    """Cheap liveness probe. This is what the container healthcheck uses."""
    return {"message": "Audio Analysis API ready with AI Provider support."}


@router.get("/health")
async def health_check(provider: ProviderDep, settings: SettingsDep) -> dict[str, object]:
    """Round-trip the configured model to prove the credentials work.

    This spends real API quota on every call, so it must never be wired into a
    container healthcheck or a polling monitor — use ``GET /`` for that. It
    exists for the admin page's "Test connection" button.

    Always returns 200: it reports health rather than asserting it, so a
    monitoring tool sees the body rather than a transport error.
    """
    payload: dict[str, object] = {
        "provider": settings.ai_provider,
        "model": settings.llm_model,
    }
    try:
        reply = await provider.health_check()
        return {
            **payload,
            "status": "healthy",
            "supports_audio": provider.capabilities.audio_transcription,
            "test_response": reply[:50] if reply else "No response",
        }
    except ProviderError as exc:
        logger.warning("Provider health check failed: %s", exc)
        return {**payload, "status": "unhealthy", "error": str(exc)}


@router.get("/health/db")
async def database_health(response: Response) -> dict[str, str]:
    """Whether the API can reach Postgres: 200 if it can, 503 if it cannot.

    Answers with a status and nothing else. Its predecessor, ``GET /testdb``,
    proved connectivity by returning the fifty most recent calls, which is
    customer data on an endpoint with no authentication of its own.
    """
    if await db.healthy():
        return {"database": "ok"}
    response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {"database": "unreachable"}
