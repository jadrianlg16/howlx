"""Shared fixtures, and the switch for tests that need the embedding model.

No network and no database: the providers, Postgres and the network are
in-memory fakes. The one real dependency is the embedding model, which the
in-app guide's tests load because what they check is retrieval over the real
guide. Those tests carry the ``model`` marker:

* ``pytest`` runs them when the model is already in the local Hugging Face
  cache, with Hugging Face forced offline, and skips them with a reason when
  it is not. A fresh clone with no network therefore passes.
* ``pytest --download-model`` lets them fetch the model (about 130MB) first.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Sequence
from pathlib import Path

import pytest

# The service is a package rooted at api/, so tests import `app.*` exactly as
# the running container does.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.providers.base import (
    AIProvider,
    Capabilities,
    Message,
    ProviderConfig,
    ProviderKind,
)
from app.services.embeddings import DEFAULT_MODEL_NAME


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--download-model",
        action="store_true",
        default=False,
        help=(
            f"let tests marked 'model' download {DEFAULT_MODEL_NAME} (about 130MB) "
            "when it is not already in the local Hugging Face cache"
        ),
    )


def pytest_configure(config: pytest.Config) -> None:
    # Read when huggingface_hub is first imported, which happens lazily, inside
    # the first test that loads the model. Offline, a cached model loads
    # without a single request; --download-model overrides an inherited
    # HF_HUB_OFFLINE=1, such as the API image's.
    os.environ["HF_HUB_OFFLINE"] = "0" if config.getoption("--download-model") else "1"


def _model_is_cached(name: str) -> bool:
    """Whether the model can be loaded without touching the network."""
    if Path(name).is_dir():
        return True
    try:
        from huggingface_hub import snapshot_download

        snapshot_download(name, local_files_only=True)
    except Exception:  # noqa: BLE001 - any failure means "not available offline"
        return False
    return True


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    needs_model = [item for item in items if item.get_closest_marker("model")]
    if not needs_model or config.getoption("--download-model"):
        return
    if _model_is_cached(DEFAULT_MODEL_NAME):
        return

    skip = pytest.mark.skip(
        reason=(
            f"{DEFAULT_MODEL_NAME} is not in the local Hugging Face cache; "
            "run `pytest --download-model` to fetch it (about 130MB)"
        )
    )
    for item in needs_model:
        item.add_marker(skip)


class FakeProvider(AIProvider):
    """Records what it was asked, returns what it was told to.

    Lets a test assert on the exact prompt a service built without spending a
    token or waiting on a network round-trip.
    """

    capabilities = Capabilities(
        audio_transcription=True, native_json_mode=True, system_instructions=True
    )

    def __init__(
        self,
        *,
        responses: Sequence[str] = (),
        transcript: str = "",
        # Overridable so a test can build a provider that cannot hear — the
        # analyst half of a split transcription/analysis setup.
        capabilities: Capabilities | None = None,
    ) -> None:
        super().__init__(ProviderConfig(kind=ProviderKind.GOOGLE, model="fake-model", api_key="k"))
        self._responses = list(responses)
        self._transcript = transcript
        if capabilities is not None:
            self.capabilities = capabilities
        self.text_calls: list[dict] = []
        self.chat_calls: list[list[Message]] = []
        self.transcribe_calls = 0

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
        self.transcribe_calls += 1
        return self._transcript


@pytest.fixture(autouse=True)
def _no_proxy(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep a proxy configured on the machine out of the tests.

    httpx honours HTTP(S)_PROXY, and a proxied request bypasses the in-process
    fake transports the provider tests install, so the same suite would fail
    behind a corporate proxy and pass everywhere else.
    """
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.lower(), raising=False)


@pytest.fixture(autouse=True)
def offline_dns(monkeypatch: pytest.MonkeyPatch) -> dict[str, list[str]]:
    """Answer the provider egress policy's DNS lookups from a table.

    The policy resolves every provider host, and the ``db`` and ``web`` names
    it denies, before connecting; left alone those are real lookups. Here an
    IP literal resolves to itself, ``localhost`` to the loopback address, a
    name a test adds to the returned dict to what it lists, and anything else
    not at all.
    """
    import ipaddress

    from app.providers import egress

    table: dict[str, list[str]] = {"localhost": ["127.0.0.1"]}

    async def resolve(host: str, port: int) -> list:
        literal = host.strip("[]")
        try:
            return [ipaddress.ip_address(literal)]
        except ValueError:
            pass
        if host in table:
            return [ipaddress.ip_address(a) for a in table[host]]
        raise OSError(f"{host!r} does not resolve in the test table")

    monkeypatch.setattr(egress, "_resolve", resolve)
    # A cached lookup from an earlier test must not leak into this one.
    monkeypatch.setattr(egress.POLICY, "_denied_cache", None)
    return table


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
