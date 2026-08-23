"""``POST /chat`` — the per-call assistant.

Answers questions about one already-analysed call, grounded in its cached
report and transcript.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import prompt_budget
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


def _build_context(cached: dict, *, transcript_budget: int | None = None) -> str:
    """Render the cached analysis into a system prompt.

    Everything the assistant is allowed to know about the call goes here, so it
    answers from the record rather than from general knowledge.

    ``transcript_budget`` caps the transcript at that many tokens. The report is
    never trimmed — it is small, and it is the part that summarises the whole
    call, so it is exactly what should survive when the transcript cannot. What
    the assistant is missing is stated in the prompt rather than left as a
    silent gap, so it can say "that part is not in front of me" instead of
    answering confidently about a stretch of call it never saw.
    """
    report = cached.get("report_data") or {}
    transcript = cached.get("full_transcript_text") or "\n".join(
        f"{seg.get('speaker', 'UNKNOWN')}: {seg.get('text', '')}"
        for seg in cached.get("diarized_transcript") or []
    )

    trimmed = False
    if transcript_budget and prompt_budget.estimate_tokens(transcript) > transcript_budget:
        lines = prompt_budget.sample_lines(transcript.splitlines(), max_tokens=transcript_budget)
        transcript = "\n".join(lines)
        trimmed = True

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
            (
                "--- Transcript (shortened: this call was too long to show you in "
                "full, so the middle is missing and marked with […]). If the answer "
                "would be in the part you cannot see, say so rather than guessing. ---"
                if trimmed
                else "--- Transcript ---"
            ),
            transcript,
        ]
    )


#: Rough size of the framing and the rendered report, which are charged before
#: any transcript. Generous on purpose: under-reserving here is what pushes the
#: instructions out of the window.
_FIXED_CONTEXT_TOKENS = 900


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

    # A whole transcript plus a growing conversation is unbounded, and against a
    # locally-served window it stopped fitting long before anyone noticed. The
    # runtime truncates from the front, which is where the system message — and
    # therefore "answer only from the record" — lives: the assistant lost its
    # grounding instructions first and its transcript second, and went on
    # answering in the same tone throughout.
    ceiling = getattr(provider.config, "context_window", None)
    budget = None
    if ceiling:
        history = sum(prompt_budget.estimate_tokens(m.content) for m in req.messages)
        budget = prompt_budget.usable_input_tokens(
            ceiling,
            reserved_tokens=_FIXED_CONTEXT_TOKENS + history,
            output_tokens=provider.config.max_tokens,
        )

    # The context is a system message. The previous version also injected a
    # fake assistant turn ("OK - how can I assist?") to work around the Gemini
    # adapter mishandling system prompts; with that fixed, the placeholder is
    # unnecessary and only confused providers that validate turn order.
    messages = [Message(Role.SYSTEM, _build_context(cached, transcript_budget=budget))]
    messages += [Message.from_dict(m.model_dump()) for m in req.messages]

    try:
        reply = await provider.generate_chat(messages)
    except ProviderError as exc:
        logger.error("Assistant chat failed: %s", exc)
        raise HTTPException(status_code=503, detail="AI service error.") from exc

    return {"assistant_message": reply.strip() or "Sorry, I have no reply."}
