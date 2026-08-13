"""``POST /upload`` — the call-analysis pipeline.

Audio in; transcript, speaker labels and a structured report out. The response
shape is consumed by ``main/page.tsx`` and ``analyzeCall/route.ts``, so it is
preserved exactly.
"""

from __future__ import annotations

import logging
import mimetypes
import os
import tempfile
import uuid
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile

from ..config import TranscriptionEngine, settings_store
from ..dependencies import AnalyzerDep
from ..services import AnalysisError, apply_speaker_mappings
from ..services import audio as audio_service
from ..storage import transcripts

logger = logging.getLogger(__name__)

router = APIRouter(tags=["analysis"])

#: Uploads above this are rejected rather than buffered. Audio is read fully
#: into memory to hand to the provider, so an unbounded upload is an
#: out-of-memory waiting to happen.
MAX_UPLOAD_BYTES = 200 * 1024 * 1024


@router.post("/upload")
async def upload_audio(analyzer: AnalyzerDep, file: UploadFile = File(...)) -> dict[str, object]:
    """Transcribe, label speakers, and analyse one call recording."""
    settings = settings_store.current
    if settings.transcription_engine is not TranscriptionEngine.ai_provider:
        raise HTTPException(
            status_code=501,
            detail=f"Transcription engine '{settings.transcription_engine.value}' is not implemented",
        )

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(audio_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)}MB.",
        )

    suffix = Path(file.filename or "").suffix
    mime_type = (
        file.content_type
        or mimetypes.guess_type(file.filename or "")[0]
        or "application/octet-stream"
    )

    # The temp file exists only so the metadata probes have a path to read.
    # try/finally guarantees cleanup — the original only deleted it on the
    # success path, so every failed upload leaked a file until the container
    # was recreated.
    handle, temp_name = tempfile.mkstemp(suffix=suffix, prefix="upload-")
    temp_path = Path(temp_name)
    try:
        with os.fdopen(handle, "wb") as sink:
            sink.write(audio_bytes)

        recorded_at, duration = await audio_service.probe(temp_path)

        try:
            transcript = await analyzer.transcribe(audio_bytes, mime_type)
            # Relabel SPEAKER_00/01 as Agent/Customer where the dialogue allows.
            mappings = await analyzer.identify_speakers(transcript.as_dialogue())
            transcript = apply_speaker_mappings(transcript, mappings)
            report = await analyzer.generate_report(transcript.as_dialogue())
        except AnalysisError as exc:
            # 502: the request was fine, the upstream model was not. Crucially
            # this no longer stores a placeholder report — a failed analysis
            # used to be persisted with rating 0 and counted in the dashboards.
            logger.error("Analysis failed at the %s stage: %s", exc.stage, exc)
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        transcript_id = uuid.uuid4().hex
        segments = [segment.model_dump() for segment in transcript.segments]

        try:
            await transcripts.save(
                transcript_id,
                {
                    "diarized_transcript": segments,
                    "full_transcript_text": transcript.as_dialogue(),
                    "report_data": report.model_dump(),
                    # Retained for shape compatibility: the OCI sentiment
                    # integration is gone, and every code path already
                    # hardcoded "N/A".
                    "oci_emotion": "N/A",
                    "oci_aspects": [],
                    "date": recorded_at,
                    "duration": duration,
                },
            )
        except (OSError, ValueError) as exc:
            # The cache only backs the follow-up chat. Losing it should not
            # cost the user an analysis they already paid for.
            logger.warning("Could not cache analysis %s: %s", transcript_id, exc)

        return {
            "id": transcript_id,
            "name": file.filename,
            "date": recorded_at,
            "type": report.category,
            "duration": duration,
            "rating": report.rating,
            "report": report.model_dump(),
            "transcript": segments,
        }
    finally:
        temp_path.unlink(missing_ok=True)
