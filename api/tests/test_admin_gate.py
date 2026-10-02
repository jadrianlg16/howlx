"""The optional admin token, and which endpoints it guards.

The startup warning used to name two endpoints while seven were gated, so an
operator reading the log underestimated what an unset token leaves open. The
list is now read off the routing table; these tests pin what it contains and
that the gate itself behaves.
"""

from __future__ import annotations

import httpx
import pytest
from fastapi import HTTPException

from app.config import environment
from app.dependencies import admin_gated_routes, require_admin
from app.main import ROUTERS, create_app

#: Every endpoint that changes the AI configuration or the scoring rubric.
CONFIGURATION_WRITES = {
    "POST /settings",
    "POST /providers/models",
    "POST /test_provider",
    "POST /rubric",
    "POST /rubric/{version_id}/validate",
    "POST /rubric/{version_id}/activate",
    "POST /rubric/deactivate",
}


def test_every_configuration_write_is_gated():
    assert set(admin_gated_routes(ROUTERS)) == CONFIGURATION_WRITES


def test_reads_are_not_gated():
    assert not any(route.startswith("GET ") for route in admin_gated_routes(ROUTERS))


class TestRequireAdmin:
    async def test_open_when_no_token_is_configured(self, monkeypatch):
        monkeypatch.setattr(environment, "admin_token", "")
        await require_admin(None)

    async def test_accepts_the_configured_bearer_token(self, monkeypatch):
        monkeypatch.setattr(environment, "admin_token", "s3cret")
        await require_admin("Bearer s3cret")

    @pytest.mark.parametrize("header", [None, "", "s3cret", "Bearer wrong", "Bearer s3cret "])
    async def test_rejects_anything_else(self, monkeypatch, header):
        monkeypatch.setattr(environment, "admin_token", "s3cret")
        with pytest.raises(HTTPException) as excinfo:
            await require_admin(header)
        assert excinfo.value.status_code == 401

    async def test_the_gate_runs_before_the_handler(self, monkeypatch):
        """Over HTTP, an unauthenticated write is refused before it can reach
        the database: no Postgres is running here, so a 401 rather than a
        connection error proves the handler never ran."""
        monkeypatch.setattr(environment, "admin_token", "s3cret")
        transport = httpx.ASGITransport(app=create_app())

        async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
            assert (await client.post("/rubric/deactivate")).status_code == 401
            wrong = {"Authorization": "Bearer nope"}
            assert (await client.post("/rubric/deactivate", headers=wrong)).status_code == 401
