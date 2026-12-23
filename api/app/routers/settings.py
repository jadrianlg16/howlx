"""Runtime AI configuration, as edited by the admin page."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException

from ..config import RuntimeSettings, environment, settings_store
from ..credentials import KeyNotAvailable
from ..dependencies import AdminDep
from ..providers import (
    ProviderConfig,
    ProviderError,
    ProviderKind,
    create_provider,
    describe_providers,
    discover_models,
    get_spec,
)
from ..providers._http import without_timing
from ..providers.egress import POLICY, DestinationNotAllowed
from ..providers.openai_compatible import OpenAIProvider
from ..services import context_shortfall

logger = logging.getLogger(__name__)

router = APIRouter(tags=["settings"])


def _settings_view() -> dict[str, Any]:
    """The live configuration as the admin page sees it: keys masked.

    ``available_keys`` says which backends have a key, saved or from the
    environment, so the page can show "key saved" for a provider without the
    key itself ever leaving the service.
    """
    return {
        **settings_store.current.masked().model_dump(mode="json"),
        "available_keys": settings_store.keys.available(),
    }


async def _refused_base_url(base_url: str | None) -> str | None:
    """Why *base_url* may not be used, or None when it may (or is unset).

    The same rule every provider connection enforces (app/providers/egress.py),
    applied up front so a refused address is reported when it is entered
    rather than on the next upload. The message is the same whatever the
    reason; the reason is logged.
    """
    if not base_url:
        return None
    try:
        await POLICY.validate(base_url)
    except DestinationNotAllowed as exc:
        logger.warning("Refused base URL %r: %s", base_url, exc.detail)
        return str(exc)
    return None


@router.get("/settings")
async def read_settings() -> dict[str, Any]:
    """Return the live configuration, with the API keys masked.

    The key used to be returned in full to any unauthenticated caller.
    """
    return _settings_view()


@router.post("/settings")
async def update_settings(payload: RuntimeSettings, _: AdminDep) -> dict[str, Any]:
    """Replace the live configuration.

    Guarded by :func:`require_admin` — this rewrites the provider and
    credentials used by every subsequent request.

    Each key field is resolved for the backend the form selects: a new value is
    a new key for that backend, an empty one keeps its saved key, and a masked
    one must be the mask of that same backend's key. A masked key carried over
    from another provider is refused, so switching provider can never send the
    previous provider's key somewhere else.
    """
    shortfall = context_shortfall(payload.context_window, payload.max_tokens)
    if shortfall:
        raise HTTPException(status_code=400, detail=shortfall)

    await settings_store.ensure_keys_loaded()
    try:
        incoming, new_keys = settings_store.resolve_submission(payload)
    except KeyNotAvailable as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    for base_url in (
        incoming.base_url,
        incoming.transcription_base_url if incoming.uses_separate_transcription_provider else None,
    ):
        refused = await _refused_base_url(base_url)
        if refused:
            raise HTTPException(status_code=400, detail=refused)

    try:
        # Construct once up front so a bad combination is rejected here, with a
        # clear message, rather than failing on the next upload.
        provider = create_provider(incoming.to_provider_config())
    except ProviderError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    await provider.aclose()

    # Same for the transcription backend when one is configured separately:
    # finding out it is unusable at save time beats finding out on the next
    # upload, which is minutes of the user's attention.
    if incoming.uses_separate_transcription_provider:
        if (
            incoming.transcription_provider == ProviderKind.OPENAI.value
            and not (incoming.transcription_model or "").strip()
            and not OpenAIProvider.is_openai(incoming.transcription_base_url)
        ):
            raise HTTPException(
                status_code=400,
                detail=(
                    "Transcription backend: enter the model that server should use. "
                    "Only OpenAI's own address has a default."
                ),
            )

        try:
            transcriber = create_provider(incoming.to_transcription_config())
        except ProviderError as exc:
            raise HTTPException(status_code=400, detail=f"Transcription backend: {exc}") from exc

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

    # Keys are saved only now that the configuration they belong to has been
    # accepted.
    settings_store.apply(incoming, new_keys)

    # The configuration is live either way; whether it *stays* live across a
    # restart is a separate fact, and one the operator has to be told rather
    # than discover. Reported alongside the settings instead of being raised,
    # because failing the request would suggest nothing changed, and something
    # did.
    persisted = await settings_store.persist()

    return {**_settings_view(), "persisted": persisted}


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


@router.post("/providers/models")
async def list_provider_models(payload: dict[str, Any], _: AdminDep) -> dict[str, Any]:
    """Ask a candidate backend which models it can actually serve.

    A POST, not a GET with query parameters, for one reason: the request may
    carry an API key, and a key in a URL is a key in the access log, the
    browser's history and any proxy in between.

    Admin-gated like the rest of this router. Without the gate it would be a
    port scanner: it takes an arbitrary base URL and reports what answered.

    Never 500s on an unreachable backend — a wrong base URL is the single most
    likely reason to press this button, and the operator needs the message next
    to the field, not in a stack trace.
    """
    provider_id = str(payload.get("provider") or payload.get("ai_provider") or "").strip()
    if not provider_id:
        raise HTTPException(status_code=400, detail="A provider is required")

    try:
        kind = ProviderKind(provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Unknown provider {provider_id!r}") from exc

    spec = get_spec(kind)
    base_url = str(payload.get("base_url") or "").strip() or None

    refused = await _refused_base_url(base_url)
    if refused:
        return {
            "provider": provider_id,
            "models": [{"id": name, "label": name} for name in spec.models],
            "source": "catalogue",
            "error": refused,
            "base_url": base_url,
        }

    # The same rule POST /settings applies: a masked key means the key saved
    # for this provider at this address, and nothing else. Without it, this
    # endpoint would send a stored key to whatever base URL it was handed.
    try:
        api_key = settings_store.resolve_key(provider_id, base_url, payload.get("api_key"))
    except KeyNotAvailable as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    result = await discover_models(
        ProviderConfig(
            kind=kind,
            # Listing models does not need one, but ProviderConfig does, and
            # Custom/Claude refuse to construct without their prerequisites.
            model=str(payload.get("model") or spec.default_model or "unknown"),
            api_key=api_key or None,
            base_url=base_url,
            # Discovery is a small GET. Waiting a minute on an unreachable host
            # makes the button feel broken rather than informative.
            timeout_seconds=15.0,
            max_retries=0,
        )
    )
    return {"provider": provider_id, **result}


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

    try:
        kind = ProviderKind(provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Unknown provider {provider_id!r}") from exc

    base_url = payload.get("base_url") or None

    refused = await _refused_base_url(base_url)
    if refused:
        return {"success": False, "provider": provider_id, "model": model, "error": refused}

    # The two limits a request is really made with. The answer is reserved
    # inside the window, so testing one without the other passed configurations
    # under which every report failed. A form that does not send its max tokens
    # is tested with the saved value.
    raw_context = payload.get("context_window")
    context_window = raw_context if isinstance(raw_context, int) else None
    raw_max = payload.get("max_tokens")
    max_tokens = (
        raw_max if isinstance(raw_max, int) and raw_max > 0 else settings_store.current.max_tokens
    )
    shortfall = context_shortfall(context_window, max_tokens)
    if shortfall:
        return {"success": False, "provider": provider_id, "model": model, "error": shortfall}

    try:
        api_key = settings_store.resolve_key(provider_id, base_url, payload.get("api_key"))
    except KeyNotAvailable as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    provider = None
    try:
        provider = create_provider(
            ProviderConfig(
                kind=kind,
                model=model,
                api_key=api_key or None,
                base_url=base_url,
                # Tested with the context window that will actually be used.
                # Without it the probe exercised a configuration nobody runs,
                # and a window the loaded model cannot serve — the one failure
                # a pre-flight check most needs to catch — passed here and
                # failed on the next upload instead.
                context_window=context_window,
                max_tokens=max_tokens,
                timeout_seconds=environment.request_timeout_seconds,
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
        return {
            "success": False,
            "provider": provider_id,
            "model": model,
            "error": without_timing(exc),
        }
    finally:
        if provider is not None:
            await provider.aclose()
