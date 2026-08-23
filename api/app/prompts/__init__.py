"""Prompt text and prompt builders.

Import the templates module and call its builders::

    from app.prompts import templates
    prompt = templates.report_prompt(transcript)
"""

from . import templates
from .templates import (
    OBSERVATIONS_SYSTEM_PROMPT,
    RAG_SYSTEM_PROMPT,
    REPORT_SYSTEM_PROMPT,
    SPEAKER_SYSTEM_PROMPT,
    TRANSCRIPTION_SYSTEM_PROMPT,
    observations_prompt,
    rag_answer_prompt,
    report_from_observations_prompt,
    report_prompt,
    speaker_attribution_prompt,
    speaker_mapping_prompt,
)

__all__ = [
    "OBSERVATIONS_SYSTEM_PROMPT",
    "RAG_SYSTEM_PROMPT",
    "REPORT_SYSTEM_PROMPT",
    "SPEAKER_SYSTEM_PROMPT",
    "TRANSCRIPTION_SYSTEM_PROMPT",
    "observations_prompt",
    "rag_answer_prompt",
    "report_from_observations_prompt",
    "report_prompt",
    "speaker_attribution_prompt",
    "speaker_mapping_prompt",
    "templates",
]
