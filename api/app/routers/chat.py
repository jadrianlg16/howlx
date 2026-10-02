"""``POST /chat`` — the per-call assistant.

Answers questions about one already-analysed call, grounded in its cached
report and transcript.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..dependencies import ProviderDep
from ..providers import Message, ProviderError, Role
from ..storage import transcripts
from ..storage.transcripts import TranscriptNotFound

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    transcript_id: str
    messages: list[ChatMessage] = Field(default_factory=list)


def _build_context(cached: dict) -> str:
    """Render the cached analysis into a system prompt.

    Everything the assistant is allowed to know about the call goes here, so it
    answers from the record rather than from general knowledge.
    """
    report = cached.get("report_data") or {}
    transcript = cached.get("full_transcript_text") or "\n".join(
        f"{seg.get('speaker', 'UNKNOWN')}: {seg.get('text', '')}"
        for seg in cached.get("diarized_transcript") or []
    )

    def listed(key: str) -> str:
        value = report.get(key)
        if isinstance(value, list):
            return ", ".join(str(v) for v in value)
        return str(value or "")

    return "\n".join(
        [
            "You are assisting with a recorded customer-service call.",
            "Answer using only the report and transcript below. If they do not "
            "contain the answer, say so.",
            "",
            "--- Report ---",
            f"Feedback: {report.get('feedback', '')}",
            f"Key topics: {listed('keyTopics')}",
            f"Emotions: {listed('emotions')}",
            f"Sentiment: {report.get('sentiment', '')}",
            f"Outcome: {report.get('output', '')}",
            f"Risk words: {listed('riskWords')}",
            f"Summary: {report.get('summary', '')}",
            f"Agent rating: {report.get('rating', '')}/5",
            f"Customer satisfaction: {report.get('satisfaction', '')}/10",
            "",
            "--- Transcript ---",
            transcript,
        ]
    )


@router.post("/chat")
async def chat(req: ChatRequest, provider: ProviderDep) -> dict[str, str]:
    """Continue the conversation about one call."""
    try:
        cached = await transcripts.load(req.transcript_id)
    except TranscriptNotFound as exc:
        raise HTTPException(status_code=404, detail="Transcript not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not req.messages:
        raise HTTPException(status_code=400, detail="At least one message is required.")

    # The context is a system message. The previous version also injected a
    # fake assistant turn ("OK - how can I assist?") to work around the Gemini
    # adapter mishandling system prompts; with that fixed, the placeholder is
    # unnecessary and only confused providers that validate turn order.
    messages = [Message(Role.SYSTEM, _build_context(cached))]
    messages += [Message.from_dict(m.model_dump()) for m in req.messages]

    try:
        reply = await provider.generate_chat(messages)
    except ProviderError as exc:
        logger.error("Assistant chat failed: %s", exc)
        raise HTTPException(status_code=503, detail="AI service error.") from exc

    return {"assistant_message": reply.strip() or "Sorry, I have no reply."}
