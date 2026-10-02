"""HOWLX analysis API — application entry point.

Everything below is wiring. Routes live in :mod:`app.routers`, the work lives
in :mod:`app.services`, and model access goes through :mod:`app.providers`.

This module was 613 lines holding all fifteen routes, the Pydantic models, the
audio metadata probes, mutable global settings and a provider factory. Splitting
it is what makes the rest testable: a router can now be exercised with a stubbed
provider, and a service with no HTTP at all.

Run with a **single worker**. :mod:`app.tracking` keeps background-request state
in process memory, so a second worker would 404 status polls for requests that
are running fine elsewhere.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import environment, settings_store
from .dependencies import admin_gated_routes
from .providers import get_spec
from .routers import analysis, chat, generate, guide, health, pages, rag, rubric, settings
from .services import embeddings
from .storage import db, transcripts

logging.basicConfig(
    level=getattr(logging, environment.log_level, logging.INFO),
    format="%(asctime)s %(levelname)-8s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

#: Every router the service mounts, in registration order.
ROUTERS = tuple(
    module.router
    for module in (health, settings, rubric, analysis, chat, generate, rag, guide, pages)
)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Prepare shared resources on the way up, release them on the way down.

    The embedding model is loaded here rather than on first use so the first
    person to ask a question is not the one who waits for it.
    """
    transcripts.ensure_storage_dir()

    # Before anything reads the configuration: a saved provider must be in
    # force for the first request, not from the second one onwards.
    await settings_store.restore()
    if not settings_store.persistence_available:
        logger.warning(
            "The ai_settings table is unreadable — AI settings will work but will "
            "not survive a restart. Apply db/init/09-ai-settings.sql."
        )

    current = settings_store.current
    logger.info(
        "AI provider: %s / %s (audio via %s)",
        current.ai_provider,
        current.llm_model,
        current.transcription_engine.value,
    )
    # A local runtime is a complete configuration with no key at all, so the
    # warning is scoped to providers that actually need one — it fired on every
    # boot of a working Ollama deployment and told the operator to go fix
    # something that was not broken.
    if not current.effective_api_key and get_spec(current.ai_provider).requires_api_key:
        logger.warning(
            "No API key configured — set GEMINI_API_KEY, or enter one in AI settings. "
            "Transcription, analysis and RAG will fail until you do."
        )
    if not environment.admin_token:
        gated = admin_gated_routes(ROUTERS)
        logger.warning(
            "HOWLX_ADMIN_TOKEN is not set, so %d endpoints that change the AI "
            "configuration or the scoring rubric accept unauthenticated requests: %s. "
            "Acceptable while this service is unpublished and reached only through "
            "the web app; set it before exposing the API directly.",
            len(gated),
            ", ".join(gated),
        )

    if not settings_store.encrypts_keys:
        logger.warning(
            "HOWLX_SECRET_KEY is not set: API keys saved from the AI settings page "
            "are stored unencrypted in the ai_settings table."
        )

    await embeddings.warm_up()

    try:
        yield
    finally:
        await db.close()


def create_app() -> FastAPI:
    """Build the application. A factory, so tests can construct isolated copies."""
    app = FastAPI(
        title="HOWLX Analysis API",
        description=(
            "Transcription, call analysis and retrieval-augmented question "
            "answering for customer-service calls."
        ),
        version="1.0.0",
        lifespan=lifespan,
    )

    # The browser reaches this service same-origin through the Next.js
    # /backend/* rewrite, so no cross-origin request should ever arrive.
    #
    # The previous configuration was allow_origins=["*"] together with
    # allow_credentials=True — a combination browsers reject outright, so it
    # provided no access while looking permissive. Same-origin needs neither.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    for router in ROUTERS:
        app.include_router(router)

    return app


app = create_app()
