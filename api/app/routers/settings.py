"""Runtime AI configuration, as edited by the admin page."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException

from ..config import RuntimeSettings, environment, settings_store
from ..dependencies import AdminDep
from ..providers import ProviderConfig, ProviderError, ProviderKind, create_provider
from ..providers import describe_providers

logger = logging.getLogger(__name__)

router = APIRouter(tags=["settings"])


@router.get("/settings", response_model=RuntimeSettings)
async def read_settings() -> RuntimeSettings:
    """Return the live configuration, with the API key masked.

    The key used to be returned in full to any unauthenticated caller.
    """
    return settings_store.current.masked()


@router.post("/settings", response_model=RuntimeSettings)
async def update_settings(payload: RuntimeSettings, _: AdminDep) -> RuntimeSettings:
    """Replace the live configuration.

    Guarded by :func:`require_admin` — this rewrites the provider and
    credentials used by every subsequent request.
    """
    # An empty or masked api_key means "leave it alone". Without this, simply
    # opening the settings page and pressing Save would wipe the stored key,
    # because the form round-trips the masked value it was given.
    incoming = payload.model_copy()
    current = settings_store.current
    if not incoming.api_key or incoming.api_key.startswith("*"):
        incoming.api_key = current.api_key
    # The transcription backend has its own credential, and it round-trips
    # through the same form in the same masked form.
    if not incoming.transcription_api_key or incoming.transcription_api_key.startswith("*"):
        incoming.transcription_api_key = current.transcription_api_key

    try:
        # Construct once up front so a bad combination is rejected here, with a
        # clear message, rather than failing on the next upload.
        provider = create_provider(
            incoming.to_provider_config(
                fallback_api_key=environment.default_api_key_for(incoming.ai_provider)
            )
        )
    except ProviderError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    await provider.aclose()

    # Same for the transcription backend when one is configured separately:
    # finding out it is unusable at save time beats finding out on the next
    # upload, which is minutes of the user's attention.
    if incoming.uses_separate_transcription_provider:
        try:
            transcriber = create_provider(
                incoming.to_transcription_config(
                    fallback_api_key=environment.default_api_key_for(
                        incoming.transcription_provider or incoming.ai_provider
                    )
                )
            )
        except ProviderError as exc:
            raise HTTPException(
                status_code=400, detail=f"Transcription backend: {exc}"
            ) from exc

        if not transcriber.capabilities.audio_transcription:
            await transcriber.aclose()
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Transcription backend '{incoming.transcription_provider}' "
                    "cannot transcribe audio."
                ),
            )

        await transcriber.aclose()
    settings_store.replace(incoming)
    return settings_store.current.masked()


@router.get("/providers")
async def list_providers() -> dict[str, Any]:
    """Describe every selectable provider.

    Capabilities are read off the implementation classes, so the UI cannot
    advertise a feature the code does not have.

    ``providers`` (the plain id list) is kept for the existing admin page;
    ``details`` is the richer payload.
    """
    details = describe_providers()
    return {
        "providers": [d["id"] for d in details],
        "details": details,
        "current": settings_store.current.ai_provider,
    }


@router.post("/test_provider")
async def test_provider(payload: dict[str, Any], _: AdminDep) -> dict[str, Any]:
    """Try a candidate configuration without saving it.

    Backs the "Test connection" button, so the operator finds out a key is
    wrong here rather than on their next upload.
    """
    provider_id = str(payload.get("provider") or payload.get("ai_provider") or "").strip()
    model = str(payload.get("model") or payload.get("llm_model") or "").strip()

    if not provider_id:
        raise HTTPException(status_code=400, detail="A provider is required")
    if not model:
        raise HTTPException(status_code=400, detail="A model is required")

    api_key = str(payload.get("api_key") or "").strip()
    if not api_key or api_key.startswith("*"):
        api_key = settings_store.current.api_key or environment.default_api_key_for(provider_id)

    try:
        kind = ProviderKind(provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Unknown provider {provider_id!r}") from exc

    provider = None
    try:
        provider = create_provider(
            ProviderConfig(
                kind=kind,
                model=model,
                api_key=api_key or None,
                base_url=payload.get("base_url") or None,
            )
        )
        reply = await provider.health_check()
        return {
            "success": True,
            "provider": provider_id,
            "model": model,
            "supports_audio": provider.capabilities.audio_transcription,
            "test_response": reply[:100],
        }
    except ProviderError as exc:
        # A failed test is a 200 with success=false: it is a successful test
        # that produced a negative answer, and the UI renders the reason.
        logger.info("Provider test failed for %s/%s: %s", provider_id, model, exc)
        return {"success": False, "provider": provider_id, "model": model, "error": str(exc)}
    finally:
        if provider is not None:
            await provider.aclose()
