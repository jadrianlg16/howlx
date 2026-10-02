"""Prompt text and prompt builders.

Import the templates module and call its builders::

    from app.prompts import templates
    prompt = templates.report_prompt(transcript)
"""

from . import templates
from .templates import (
    RAG_SYSTEM_PROMPT,
    REPORT_SYSTEM_PROMPT,
    SPEAKER_SYSTEM_PROMPT,
    TRANSCRIPTION_SYSTEM_PROMPT,
    rag_answer_prompt,
    report_prompt,
    speaker_attribution_prompt,
    speaker_mapping_prompt,
)

__all__ = [
    "RAG_SYSTEM_PROMPT",
    "REPORT_SYSTEM_PROMPT",
    "SPEAKER_SYSTEM_PROMPT",
    "TRANSCRIPTION_SYSTEM_PROMPT",
    "rag_answer_prompt",
    "report_prompt",
    "speaker_attribution_prompt",
    "speaker_mapping_prompt",
    "templates",
]
