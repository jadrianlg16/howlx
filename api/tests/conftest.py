"""Shared fixtures.

No network, no database, no model downloads: every test here runs against
in-memory fakes. That is the point of the refactor — the pipeline used to be
reachable only through a live server, so the old suite required localhost:8000
to be up and patched the OCI SDK in autouse fixtures just to import.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Sequence

import pytest

# The service is a package rooted at api/, so tests import `app.*` exactly as
# the running container does.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.providers.base import (  # noqa: E402
    AIProvider,
    Capabilities,
    Message,
    ProviderConfig,
    ProviderKind,
)


class FakeProvider(AIProvider):
    """Records what it was asked, returns what it was told to.

    Lets a test assert on the exact prompt a service built without spending a
    token or waiting on a network round-trip.
    """

    capabilities = Capabilities(
        audio_transcription=True, native_json_mode=True, system_instructions=True
    )

    def __init__(self, *, responses: Sequence[str] = (), transcript: str = "") -> None:
        super().__init__(
            ProviderConfig(kind=ProviderKind.GOOGLE, model="fake-model", api_key="k")
        )
        self._responses = list(responses)
        self._transcript = transcript
        self.text_calls: list[dict] = []
        self.chat_calls: list[list[Message]] = []

    def _next(self) -> str:
        return self._responses.pop(0) if self._responses else ""

    async def generate_text(self, prompt, *, system_prompt=None, json_mode=False, temperature=None):
        self.text_calls.append(
            {"prompt": prompt, "system_prompt": system_prompt, "json_mode": json_mode}
        )
        return self._next()

    async def generate_chat(self, messages, *, temperature=None):
        self.chat_calls.append(list(messages))
        return self._next()

    async def transcribe_audio(self, audio_data, mime_type, *, system_prompt=None):
        return self._transcript


@pytest.fixture
def fake_provider():
    return FakeProvider


@pytest.fixture
def valid_report() -> dict:
    """A report payload that satisfies CallReport."""
    return {
        "feedback": "Clear and efficient.",
        "keyTopics": ["billing"],
        "emotions": ["calm"],
        "sentiment": "Positive",
        "output": "Resolved on the call.",
        "riskWords": [],
        "summary": "Customer asked about an invoice.",
        "rating": 4,
        "satisfaction": 8,
        "category": "Finance",
    }
