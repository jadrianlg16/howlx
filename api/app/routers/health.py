"""Liveness, readiness, and a deliberately expensive provider probe."""

from __future__ import annotations

import logging

from fastapi import APIRouter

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


@router.get("/testdb")
async def test_database() -> list[dict[str, object]]:
    """Return recent calls, to confirm database connectivity from the API.

    Bounded, unlike the original ``SELECT * FROM CALLS`` — that streamed every
    row in the table over HTTP, which is fine on a seeded demo and not fine on
    a real database.
    """
    return await db.fetch(
        "SELECT id, name, date, duration, satisfaction, type "
        "FROM calls ORDER BY id DESC LIMIT 50"
    )
