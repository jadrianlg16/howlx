"""The per-call assistant: a cached analysis by id, or a saved call by value."""

from __future__ import annotations

from dataclasses import replace
from typing import ClassVar

import httpx
import pytest

from app import prompt_budget
from app.dependencies import get_provider
from app.main import create_app
from app.storage import transcripts

QUESTION = [{"role": "user", "content": "¿Qué pasó?"}]


@pytest.fixture
def provider(fake_provider):
    return fake_provider(responses=["Llegó rota."] * 3)


@pytest.fixture
async def client(provider):
    app = create_app()
    app.dependency_overrides[get_provider] = lambda: provider
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as http:
        yield http


async def test_a_saved_call_is_answered_from_the_record_it_brings(client, provider):
    response = await client.post(
        "/chat/record",
        json={
            "record": {
                "report_data": {"summary": "La jarra llegó rota", "keyTopics": ["Envío"]},
                "diarized_transcript": [{"speaker": "Cliente", "text": "Está rota."}],
            },
            "messages": QUESTION,
        },
    )

    assert response.status_code == 200
    assert response.json() == {"assistant_message": "Llegó rota."}
    context = provider.chat_calls[0][0].content
    assert "La jarra llegó rota" in context
    assert "Cliente: Está rota." in context


async def test_both_doors_build_the_same_context(client, provider, monkeypatch, tmp_path):
    monkeypatch.setattr(transcripts, "STORAGE_DIR", tmp_path)
    record = {
        "report_data": {"summary": "s"},
        "diarized_transcript": [{"speaker": "Agente", "text": "Hola"}],
    }
    await transcripts.save("abc", record)

    await client.post("/chat", json={"transcript_id": "abc", "messages": QUESTION})
    await client.post("/chat/record", json={"record": record, "messages": QUESTION})

    cached, saved = provider.chat_calls
    assert cached[0].content == saved[0].content


async def test_a_question_is_required(client):
    response = await client.post("/chat/record", json={"record": {}, "messages": []})
    assert response.status_code == 400


class TestUnderAContextCeiling:
    """The report, the transcript, the conversation and the answer share one window."""

    CALL: ClassVar[dict] = {
        "report_data": {"summary": "Cobro duplicado"},
        "diarized_transcript": [
            {"speaker": "Agente" if i % 2 else "Cliente", "text": f"Turno {i} de la llamada."}
            for i in range(1500)
        ],
    }

    @pytest.fixture(autouse=True)
    def ceiling(self, provider):
        provider.config = replace(provider.config, context_window=8192)

    @staticmethod
    def conversation(turns: int, length: int = 400) -> list[dict[str, str]]:
        history = []
        for i in range(turns):
            history.append({"role": "user", "content": f"Pregunta {i} ".ljust(length, "x")})
            history.append({"role": "assistant", "content": f"Respuesta {i} ".ljust(length, "x")})
        return [*history, {"role": "user", "content": "¿Y cómo terminó?"}]

    @staticmethod
    def fits(messages) -> bool:
        tokens = sum(prompt_budget.estimate_tokens(m.content) for m in messages)
        return tokens + 4000 <= 8192

    async def ask(self, client, provider, messages, call=None):
        record = {**self.CALL, **(call or {})}
        response = await client.post("/chat/record", json={"record": record, "messages": messages})
        assert response.status_code == 200
        return provider.chat_calls[-1]

    async def test_a_long_conversation_does_not_bring_the_whole_call_back(self, client, provider):
        # With no room left the budget is zero, and zero was read as no limit.
        sent = await self.ask(client, provider, self.conversation(turns=30))
        assert self.fits(sent)

    async def test_the_oldest_messages_go_first_and_the_call_keeps_its_share(
        self, client, provider
    ):
        sent = await self.ask(client, provider, self.conversation(turns=30))
        context, *history = [m.content for m in sent]

        assert history[-1] == "¿Y cómo terminó?"
        assert history[-2].startswith("Respuesta 29")
        assert not any(m.startswith("Pregunta 0 ") for m in history)
        assert sent[1].role.value == "user"
        assert "Turno 0 de la llamada." in context
        assert "Turno 1499 de la llamada." in context

    async def test_a_short_conversation_is_sent_whole(self, client, provider):
        sent = await self.ask(client, provider, self.conversation(turns=3, length=40))
        assert len(sent) == 1 + 7
        assert self.fits(sent)

    async def test_a_long_report_is_charged_for_what_it_is(self, client, provider):
        report = {
            "report_data": {"summary": "s" * 1500, "feedback": "f" * 5500, "output": "o" * 1000}
        }
        sent = await self.ask(client, provider, QUESTION, report)
        assert self.fits(sent)
        assert "s" * 1500 in sent[0].content

    async def test_a_call_with_no_room_for_a_single_line_says_so(self, client, provider):
        one_line = {"diarized_transcript": [{"speaker": "Cliente", "text": "x" * 40_000}]}
        sent = await self.ask(client, provider, QUESTION, one_line)
        assert self.fits(sent)
        assert "shortened" in sent[0].content
