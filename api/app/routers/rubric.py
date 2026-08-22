"""``/rubric`` — the scoring policy, as versioned, validated configuration.

The rubric says how a call should be judged: what a 5 means, what counts as a
risk word, what this organisation cares about. It was a Python constant, so a
bank and a clinic scored calls identically unless somebody forked the image.

The reason this is more than a settings field is that the report prompt has a
**contract**: its response is validated against ``CallReport``, and a rubric
that argues the model out of that contract turns every upload into a 502. So:

* Versions, not an overwrite. The previous one is one statement away.
* ``POST /rubric/{id}/validate`` runs the candidate against a real transcript,
  parses the response and checks it says something. ``POST
  /rubric/{id}/activate`` refuses anything that has not passed.

The JSON shape itself is generated from the Pydantic model (``prompts/
contract.py``) and is not part of the editable text, so no wording can change
what the response must look like.

One correction to how this was first built, kept because it changes what the
gate is for: a rubric reading "reply in plain prose, not JSON" *passed*. Every
provider advertising ``native_json_mode`` constrains decoding to the schema, so
the response is JSON-shaped whatever the rubric says. Parsing was therefore
close to a tautology on Gemini and OpenAI — and would not be on a local model
without constrained decoding, which is exactly where this feature points. The
gate asks for substance now, not just syntax; see ``_reject_degenerate``.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..dependencies import AdminDep, ProviderDep
from ..prompts import templates
from ..providers import ProviderError
from ..schemas import CallReport
from ..services import AnalysisError, CallAnalyzer
from ..services.rag import fetch_transcripts
from ..storage import rubrics

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/rubric", tags=["rubric"])


#: A two-turn call with a complaint, a resolution and a satisfied close, so a
#: validation run exercises every field the report has to produce — including
#: riskWords, which an entirely pleasant sample would leave empty and untested.
SAMPLE_TRANSCRIPT = """\
Agent: Good morning, thank you for calling support. How can I help?
Customer: I have been charged twice for the same invoice and I am considering
cancelling my contract over this.
Agent: I am sorry about that. I can see the duplicate charge and I am issuing a
refund now; it should reach you in three business days.
Customer: That is a relief, thank you. That resolves it for me.
Agent: Happy to help. I have also added a note so it does not recur.
"""


class RubricDraft(BaseModel):
    body: str = Field(min_length=1, max_length=rubrics.MAX_RUBRIC_CHARS)
    note: str = Field(default="", max_length=500)


class ValidationRequest(BaseModel):
    #: Validate against a real stored call. Omitted, the built-in sample is
    #: used, so this works on a database with no calls in it yet.
    call_id: int | None = None


def _reject_degenerate(report: CallReport) -> None:
    """Fail a report that parses but says nothing.

    Parsing alone turned out to be a weak test. Every provider that advertises
    ``native_json_mode`` constrains decoding to the schema, so the response is
    JSON-shaped no matter what the rubric says — a rubric reading "reply in
    plain prose, not JSON" still validated. What a bad rubric can actually
    produce under that constraint is a well-formed report with nothing in it,
    or one that quietly stops filling the fields the product measures.

    So the gate asks for substance, not just syntax. Anything below is a rubric
    that would degrade every analysis after it.
    """
    empty = [
        name
        for name in ("summary", "feedback", "output")
        if not (getattr(report, name) or "").strip()
    ]
    if empty:
        raise AnalysisError(
            "report",
            "the report parsed but came back empty in " + ", ".join(empty),
        )

    if not report.keyTopics:
        raise AnalysisError("report", "the report parsed but listed no key topics")


@router.get("")
async def read_rubric() -> dict:
    """The rubric in force, the built-in default, and every version."""
    return {
        "active_body": await rubrics.active_body(),
        "default_body": templates.DEFAULT_RUBRIC,
        "versions": await rubrics.list_versions(),
        "max_chars": rubrics.MAX_RUBRIC_CHARS,
    }


@router.get("/preview")
async def preview(body: str = "") -> dict[str, str]:
    """The full system prompt a given rubric would produce.

    Editing a fragment of a prompt without seeing the whole thing is how people
    write rubrics that contradict the frame around them.
    """
    return {"system_prompt": templates.report_system_prompt(body or None)}


@router.post("", status_code=201)
async def create_version(draft: RubricDraft, _: AdminDep) -> dict:
    try:
        return await rubrics.create(draft.body, draft.note)
    except rubrics.RubricError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{version_id}/validate")
async def validate_version(
    version_id: int,
    req: ValidationRequest,
    provider: ProviderDep,
    _: AdminDep,
) -> dict:
    """Run this version against a transcript and require a parseable report.

    This is the gate. It is not a spell-check: it spends a real model call,
    because the only question worth answering is whether the wording still
    produces something ``CallReport`` accepts.
    """
    version = await rubrics.get(version_id)
    if version is None:
        raise HTTPException(status_code=404, detail=f"No rubric version {version_id}.")

    transcript = SAMPLE_TRANSCRIPT
    if req.call_id is not None:
        transcripts = await fetch_transcripts([req.call_id])
        segments = transcripts.get(req.call_id)
        if not segments:
            raise HTTPException(
                status_code=400,
                detail=f"Call {req.call_id} has no transcript to validate against.",
            )
        transcript = "\n".join(f"{s['speaker']}: {s['text']}" for s in segments)

    analyzer = CallAnalyzer(provider, rubric=version["body"])

    try:
        report = await analyzer.generate_report(transcript)
        _reject_degenerate(report)
    except AnalysisError as exc:
        # A provider failure is NOT a rubric failure, and telling an operator
        # their wording is broken when the model was rate-limited sends them
        # rewriting something that was fine. `generate_report` wraps every
        # ProviderError into an AnalysisError, so the cause is where the
        # difference lives — this was discovered by hitting a 429 mid-test and
        # being told the rubric had failed validation.
        if isinstance(exc.__cause__, ProviderError):
            raise HTTPException(status_code=502, detail=str(exc.__cause__)) from exc

        # Otherwise: 200 with a verdict, not an error status. The request
        # succeeded and the answer is "this rubric does not work". The operator
        # needs to read why, and an HTTP error would put the reason in a toast
        # and lose it.
        logger.info("Rubric %s failed validation: %s", version_id, exc)
        return {"ok": False, "reason": str(exc), "version": version}
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    updated = await rubrics.mark_validated(version_id, report.model_dump())
    return {"ok": True, "reason": None, "version": updated}


@router.post("/{version_id}/activate")
async def activate_version(version_id: int, _: AdminDep) -> dict:
    try:
        return await rubrics.activate(version_id)
    except rubrics.NotValidated as exc:
        # 409, not 400: the request is well formed and the resource is simply
        # in the wrong state for it.
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except rubrics.RubricError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/deactivate")
async def deactivate(_: AdminDep) -> dict[str, str]:
    """Go back to the rubric the application ships with."""
    await rubrics.deactivate()
    return {"status": "using the built-in rubric"}
