"""The call-analysis pipeline, behind two doors.

Audio or video in; transcript, speaker labels and a structured report out. The
response shape is consumed by ``main/page.tsx`` and ``analyzeCall/route.ts``,
so it is preserved exactly.

``POST /upload`` runs it synchronously and answers with the finished envelope —
the shape the iOS JWT surface depends on. ``POST /upload/start`` answers
immediately with an id, runs the same pipeline in the background and reports
which stage it is in through ``GET /upload/status/{id}``. Both call
:func:`run_analysis`; they are two doors onto one implementation rather than
two copies, which is how the product ended up with two divergent Gemini call
sites elsewhere.
"""

from __future__ import annotations

import logging
import mimetypes
import os
import tempfile
import uuid
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile

from ..config import TranscriptionEngine, settings_store
from ..dependencies import AnalyzerDep
from ..providers import ProviderConfig, ProviderError, create_provider
from ..services import AnalysisError, CallAnalyzer, NoAudioTrack, apply_speaker_mappings
from ..services import audio as audio_service
from ..services import media as media_service
from ..storage import rubrics, transcripts
from ..tracking import request_tracker

logger = logging.getLogger(__name__)

router = APIRouter(tags=["analysis"])

#: Uploads above this are refused.
#:
#: The old limit was 200MB and existed because the whole file was read into
#: memory before anything else happened. It is streamed to disk now, so the
#: ceiling is about what a video upload should reasonably cost rather than
#: what the process can hold — an hour of 720p screen recording is comfortably
#: several hundred megabytes, and only its audio track is ever sent onward.
#:
#: Configurable because the right number depends on the host, not the code.
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "500")) * 1024 * 1024

#: Streamed in blocks so a large upload never sits in memory in full.
UPLOAD_CHUNK_BYTES = 1024 * 1024


#: The named steps a client can be told about while it waits.
#:
#: Keys are stable wire values; the browser maps them to its own copy.
STAGE_RECEIVING = "receiving"
STAGE_EXTRACTING = "extracting_audio"
STAGE_TRANSCRIBING = "transcribing"
STAGE_SPEAKERS = "identifying_speakers"
STAGE_REPORT = "generating_report"


async def _store_upload(file: UploadFile, temp_path: Path) -> int:
    """Stream the upload to disk, enforcing the ceiling as it goes."""
    uploaded_bytes = 0
    with temp_path.open("wb") as sink:
        while chunk := await file.read(UPLOAD_CHUNK_BYTES):
            uploaded_bytes += len(chunk)
            if uploaded_bytes > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"File is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)}MB.",
                )
            sink.write(chunk)

    if uploaded_bytes == 0:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")

    return uploaded_bytes


async def run_analysis(
    analyzer: CallAnalyzer,
    temp_path: Path,
    *,
    filename: str | None,
    mime_type: str,
    recorded_on: str | None = None,
    on_stage: Callable[[str], None] | None = None,
) -> dict[str, object]:
    """The pipeline itself, independent of how it was invoked.

    Both entry points below call this. Written as one function on purpose: the
    synchronous endpoint and the polled one are two doors onto the same work,
    and the moment they are two copies they start to drift — which is exactly
    the problem the two separate Gemini call sites in this product already
    demonstrate.
    """

    def stage(name: str) -> None:
        if on_stage is not None:
            on_stage(name)

    stage(STAGE_EXTRACTING)
    recorded_at, duration = await audio_service.probe(temp_path, recorded_on=recorded_on)

    # Video in, speech audio out — and a known MIME type either way.
    audio_bytes, provider_mime = await media_service.to_speech_audio(
        temp_path, source_mime=mime_type
    )

    stage(STAGE_TRANSCRIBING)
    transcript = await analyzer.transcribe(audio_bytes, provider_mime)

    stage(STAGE_SPEAKERS)
    # Relabel SPEAKER_00/01 as Agent/Customer where the dialogue allows.
    mappings = await analyzer.identify_speakers(transcript.as_dialogue())
    transcript = apply_speaker_mappings(transcript, mappings)

    stage(STAGE_REPORT)
    report = await analyzer.generate_report(transcript.as_dialogue())
    analysis_parts = analyzer.report_windows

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

    envelope: dict[str, object] = {
        "id": transcript_id,
        "name": filename,
        "date": recorded_at,
        "type": report.category,
        "duration": duration,
        "rating": report.rating,
        "report": report.model_dump(),
        "transcript": segments,
    }

    # Say so when the call was too long to read in one piece.
    #
    # A report assembled from parts is a weaker report than one written from the
    # whole conversation — anything that only shows up by comparing minute five
    # with minute fifty is not visible to it. That is a reasonable trade for
    # being able to analyse a two-hour call at all, and an unreasonable one to
    # make silently, because the report reads identically either way.
    #
    # One part counts too: with a long rubric, a call can fit in a prompt of
    # its own and not in the one that scores it.
    if analyzer.scored_from_notes:
        envelope["analysis_parts"] = analysis_parts
        envelope["scored_from_notes"] = True
        parts = "1 part" if analysis_parts == 1 else f"{analysis_parts} parts"
        envelope["notice"] = (
            f"This call was too long for the configured context window, so it "
            f"was read in {parts} and scored from notes instead of the "
            "transcript. Raise the context window in AI settings, or use a "
            "model with a larger one, to have it read in one pass."
        )

    return envelope


def _reject_unimplemented_engine() -> None:
    settings = settings_store.current
    if settings.transcription_engine is not TranscriptionEngine.ai_provider:
        raise HTTPException(
            status_code=501,
            detail=(
                f"Transcription engine '{settings.transcription_engine.value}' is not implemented"
            ),
        )


def _mime_of(file: UploadFile) -> str:
    return (
        file.content_type
        or mimetypes.guess_type(file.filename or "")[0]
        or "application/octet-stream"
    )


@router.post("/upload")
async def upload_audio(analyzer: AnalyzerDep, file: UploadFile = File(...)) -> dict[str, object]:
    """Transcribe, label speakers, and analyse one call recording.

    Synchronous: the caller waits. Kept because the iOS JWT surface posts here
    and expects the finished envelope in the response.
    """
    _reject_unimplemented_engine()

    mime_type = _mime_of(file)
    handle, temp_name = tempfile.mkstemp(suffix=Path(file.filename or "").suffix, prefix="upload-")
    os.close(handle)
    temp_path = Path(temp_name)

    try:
        await _store_upload(file, temp_path)
        try:
            return await run_analysis(
                analyzer, temp_path, filename=file.filename, mime_type=mime_type
            )
        except NoAudioTrack as exc:
            raise HTTPException(status_code=415, detail=str(exc)) from exc
        except AnalysisError as exc:
            # 502: the request was fine, the upstream model was not. Crucially
            # this no longer stores a placeholder report — a failed analysis
            # used to be persisted with rating 0 and counted in the dashboards.
            logger.error("Analysis failed at the %s stage: %s", exc.stage, exc)
            raise HTTPException(status_code=502, detail=str(exc)) from exc
    finally:
        temp_path.unlink(missing_ok=True)


@router.post("/upload/start")
async def start_upload(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    recorded_on: str | None = Form(None),
) -> dict[str, str]:
    """Accept a recording and return immediately with an id to poll.

    An analysis takes minutes, and until now the browser had nothing to show
    for that but a spinner — no stage, no sign of life, and no way to tell a
    slow model from a dead one. The upload still has to finish before this
    returns, but everything after it is reported as it happens.
    """
    _reject_unimplemented_engine()

    mime_type = _mime_of(file)
    handle, temp_name = tempfile.mkstemp(suffix=Path(file.filename or "").suffix, prefix="upload-")
    os.close(handle)
    temp_path = Path(temp_name)

    try:
        await _store_upload(file, temp_path)
    except BaseException:
        # Anything, not only a refusal: a full disk or a cancelled request
        # leaves a partial recording that nothing else would ever delete, and
        # on a full disk that is the space the next upload needs.
        temp_path.unlink(missing_ok=True)
        raise

    request_id = request_tracker.create()
    request_tracker.mark_processing(request_id, STAGE_RECEIVING)

    # Configs, not providers.
    #
    # A provider injected as a request dependency is closed when the REQUEST
    # ends, and a background task by definition runs after that — so the task
    # inherited an already-closed HTTP client and died with "Cannot send a
    # request, as the client has been closed". It went unnoticed while
    # everything ran on Gemini, whose SDK-backed aclose() is a no-op; the
    # moment transcription pointed at an HTTP service it failed on the first
    # upload. The task builds and closes its own providers.
    #
    # Snapshotting the config here also preserves the property the request
    # dependency had: a settings change made mid-analysis cannot alter a
    # pipeline that is already running.
    settings = settings_store.current
    background.add_task(
        _analyse_in_background,
        request_id=request_id,
        analysis_config=settings_store.provider_config(),
        transcription_config=(
            settings_store.transcription_config()
            if settings.uses_separate_transcription_provider
            else None
        ),
        temp_path=temp_path,
        filename=file.filename,
        mime_type=mime_type,
        recorded_on=recorded_on,
    )

    return {"request_id": request_id, "status": "processing", "stage": STAGE_RECEIVING}


async def _analyse_in_background(
    *,
    request_id: str,
    analysis_config: ProviderConfig,
    transcription_config: ProviderConfig | None,
    temp_path: Path,
    filename: str | None,
    mime_type: str,
    recorded_on: str | None = None,
) -> None:
    provider = None
    transcriber = None

    try:
        try:
            provider = create_provider(analysis_config)
            if transcription_config is not None:
                transcriber = create_provider(transcription_config)
        except ProviderError as exc:
            request_tracker.mark_failed(request_id, f"Provider is not configured: {exc}")
            return

        # The rubric is read here rather than passed in, because the request
        # that scheduled this task has already returned; reading it now is the
        # closest thing to "the policy in force when the analysis runs".
        analyzer = CallAnalyzer(provider, transcriber, rubric=await rubrics.active_body())

        envelope = await run_analysis(
            analyzer,
            temp_path,
            filename=filename,
            mime_type=mime_type,
            recorded_on=recorded_on,
            on_stage=lambda name: request_tracker.mark_stage(request_id, name),
        )
        request_tracker.mark_completed(request_id, envelope)
    except NoAudioTrack as exc:
        request_tracker.mark_failed(request_id, str(exc))
    except AnalysisError as exc:
        logger.error("Analysis failed at the %s stage: %s", exc.stage, exc)
        request_tracker.mark_failed(request_id, str(exc))
    except Exception as exc:
        logger.exception("Unexpected failure analysing %s", filename)
        request_tracker.mark_failed(request_id, f"Unexpected error: {exc}")
    finally:
        if transcriber is not None:
            await transcriber.aclose()
        if provider is not None:
            await provider.aclose()
        temp_path.unlink(missing_ok=True)


@router.get("/upload/status/{request_id}")
async def upload_status(request_id: str) -> dict[str, object]:
    """Where an analysis started by ``/upload/start`` has got to."""
    tracked = request_tracker.get(request_id)
    if tracked is None:
        raise HTTPException(status_code=404, detail="Unknown or expired analysis id")
    return tracked
