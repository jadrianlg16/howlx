"""``POST /generate`` — one text completion, through the configured provider.

Why this exists at all: the product had **two** AI paths. This service, with a
provider abstraction, retries, capability declarations and schema validation —
and a second one in TypeScript that constructed a Gemini client directly and
called it. Client Insight, the Feedback Manager's coaching summary and the
client resolver all ran on that second path, which meant switching provider in
the admin settings page changed the analysis pipeline and nothing else. Every
improvement to the provider layer — a retry, a new backend, a local model —
reached half the product.

There is no second path now: `smartRecom/services/aiService.ts` posts here.
That is what makes "run everything on a local model" a setting rather than a
half-truth.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..dependencies import ProviderDep
from ..providers import ProviderError

logger = logging.getLogger(__name__)

router = APIRouter(tags=["generate"])

#: Generous, because a Feedback Manager prompt carries a period of metrics and
#: a top-five client table — but bounded, because an unbounded prompt is an
#: unbounded bill.
MAX_FIELD_CHARS = 20_000


class GenerateRequest(BaseModel):
    system_prompt: str = Field(default="", max_length=MAX_FIELD_CHARS)
    context: str = Field(default="", max_length=MAX_FIELD_CHARS)
    question: str = Field(min_length=1, max_length=MAX_FIELD_CHARS)
    json_mode: bool = False
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)


@router.post("/generate")
async def generate(req: GenerateRequest, provider: ProviderDep) -> dict[str, str]:
    """Answer one prompt with the provider the operator configured."""
    prompt = (
        f"Contexto:\n{req.context}\n\nPregunta:\n{req.question}" if req.context else req.question
    )

    try:
        text = await provider.generate_text(
            prompt,
            system_prompt=req.system_prompt or None,
            json_mode=req.json_mode,
            temperature=req.temperature,
        )
    except ProviderError as exc:
        # 502, not 500: the request was fine and the upstream model was not.
        # The caller renders this, so it has to say something true.
        logger.error("Text generation failed: %s", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if not text.strip():
        raise HTTPException(
            status_code=502,
            detail="The model returned no content (often a safety block).",
        )

    return {"text": text}
