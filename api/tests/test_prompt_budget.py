"""Fitting long calls into a local model's window.

The failures these pin are all the same shape and all silent: a runtime given
more text than its window holds does not refuse it, it drops the front and
answers anyway. On a ninety-minute call that produced a confident report about
the last twenty minutes, with nothing in the response, the logs or the database
to say the rest had been discarded.
"""

from __future__ import annotations

import pytest

from app import prompt_budget as budget
from app.providers import ProviderConfig, ProviderKind
from app.providers.ollama import OllamaProvider


def ollama(**kw) -> OllamaProvider:
    return OllamaProvider(ProviderConfig(kind=ProviderKind.OLLAMA, model="llama3.1:8b", **kw))


class TestEstimating:
    def test_longer_text_costs_more(self):
        assert budget.estimate_tokens("x" * 4000) > budget.estimate_tokens("x" * 400)

    def test_empty_is_free(self):
        assert budget.estimate_tokens("") == 0

    def test_the_default_over_estimates_rather_than_under(self):
        # English runs about 4.6 chars/token; guessing 3.2 means we ask for a
        # slightly larger window than needed. The opposite error is a silently
        # truncated transcript, and the two are not comparable.
        assert budget.DEFAULT_CHARS_PER_TOKEN < 4.0

    def test_calibration_moves_towards_the_measured_ratio(self):
        # Ollama returns prompt_eval_count: the true token count of the prompt
        # it just processed. Free, and better than any guess made here.
        moved = budget.calibrate(3.2, characters=4600, actual_tokens=1000)
        assert 3.2 < moved < 4.6

    def test_an_implausible_ratio_is_ignored(self):
        # One odd response must not poison every later estimate.
        assert budget.calibrate(3.2, characters=100, actual_tokens=1) == 3.2

    def test_a_missing_count_is_ignored(self):
        assert budget.calibrate(3.5, characters=1000, actual_tokens=0) == 3.5


class TestPlanningTheWindow:
    def test_a_short_prompt_gets_a_small_window(self):
        # The whole point. A KV cache is allocated for the window you declare,
        # so a two-line prompt in a 32k window pays for 32k of cache it never
        # touches — measured at roughly half the throughput on an 8GB card.
        assert budget.plan_context_window(100, 300, ceiling=32768) <= 2048

    def test_a_long_prompt_gets_a_large_one(self):
        assert budget.plan_context_window(12_000, 4000, ceiling=32768) == 32768

    def test_the_window_covers_output_as_well_as_input(self):
        # A window sized to the prompt alone leaves the completion competing
        # with the input, which shows up as JSON that stops mid-array.
        small = budget.plan_context_window(3000, 100, ceiling=None)
        large = budget.plan_context_window(3000, 8000, ceiling=None)
        assert large > small

    def test_the_ceiling_is_never_exceeded(self):
        assert budget.plan_context_window(1000, 500, ceiling=4096) <= 4096

    def test_not_fitting_is_an_error_not_a_clamp(self):
        # Clamping is what the runtime does on its own, and it is the bug.
        with pytest.raises(budget.ContextTooSmall):
            budget.plan_context_window(60_000, 4000, ceiling=8192)

    def test_the_margin_gives_way_before_a_request_that_fits_is_refused(self):
        # 8,000 tokens fit in 8,192. With the margin they come to 9,200, and
        # refusing them ended the analysis of a call that had been split to
        # size with an estimate that then moved a little.
        assert budget.plan_context_window(4000, 4000, ceiling=8192) == 8192
        with pytest.raises(budget.ContextTooSmall):
            budget.plan_context_window(4200, 4000, ceiling=8192)

    def test_no_ceiling_means_no_error(self):
        # Hosted providers, and a local one the operator has not capped.
        assert budget.plan_context_window(60_000, 4000, ceiling=None) > 60_000


class TestSplitting:
    def make_lines(self, count: int) -> list[str]:
        return [f"Agent: this is turn number {i} of the conversation" for i in range(count)]

    def test_every_line_survives_the_split(self):
        lines = self.make_lines(200)
        windows = budget.split_dialogue(lines, max_tokens=200, overlap_lines=0)
        assert [line for w in windows for line in w] == lines

    def test_windows_respect_the_budget(self):
        windows = budget.split_dialogue(self.make_lines(200), max_tokens=200)
        for window in windows:
            assert budget.estimate_tokens("\n".join(window)) <= 260  # budget + one line

    def test_neighbouring_windows_overlap(self):
        windows = budget.split_dialogue(self.make_lines(200), max_tokens=200, overlap_lines=2)
        # Without it, a complaint lands in one window and the reply in the next
        # and neither window contains an exchange.
        assert windows[0][-2:] == windows[1][:2]

    def test_the_overlap_gives_way_to_the_budget(self):
        # Two long turns carried over plus the next one is more than a window
        # holds, and the provider refuses it.
        lines = [f"Customer: {i} " + "word " * 590 for i in range(8)]
        windows = budget.split_dialogue(lines, max_tokens=2500, overlap_lines=2)

        for window in windows:
            assert sum(budget.estimate_tokens(line) + 1 for line in window) <= 2500
        assert [w[-1] for w in windows][-1] == lines[-1]
        assert {line for w in windows for line in w} == set(lines)

    def test_a_line_larger_than_the_budget_is_kept_not_dropped(self):
        giant = "Agent: " + ("word " * 5000)
        windows = budget.split_dialogue([giant], max_tokens=50)
        assert windows == [[giant]]

    def test_a_zero_budget_is_rejected(self):
        with pytest.raises(ValueError):
            budget.split_dialogue(["a"], max_tokens=0)


class TestSampling:
    def test_a_short_transcript_is_returned_whole(self):
        lines = ["Agent: hello", "Customer: hi"]
        assert budget.sample_lines(lines, max_tokens=1000) == lines

    def test_a_long_one_keeps_both_ends(self):
        lines = [f"Agent: turn {i}" for i in range(400)]
        sample = budget.sample_lines(lines, max_tokens=200)
        # Which speaker is the agent is settled by the greeting and the
        # sign-off, so both ends have to survive; the middle is what goes.
        assert sample[0] == lines[0]
        assert sample[-1] == lines[-1]
        assert "[…]" in sample

    def test_the_sample_respects_its_budget(self):
        lines = [f"Agent: turn {i}" for i in range(400)]
        sample = budget.sample_lines(lines, max_tokens=200)
        assert budget.estimate_tokens("\n".join(sample)) <= 220

    def test_an_empty_transcript_samples_to_nothing(self):
        assert budget.sample_lines([], max_tokens=100) == []

    def with_a_supervisor_in_the_middle(self) -> list[str]:
        lines = [f"SPEAKER_0{i % 2}: this is turn number {i}" for i in range(400)]
        for i in range(180, 220, 4):
            lines[i] = f"SPEAKER_02: I am the supervisor, turn {i}"
        return lines

    def test_a_speaker_heard_only_in_the_middle_is_in_the_sample(self):
        lines = self.with_a_supervisor_in_the_middle()
        assert not any("SPEAKER_02" in line for line in budget.sample_lines(lines, max_tokens=500))

        sample = budget.sample_speakers(lines, max_tokens=500)

        assert sum("SPEAKER_02" in line for line in sample) == budget.LINES_PER_SPEAKER
        assert (sample[0], sample[-1]) == (lines[0], lines[-1])
        assert sum(budget.estimate_tokens(line) + 1 for line in sample) <= 520
        # In the order they were said, with the gaps marked.
        said = [line for line in sample if line != budget.GAP]
        assert said == sorted(said, key=lines.index)
        assert sample.count(budget.GAP) >= 2

    def test_everybody_gets_one_line_before_anybody_gets_two(self):
        lines = [f"SPEAKER_00: this is turn number {i}" for i in range(400)]
        for speaker in range(1, 10):
            for turn in range(3):
                lines[150 + speaker * 5 + turn] = f"SPEAKER_0{speaker}: " + "word " * 100

        sample = budget.sample_speakers(lines, max_tokens=1500)

        assert {line.partition(":")[0] for line in sample} >= {f"SPEAKER_0{i}" for i in range(10)}

    def test_the_sample_is_the_usual_one_when_both_ends_have_everybody(self):
        lines = [f"SPEAKER_0{i % 2}: turn {i}" for i in range(400)]
        assert budget.sample_speakers(lines, max_tokens=200) == budget.sample_lines(
            lines, max_tokens=200
        )


class TestOllamaDerivesItsWindow:
    def test_a_small_prompt_asks_for_a_small_window(self):
        provider = ollama(context_window=32768, max_tokens=300)
        assert provider._options(None, "hello")["num_ctx"] <= 2048

    def test_a_big_prompt_asks_for_a_bigger_one(self):
        provider = ollama(context_window=32768, max_tokens=300)
        small = provider._options(None, "hello")["num_ctx"]
        large = provider._options(None, "x" * 60_000)["num_ctx"]
        assert large > small

    def test_the_operator_ceiling_is_honoured(self):
        provider = ollama(context_window=8192, max_tokens=300)
        assert provider._options(None, "x" * 10_000)["num_ctx"] <= 8192

    def test_an_oversized_prompt_raises_rather_than_being_truncated(self):
        from app.providers import ProviderError

        provider = ollama(context_window=4096, max_tokens=300)
        with pytest.raises(ProviderError):
            provider._options(None, "x" * 200_000)

    def test_no_prompt_leaves_ollama_on_its_own_default(self):
        provider = ollama(context_window=8192, max_tokens=300)
        assert "num_ctx" not in provider._options(None)

    def test_the_system_prompt_counts_towards_the_window(self):
        provider = ollama(context_window=32768, max_tokens=300)
        without = provider._options(None, "hi")["num_ctx"]
        with_system = provider._options(None, "hi", "x" * 40_000)["num_ctx"]
        assert with_system > without

    def test_a_real_token_count_updates_the_estimate(self):
        provider = ollama(context_window=8192, max_tokens=300)
        OllamaProvider._chars_per_token.pop(provider.model, None)
        provider._learn({"prompt_eval_count": 1000}, "x" * 4600)
        assert OllamaProvider._chars_per_token[provider.model] > budget.DEFAULT_CHARS_PER_TOKEN
        OllamaProvider._chars_per_token.pop(provider.model, None)

    @pytest.mark.parametrize(("learned", "assumed"), [(2.6, 2.6), (4.4, 3.2)])
    def test_text_is_split_by_what_was_learned_only_when_it_is_denser(
        self, monkeypatch, learned, assumed
    ):
        # 4.4 was learned from English. The next call may be in Spanish, and a
        # part cut by that measure would not fit.
        provider = ollama(context_window=8192)
        monkeypatch.setitem(OllamaProvider._chars_per_token, provider.model, learned)
        assert provider.chars_per_token == assumed
