"""The cheap probes: liveness, and whether Postgres is reachable."""

from __future__ import annotations

import httpx
import pytest

from app.main import create_app
from app.storage import db


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as http:
        yield http


async def test_liveness_needs_nothing(client):
    response = await client.get("/")
    assert response.status_code == 200


async def test_a_reachable_database_is_200(client, monkeypatch):
    async def select_one(sql, *args):
        return 1

    monkeypatch.setattr(db, "fetch_value", select_one)

    response = await client.get("/health/db")

    assert response.status_code == 200
    assert response.json() == {"database": "ok"}


async def test_an_unreachable_database_is_503_and_says_nothing_else(client, monkeypatch):
    async def refuse(sql, *args):
        raise OSError("connection refused")

    monkeypatch.setattr(db, "fetch_value", refuse)

    response = await client.get("/health/db")

    assert response.status_code == 503
    assert response.json() == {"database": "unreachable"}


async def test_the_old_data_returning_probe_is_gone(client):
    assert (await client.get("/testdb")).status_code == 404
