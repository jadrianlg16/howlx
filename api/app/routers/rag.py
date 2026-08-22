"""RAG endpoints — question answering across a selected set of calls.

Two flavours of the same pipeline:

* ``POST /rag_chat`` runs it inline and returns the answer.
* ``POST /rag_chat/start`` plus ``GET /rag_chat/status/{id}`` runs it in the
  background and polls. Embedding a long call on CPU takes tens of seconds, so
  the polling pair exists to avoid a request that appears to hang.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, Field

from ..config import settings_store
from ..dependencies import ProviderDep
from ..providers import ProviderError, create_provider
from ..services import InvalidRequest, RagError, answer_question
from ..tracking import request_tracker

logger = logging.getLogger(__name__)

router = APIRouter(tags=["rag"])


class RagChatRequest(BaseModel):
    """Bounded on both fields.

    Neither had a limit, and 5,000 call ids with a 20,000-character question
    was accepted with a 200. Every selected transcript is fetched, chunked and
    embedded on CPU for each question, so an unbounded id list is unbounded
    work — measured at 0.8s per 120 chunks. The picker offers five calls; the
    ceiling here is four times that.
    """

    question: str = Field(min_length=1, max_length=2_000)
    call_ids: list[str] = Field(default_factory=list, max_length=20)


class RagChatStartResponse(BaseModel):
    request_id: str
    status: str


class RagChatStatusResponse(BaseModel):
    request_id: str
    status: str
    result: dict | None = None
    error: str | None = None


def _validate(req: RagChatRequest) -> None:
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    if not req.call_ids:
        raise HTTPException(status_code=400, detail="At least one call ID must be provided.")


@router.post("/rag_chat")
async def rag_chat(req: RagChatRequest, provider: ProviderDep) -> dict:
    """Answer a question inline."""
    _validate(req)
    try:
        answer = await answer_question(req.question, req.call_ids, provider)
    except InvalidRequest as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RagError as exc:
        # A real status code. This used to return 200 with the error text in
        # the `answer` field, so the UI rendered a failure as a chat reply.
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return answer.to_dict()


@router.post("/rag_chat/start", response_model=RagChatStartResponse)
async def start_rag_chat(req: RagChatRequest, background_tasks: BackgroundTasks) -> dict:
    """Kick off a question in the background and return a polling id."""
    _validate(req)
    request_id = request_tracker.create()
    background_tasks.add_task(_run_in_background, request_id, req.question, req.call_ids)
    return {"request_id": request_id, "status": request_tracker.get(request_id)["status"]}


async def _run_in_background(request_id: str, question: str, call_ids: list[str]) -> None:
    """Background worker for the polling flow.

    Builds its own provider: the request-scoped dependency is already closed by
    the time this runs, since FastAPI background tasks execute after the
    response has been sent.
    """
    provider = None
    try:
        request_tracker.mark_processing(request_id)
        provider = create_provider(settings_store.provider_config())
        answer = await answer_question(question, call_ids, provider)
        request_tracker.mark_completed(request_id, answer.to_dict())
    except (RagError, ProviderError) as exc:
        logger.error("Background RAG request %s failed: %s", request_id, exc)
        request_tracker.mark_failed(request_id, str(exc))
    except Exception as exc:  # noqa: BLE001 - a background task must never escape
        logger.exception("Background RAG request %s crashed", request_id)
        request_tracker.mark_failed(request_id, f"Unexpected error: {exc}")
    finally:
        if provider is not None:
            await provider.aclose()


@router.get("/rag_chat/status/{request_id}", response_model=RagChatStatusResponse)
async def rag_chat_status(request_id: str) -> dict:
    """Poll a background request."""
    status = request_tracker.get(request_id)
    if status is None:
        raise HTTPException(status_code=404, detail="Request not found.")
    return status
