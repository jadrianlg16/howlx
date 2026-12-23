"""``POST /chat`` — the per-call assistant.

Answers questions about one already-analysed call, grounded in its report and
transcript: the cached ones of a fresh analysis, or the ones a saved call
brings with it (``POST /chat/record``).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import prompt_budget
from ..dependencies import ProviderDep
from ..providers import AIProvider, Message, ProviderError, Role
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


class CallRecord(BaseModel):
    """A saved call, in the shape the cache holds a fresh analysis in."""

    report_data: dict[str, Any] = Field(default_factory=dict)
    diarized_transcript: list[dict[str, Any]] = Field(default_factory=list)


class RecordChatRequest(BaseModel):
    record: CallRecord
    messages: list[ChatMessage] = Field(default_factory=list)


def _transcript_of(cached: dict) -> str:
    return cached.get("full_transcript_text") or "\n".join(
        f"{seg.get('speaker', 'UNKNOWN')}: {seg.get('text', '')}"
        for seg in cached.get("diarized_transcript") or []
    )


def _build_context(
    cached: dict,
    *,
    transcript_budget: int | None = None,
    chars_per_token: float = prompt_budget.DEFAULT_CHARS_PER_TOKEN,
) -> str:
    """Render the cached analysis into a system prompt.

    Everything the assistant is allowed to know about the call goes here, so it
    answers from the record rather than from general knowledge.

    ``transcript_budget`` caps the transcript at that many tokens; None leaves
    it whole and 0 leaves it out. The report is never trimmed — it is small,
    and it is the part that summarises the whole call, so it is exactly what
    should survive when the transcript cannot. What the assistant is missing is
    stated in the prompt rather than left as a silent gap, so it can say "that
    part is not in front of me" instead of answering confidently about a
    stretch of call it never saw.
    """
    report = cached.get("report_data") or {}
    transcript = _transcript_of(cached)

    def cost(text: str) -> int:
        return prompt_budget.estimate_tokens(text, chars_per_token=chars_per_token)

    trimmed = False
    if transcript_budget is not None and cost(transcript) > transcript_budget:
        lines = prompt_budget.sample_lines(
            transcript.splitlines(), max_tokens=transcript_budget, chars_per_token=chars_per_token
        )
        # A sample always has something in it, even when no line fits.
        if len(lines) == 1:
            lines = [prompt_budget.GAP]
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


def _recent(history: list[ChatMessage], *, room: int, cost: Callable[[str], int]) -> int:
    """How many of the last messages fit in *room* tokens, never fewer than one.

    The question being asked is always sent. Before it, whole messages are
    dropped from the oldest, and what is left starts with the user: some
    providers refuse a conversation that opens with the assistant.
    """
    kept = 1
    used = cost(history[-1].content)
    for message in reversed(history[:-1]):
        used += cost(message.content)
        if used > room:
            break
        kept += 1
    while kept > 1 and history[-kept].role.strip().lower() == Role.ASSISTANT.value:
        kept -= 1
    return kept


@router.post("/chat")
async def chat(req: ChatRequest, provider: ProviderDep) -> dict[str, str]:
    """Continue the conversation about one call."""
    try:
        cached = await transcripts.load(req.transcript_id)
    except TranscriptNotFound as exc:
        raise HTTPException(status_code=404, detail="Transcript not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return await _answer(cached, req.messages, provider)


@router.post("/chat/record")
async def chat_about_record(req: RecordChatRequest, provider: ProviderDep) -> dict[str, str]:
    """Continue the conversation about a call read from the database.

    The cache behind ``/chat`` is keyed by the id an upload returned, which the
    ``calls`` table does not keep, so a saved call arrives with its own report
    and transcript. Deciding who may read that call is the web app's job: this
    path is not on its ``/backend/*`` allowlist, so only the route that
    authorizes the caller reaches it.
    """
    return await _answer(req.record.model_dump(), req.messages, provider)


async def _answer(
    record: dict[str, Any], history: list[ChatMessage], provider: AIProvider
) -> dict[str, str]:
    if not history:
        raise HTTPException(status_code=400, detail="At least one message is required.")

    # A whole transcript plus a growing conversation is unbounded, and against a
    # locally-served window it stopped fitting long before anyone noticed. The
    # runtime truncates from the front, which is where the system message — and
    # therefore "answer only from the record" — lives: the assistant lost its
    # grounding instructions first and its transcript second, and went on
    # answering in the same tone throughout.
    ceiling = getattr(provider.config, "context_window", None)
    ratio = provider.chars_per_token
    budget = None
    if ceiling:

        def cost(text: str) -> int:
            return prompt_budget.estimate_tokens(text, chars_per_token=ratio)

        # The framing and this call's own report, measured: reports differ by
        # thousands of characters.
        room = prompt_budget.usable_input_tokens(
            ceiling,
            reserved_tokens=cost(_build_context(record, transcript_budget=0)),
            output_tokens=provider.config.max_tokens,
        )
        # Up to half of what is left belongs to the transcript. A conversation
        # keeps growing, and without a share of its own the call it is about
        # was the first thing to go.
        for_transcript = min(cost(_transcript_of(record)), room // 2)
        kept = _recent(history, room=room - for_transcript, cost=cost)
        if kept < len(history):
            logger.info("Chat: sending the last %d of %d messages", kept, len(history))
        history = history[-kept:]
        budget = max(room - sum(cost(m.content) for m in history), 0)

    # The context is a system message. The previous version also injected a
    # fake assistant turn ("OK - how can I assist?") to work around the Gemini
    # adapter mishandling system prompts; with that fixed, the placeholder is
    # unnecessary and only confused providers that validate turn order.
    context = _build_context(record, transcript_budget=budget, chars_per_token=ratio)
    messages = [Message(Role.SYSTEM, context)]
    messages += [Message.from_dict(m.model_dump()) for m in history]

    try:
        reply = await provider.generate_chat(messages)
    except ProviderError as exc:
        logger.error("Assistant chat failed: %s", exc)
        raise HTTPException(status_code=503, detail="AI service error.") from exc

    return {"assistant_message": reply.strip() or "Sorry, I have no reply."}
