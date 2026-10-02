"""Retrieval: id parsing, transcript decoding, chunking, citation numbering,
ranking and the answer pipeline.

Most of the parsing and numbering cases were measured failing against the
running service before they were fixed, so they are regression tests rather
than speculation. No database and no embedding model: both are faked.
"""

from __future__ import annotations

import json

import numpy as np
import pytest

from app.services import rag


class TestParseCallId:
    @pytest.mark.parametrize("raw,expected", [(1, 1), ("1", 1), ("call-1", 1), (" 7 ", 7)])
    def test_accepts_the_forms_the_ui_sends(self, raw, expected):
        assert rag.parse_call_id(raw) == expected

    @pytest.mark.parametrize("raw", ["1; DROP TABLE calls", "1e3", "call-", None, 1.5, ""])
    def test_rejects_anything_that_is_not_an_integer(self, raw):
        with pytest.raises(rag.InvalidRequest):
            rag.parse_call_id(raw)

    @pytest.mark.parametrize("raw", [0, -5, "-5", "0", 2_147_483_648, "9" * 30])
    def test_rejects_ids_no_row_can_have(self, raw):
        """An out-of-range id used to reach asyncpg and come back a 500."""
        with pytest.raises(rag.InvalidRequest):
            rag.parse_call_id(raw)

    def test_rejects_a_bool(self):
        """bool subclasses int, so True silently meant call 1."""
        with pytest.raises(rag.InvalidRequest):
            rag.parse_call_id(True)


class TestDecodeTranscript:
    def test_accepts_the_three_stored_shapes(self):
        segment = {"speaker": "A", "text": "hola", "start": 0, "end": 1}
        for raw in (
            [segment],
            {"segments": [segment]},
            "TRANSCRIPT: " + json.dumps([segment]),
            json.dumps([segment]),
        ):
            assert len(rag._decode_transcript(raw, 1)) == 1

    @pytest.mark.parametrize(
        "raw", [None, "", "not json at all", ["just a string"], {"segments": 5}]
    )
    def test_skips_what_it_cannot_read(self, raw):
        assert rag._decode_transcript(raw, 1) == []

    def test_a_non_numeric_timing_loses_the_timestamp_not_the_words(self):
        """This raised straight out of fetch_transcripts, so one bad segment in
        one call turned every question spanning it into a 500 — while the
        docstring promised such calls were logged and skipped."""
        segments = rag._decode_transcript(
            [{"speaker": "A", "text": "hola", "start": "inicio", "end": None}], 1
        )
        assert len(segments) == 1
        assert segments[0]["text"] == "hola"
        assert segments[0]["start"] == 0.0

    def test_a_segment_with_no_text_is_dropped(self):
        assert rag._decode_transcript([{"speaker": "A", "text": "   "}], 1) == []


class TestChunking:
    @pytest.mark.parametrize("count", [0, 1, 2, 3, 4, 5, 6, 7, 10, 50])
    def test_every_segment_lands_in_a_chunk(self, count):
        segments = [
            {"speaker": "A", "text": f"linea {i}", "start": float(i), "end": float(i) + 1}
            for i in range(count)
        ]
        chunks = rag.chunk_transcript(1, segments)

        covered: set[int] = set()
        for chunk in chunks:
            covered.update(range(chunk.start_segment, chunk.end_segment + 1))
        assert covered == set(range(count))

    def test_chunks_are_distinct(self):
        segments = [
            {"speaker": "A", "text": f"linea {i}", "start": float(i), "end": float(i) + 1}
            for i in range(10)
        ]
        texts = [c.text for c in rag.chunk_transcript(1, segments)]
        assert len(texts) == len(set(texts))


class TestCitationNumbering:
    def test_the_model_and_the_user_see_the_same_list(self):
        """The bug: excerpts were numbered over the retrieved set and the panel
        rendered a filtered one, so "Excerpt 3" pointed at a different excerpt
        than the third thing shown. Dormant only because the old 0.3 threshold
        never fired against measured scores of 0.73-0.84."""
        ranked = [
            rag.Source(
                call_id=1,
                score=0.90,
                segments=[{"speaker": "A", "text": "uno"}],
                start_segment=0,
                end_segment=0,
            ),
            rag.Source(
                call_id=1,
                score=0.20,
                segments=[{"speaker": "A", "text": "dos"}],
                start_segment=1,
                end_segment=1,
            ),
            rag.Source(
                call_id=1,
                score=0.85,
                segments=[{"speaker": "A", "text": "tres"}],
                start_segment=2,
                end_segment=2,
            ),
        ]

        shown = [s for s in ranked if s.score >= rag.MIN_SOURCE_SCORE]
        blocks = rag._context_blocks(shown)

        assert len(blocks) == len(shown)
        for index, source in enumerate(shown, start=1):
            assert f"[Excerpt {index} " in blocks[index - 1]
            assert source.segments[0]["text"] in blocks[index - 1]

    def test_excerpt_numbers_start_at_one_and_run_consecutively(self):
        sources = [
            rag.Source(
                call_id=1,
                score=0.9,
                segments=[{"speaker": "A", "text": str(i)}],
                start_segment=i,
                end_segment=i,
            )
            for i in range(4)
        ]
        blocks = rag._context_blocks(sources)
        assert [b.splitlines()[0] for b in blocks] == [
            f"[Excerpt {i} — Call 1]" for i in range(1, 5)
        ]


class TestAnswerQuestion:
    """The whole pipeline, with the database and the embedding model faked.

    Each passage vector is a unit vector along its own axis and the query is a
    chosen mix of them, so the cosine score of every chunk is set by the test
    rather than by a model.
    """

    @pytest.fixture
    def pipeline(self, monkeypatch):
        def install(transcripts: dict[int, list[dict]], scores: list[float]):
            async def fake_fetch(call_ids):
                return transcripts

            async def fake_passages(texts):
                return np.eye(len(texts), dtype=np.float32)

            async def fake_query(text):
                return np.array(scores, dtype=np.float32)

            monkeypatch.setattr(rag, "fetch_transcripts", fake_fetch)
            monkeypatch.setattr(rag.embeddings, "embed_passages", fake_passages)
            monkeypatch.setattr(rag.embeddings, "embed_query", fake_query)

        return install

    @staticmethod
    def _segments(count: int) -> list[dict]:
        return [
            {"speaker": "A", "text": f"linea {i}", "start": float(i), "end": float(i) + 1}
            for i in range(count)
        ]

    async def test_no_transcripts_is_an_answer_and_costs_no_model_call(
        self, pipeline, fake_provider
    ):
        pipeline({}, [])
        provider = fake_provider(responses=["should not be used"])

        result = await rag.answer_question("¿Qué pasó?", ["1"], provider)

        assert result.answer == rag.NO_TRANSCRIPTS_ANSWER
        assert result.sources == []
        assert provider.text_calls == []

    async def test_weak_matches_still_reach_the_model(self, pipeline, fake_provider):
        """Every score under the floor: the best chunk is handed over and the
        model, told to say when the excerpts do not answer, decides."""
        # Five segments chunk into two windows: [0-2] and [2-4].
        pipeline({1: self._segments(5)}, [0.1, 0.3])
        provider = fake_provider(responses=["Los fragmentos no lo dicen."])

        result = await rag.answer_question("¿Qué pasó?", ["1"], provider)

        assert len(provider.text_calls) == 1
        assert [s.start_segment for s in result.sources] == [2]
        assert "linea 4" in provider.text_calls[0]["prompt"]
        assert result.answer == "Los fragmentos no lo dicen."

    async def test_sources_below_the_floor_are_dropped_and_the_rest_ranked(
        self, pipeline, fake_provider
    ):
        # Seven segments chunk into three windows: [0-2], [2-4], [4-6].
        pipeline({1: self._segments(7)}, [0.6, 0.2, 0.9])
        provider = fake_provider(responses=["ok"])

        result = await rag.answer_question("¿Qué pasó?", ["1"], provider)

        assert [s.start_segment for s in result.sources] == [4, 0]
        prompt = provider.text_calls[0]["prompt"]
        assert "[Excerpt 1 — Call 1]" in prompt
        assert "[Excerpt 2 — Call 1]" in prompt
        assert "[Excerpt 3" not in prompt

    async def test_a_provider_failure_is_raised_not_answered(self, pipeline):
        from app.providers import ProviderError

        class Failing:
            async def generate_text(self, *args, **kwargs):
                raise ProviderError("quota", provider="google")

        pipeline({1: self._segments(2)}, [0.9])

        with pytest.raises(rag.RagError):
            await rag.answer_question("¿Qué pasó?", ["1"], Failing())

    async def test_top_k_below_one_is_a_programming_error(self, fake_provider):
        with pytest.raises(ValueError):
            await rag.answer_question("¿Qué pasó?", ["1"], fake_provider(), top_k=0)


class TestRanking:
    def test_top_k_of_zero_ranks_nothing(self):
        vectors = np.eye(3, dtype=np.float32)
        assert rag.embeddings.rank_by_similarity(vectors[0], vectors, top_k=0) == []

    def test_best_first(self):
        vectors = np.eye(3, dtype=np.float32)
        query = np.array([0.2, 0.9, 0.5], dtype=np.float32)
        ranked = rag.embeddings.rank_by_similarity(query, vectors, top_k=2)
        assert [index for index, _ in ranked] == [1, 2]
