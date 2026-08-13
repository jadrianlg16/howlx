"""The small static HTML pages the service serves for its own tooling."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

router = APIRouter(tags=["pages"])

#: Resolved from this file rather than the working directory. The originals
#: were relative paths, so they only worked when the process happened to start
#: in the right place.
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


def _page(filename: str) -> FileResponse:
    path = STATIC_DIR / filename
    if not path.is_file():
        # 404, not the 500 the old FileResponse-on-a-missing-path produced,
        # which read like a server fault rather than a missing page.
        raise HTTPException(status_code=404, detail=f"{filename} is not available")
    return FileResponse(path)


@router.get("/rag", include_in_schema=False)
def rag_ui() -> FileResponse:
    return _page("rag_chat.html")


@router.get("/rag_polling", include_in_schema=False)
def rag_polling_ui() -> FileResponse:
    return _page("rag_chat_polling.html")


@router.get("/settings_ui", include_in_schema=False)
def settings_ui() -> FileResponse:
    # The original served "settings.html", which does not exist — the file on
    # disk is settings_ui.html, so this route was a guaranteed error.
    return _page("settings_ui.html")
