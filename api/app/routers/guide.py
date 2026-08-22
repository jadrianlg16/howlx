"""``/help`` — questions about the application itself.

Separate from ``/chat`` and ``/rag_chat``, which answer questions about *calls*.
This one answers questions about *HowlX*, grounded in a written guide that
ships with the service, and can offer to navigate to the screen the answer is
about.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..dependencies import ProviderDep
from ..services import guide as guide_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/help", tags=["help"])


class HelpRequest(BaseModel):
    #: A question, not a document. The bound is generous for a sentence and
    #: mean for anything trying to use this as a general-purpose model.
    question: str = Field(min_length=1, max_length=500)


@router.get("/topics")
def topics() -> dict:
    """What the guide covers, so the panel opens with something to click."""
    return {"topics": guide_service.topics(), "actions": guide_service.ACTIONS}


@router.post("/ask")
async def ask(req: HelpRequest, provider: ProviderDep) -> dict:
    try:
        return await guide_service.answer(req.question, provider)
    except guide_service.HelpError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
