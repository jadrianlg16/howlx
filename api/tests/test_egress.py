"""Where a provider base URL may point (app/providers/egress.py).

The admin settings accepted any base URL and then connected to it from inside
the deployment: ``http://db:5432`` reached the stack's own Postgres, and the
error named the exception, which told a closed port, an open non-HTTP one and
a filtered one apart. These tests pin the rule that replaced that, and check
that it does not cost the local backends this product exists to support.

DNS answers come from the ``offline_dns`` fixture in conftest.py; the only
sockets opened are to listeners these tests start on the loopback interface.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
import socket
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
from settings_table import install_table, make_store

from app import config
from app.main import create_app
from app.providers import ProviderConfig, ProviderError, ProviderKind, create_provider
from app.providers._http import UNREACHABLE, HttpTransport
from app.providers.egress import NOT_ALLOWED, DestinationNotAllowed, EgressPolicy
from app.routers import settings as settings_router

ip = ipaddress.ip_address


class TestTheRule:
    @pytest.mark.parametrize(
        "url",
        ["ftp://host/", "file:///etc/passwd", "gopher://host:70/", "dict://host:11211/", "http://"],
    )
    def test_only_http_and_https_with_a_host(self, url):
        with pytest.raises(DestinationNotAllowed):
            EgressPolicy().check_url_shape(url)

    @pytest.mark.parametrize(
        "url",
        [
            "http://db:5432",
            "http://DB.:5432/",
            "https://web:3000/v1",
            "http://metadata.google.internal/computeMetadata/v1/",
            "http://metadata/",
        ],
    )
    def test_internal_services_and_metadata_by_name(self, url):
        with pytest.raises(DestinationNotAllowed):
            EgressPolicy().check_url_shape(url)

    @pytest.mark.parametrize(
        "address",
        [
            "169.254.169.254",  # AWS, GCP and Azure metadata
            "169.254.170.2",  # ECS task credentials
            "fe80::1",
            "fd00:ec2::254",
            "100.100.100.200",
            "0.0.0.0",
            "::",
            "224.0.0.1",
            "255.255.255.255",
            # The metadata address dressed up as IPv6.
            "::ffff:169.254.169.254",
            "64:ff9b::a9fe:a9fe",
        ],
    )
    def test_link_local_metadata_and_unspecified_addresses(self, address):
        with pytest.raises(DestinationNotAllowed):
            EgressPolicy().check_address(ip(address))

    @pytest.mark.parametrize(
        "address",
        [
            "127.0.0.1",  # Ollama or LM Studio on this machine
            "::1",
            "192.168.65.254",  # host.docker.internal on Docker Desktop
            "172.17.0.1",  # the Docker bridge gateway on Linux
            "10.0.0.5",  # a GPU box on the LAN
            "192.168.1.50",
            "8.8.8.8",  # a hosted provider
        ],
    )
    def test_local_lan_and_public_backends_stay_allowed(self, address):
        EgressPolicy().check_address(ip(address))

    def test_every_refusal_reads_the_same(self):
        messages = set()
        for check in (
            lambda: EgressPolicy().check_url_shape("file:///x"),
            lambda: EgressPolicy().check_url_shape("http://db:5432"),
            lambda: EgressPolicy().check_address(ip("169.254.169.254")),
        ):
            with pytest.raises(DestinationNotAllowed) as caught:
                check()
            messages.add(str(caught.value))
        assert messages == {NOT_ALLOWED}


class TestConfiguration:
    def test_the_defaults_deny_the_compose_services(self, monkeypatch):
        monkeypatch.delenv("PROVIDER_URL_DENY_HOSTS", raising=False)
        monkeypatch.delenv("PROVIDER_URL_DENY_NETWORKS", raising=False)
        policy = EgressPolicy.from_environment()
        assert policy.deny_hosts == {"db", "web"}
        assert policy.deny_networks == ()

    def test_an_empty_variable_keeps_the_defaults(self, monkeypatch):
        # What compose passes for a variable the .env file leaves blank.
        monkeypatch.setenv("PROVIDER_URL_DENY_HOSTS", "")
        assert EgressPolicy.from_environment().deny_hosts == {"db", "web"}

    def test_an_operator_can_close_the_lan(self, monkeypatch):
        monkeypatch.setenv("PROVIDER_URL_DENY_NETWORKS", "10.0.0.0/8, 192.168.0.0/16")
        policy = EgressPolicy.from_environment()
        with pytest.raises(DestinationNotAllowed):
            policy.check_address(ip("10.1.2.3"))
        policy.check_address(ip("127.0.0.1"))

    def test_the_host_list_follows_renamed_services(self, monkeypatch):
        monkeypatch.setenv("PROVIDER_URL_DENY_HOSTS", "postgres,frontend")
        policy = EgressPolicy.from_environment()
        with pytest.raises(DestinationNotAllowed):
            policy.check_host_name("postgres")
        policy.check_host_name("db")

    def test_a_malformed_range_stops_start_up(self, monkeypatch):
        monkeypatch.setenv("PROVIDER_URL_DENY_NETWORKS", "10.0.0.0/33")
        with pytest.raises(ValueError):
            EgressPolicy.from_environment()


class TestResolution:
    async def test_a_denied_service_is_refused_by_its_address_too(self, offline_dns):
        offline_dns["db"] = ["172.18.0.2"]
        with pytest.raises(DestinationNotAllowed):
            await EgressPolicy().resolve_allowed("172.18.0.2", 5432)

    async def test_a_name_with_any_blocked_address_is_refused(self, offline_dns):
        offline_dns["mixed.test"] = ["93.184.216.34", "169.254.169.254"]
        with pytest.raises(DestinationNotAllowed):
            await EgressPolicy().resolve_allowed("mixed.test", 80)

    async def test_a_name_for_the_metadata_address_is_refused_when_saved(self, offline_dns):
        offline_dns["metadata-alias.test"] = ["169.254.169.254"]
        with pytest.raises(DestinationNotAllowed):
            await EgressPolicy().validate("http://metadata-alias.test/")

    async def test_a_name_that_does_not_resolve_yet_can_be_saved(self):
        # The Whisper container is often not running when its URL is entered;
        # the connection-time check covers it whenever it is used.
        await EgressPolicy().validate("http://whisper:8000/v1")


# -- connections -------------------------------------------------------------


def transport(base_url: str) -> HttpTransport:
    return HttpTransport(
        provider="ollama",
        model="m",
        base_url=base_url,
        headers={},
        timeout_seconds=2.0,
        max_retries=0,
    )


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture
def ollama_on_loopback() -> Iterator[str]:
    """A stand-in Ollama on 127.0.0.1 that knows one model."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body = json.dumps({"models": [{"name": "llama3.1:8b"}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


class TestConnections:
    def test_a_refused_scheme_fails_when_the_provider_is_built(self):
        with pytest.raises(ProviderError, match="not allowed"):
            transport("file:///etc/passwd")

    async def test_the_metadata_address_is_never_connected_to(self):
        client = transport("http://169.254.169.254")
        with pytest.raises(ProviderError) as caught:
            await client.get_json("/latest/meta-data/")
        assert NOT_ALLOWED in str(caught.value)
        assert not caught.value.retryable
        await client.aclose()

    async def test_the_check_runs_at_connection_time_not_only_on_save(self, offline_dns):
        # DNS rebinding: a name that passes when the URL is saved and answers
        # with the metadata address when the connection is made.
        client = transport("http://rebind.test")
        offline_dns["rebind.test"] = ["169.254.169.254"]
        with pytest.raises(ProviderError) as caught:
            await client.get_json("/api/tags")
        assert NOT_ALLOWED in str(caught.value)
        await client.aclose()

    async def test_every_way_of_not_connecting_reads_the_same(self):
        # A closed port, and an open one that does not speak HTTP — what
        # Postgres looked like through the old error text.
        async def not_http(reader, writer):
            writer.write(b"E\x00\x00\x00\x08\x00\x00\x00garbage")
            await writer.drain()
            writer.close()

        server = await asyncio.start_server(not_http, "127.0.0.1", 0)
        open_port = server.sockets[0].getsockname()[1]
        messages = []
        try:
            for port in (free_port(), open_port):
                client = transport(f"http://127.0.0.1:{port}")
                with pytest.raises(ProviderError) as caught:
                    await client.get_json("/api/tags")
                messages.append(str(caught.value))
                await client.aclose()
        finally:
            server.close()
            await server.wait_closed()

        assert messages[0] == messages[1]
        assert UNREACHABLE in messages[0]
        for name in ("ConnectError", "RemoteProtocolError", "ReadError", "Timeout"):
            assert name not in messages[0]

    async def test_a_local_backend_still_answers(self, ollama_on_loopback):
        provider = create_provider(
            ProviderConfig(
                kind=ProviderKind.OLLAMA, model="m", base_url=ollama_on_loopback, max_retries=0
            )
        )
        try:
            models = await provider.list_models()
        finally:
            await provider.aclose()
        assert [m.id for m in models] == ["llama3.1:8b"]


# -- the settings endpoints --------------------------------------------------


@pytest.fixture
async def client(monkeypatch):
    install_table(monkeypatch, None)
    store = make_store(monkeypatch)
    monkeypatch.setattr(settings_router, "settings_store", store)
    monkeypatch.setattr(config.environment, "admin_token", "")
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app()), base_url="http://api"
    ) as http:
        yield http, store


class TestTheSettingsEndpoints:
    @pytest.mark.parametrize("base_url", ["http://db:5432", "http://169.254.169.254/latest/"])
    async def test_saving_refuses_it(self, client, base_url):
        http, store = client
        response = await http.post(
            "/settings", json={"ai_provider": "custom", "llm_model": "m", "base_url": base_url}
        )
        assert response.status_code == 400
        assert response.json()["detail"] == NOT_ALLOWED
        assert store.current.base_url is None

    async def test_a_separate_transcription_backend_is_checked_too(self, client):
        http, _ = client
        response = await http.post(
            "/settings",
            json={
                "ai_provider": "ollama",
                "llm_model": "m",
                "transcription_provider": "openai",
                "transcription_model": "whisper-1",
                "transcription_api_key": "k",
                "transcription_base_url": "http://169.254.169.254/v1",
            },
        )
        assert response.status_code == 400
        assert response.json()["detail"] == NOT_ALLOWED

    async def test_the_connection_test_refuses_it(self, client):
        http, _ = client
        response = await http.post(
            "/test_provider",
            json={"provider": "custom", "model": "m", "base_url": "http://db:5432"},
        )
        assert response.status_code == 200
        assert response.json() == {
            "success": False,
            "provider": "custom",
            "model": "m",
            "error": NOT_ALLOWED,
        }

    async def test_model_discovery_refuses_it(self, client):
        http, _ = client
        response = await http.post(
            "/providers/models",
            json={"provider": "ollama", "base_url": "http://169.254.169.254"},
        )
        assert response.status_code == 200
        assert response.json()["error"] == NOT_ALLOWED
        assert response.json()["source"] == "catalogue"

    @pytest.mark.parametrize(
        "base_url",
        [
            "http://host.docker.internal:11434",
            "http://127.0.0.1:11434",
            "http://192.168.1.50:11434",
            "http://whisper:8000/v1",
        ],
    )
    async def test_local_backends_can_be_saved(self, client, base_url):
        http, store = client
        response = await http.post(
            "/settings", json={"ai_provider": "ollama", "llm_model": "m", "base_url": base_url}
        )
        assert response.status_code == 200, response.text
        assert store.current.base_url == base_url

    async def test_discovery_reaches_a_local_backend(self, client, ollama_on_loopback):
        http, _ = client
        response = await http.post(
            "/providers/models", json={"provider": "ollama", "base_url": ollama_on_loopback}
        )
        body = response.json()
        assert body["source"] == "live", body
        assert [m["id"] for m in body["models"]] == ["llama3.1:8b"]
