"""How much text fits in front of a model, and how to split what does not.

Stdlib only, and deliberately at the top level rather than inside ``providers``
or ``services``: both need it, and ``services`` already depends on
``providers``, so putting it in either direction would either duplicate the
maths or close an import loop.

Why this exists at all.

A local runtime does not refuse an over-long prompt — it truncates and answers
anyway. On a 90-minute call that means the report is written from the tail of
the conversation, with no error anywhere and a confident tone. Every number
here exists to make that impossible: measure the prompt, ask for a window that
holds it, and when no window can, split on turn boundaries rather than letting
the runtime cut wherever it lands.

The second reason is speed, and it is not obvious. A KV cache is allocated for
the window you *declare*, not the tokens you use, so an oversized window is a
permanent tax. Measured on an 8 GB GPU with llama3.1:8b, same 698-token
prompt: 42.8 tok/s at num_ctx=4096 (model wholly on the GPU) against 22.9 tok/s
at num_ctx=32768, where a third of the model has been pushed to system RAM to
make room for a cache that is 98% empty. Declaring one large window for every
request is the worst of both worlds; deriving it per request is most of the win
in this module.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence

logger = logging.getLogger(__name__)

#: Starting guess for characters per token, before any model has corrected us.
#:
#: Deliberately low, i.e. pessimistic. English prose runs about 4.6 chars/token
#: and Spanish rather less; guessing low over-estimates the token count, which
#: costs a slightly larger window. Guessing high under-estimates it, which
#: costs a silently truncated transcript. The two errors are not comparable.
DEFAULT_CHARS_PER_TOKEN = 3.2

#: Never trust a calibration outside this range — a wild ratio from one odd
#: response should not poison every later estimate.
_MIN_RATIO, _MAX_RATIO = 2.0, 6.0

#: Head-room over the measured requirement, for the tokens we cannot see:
#: chat template markup, tool preambles, and the estimator's own error.
SAFETY_MARGIN = 1.15

#: Windows worth asking a runtime for. Rounding to powers of two matches how
#: llama.cpp sizes its cache and keeps repeated requests on the same allocation
#: instead of reloading the model for every slightly different prompt.
CONTEXT_BUCKETS: tuple[int, ...] = (2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144)

#: Floor. Below this even a short prompt plus its completion does not fit.
MIN_CONTEXT = 2048


class ContextTooSmall(ValueError):
    """The text cannot be made to fit, even at the largest allowed window."""


def estimate_tokens(text: str, *, chars_per_token: float = DEFAULT_CHARS_PER_TOKEN) -> int:
    """Approximate the token count of *text*.

    An approximation because there is no tokeniser here: Ollama exposes none,
    and shipping one per model family would be a large dependency to answer a
    question the runtime already answers for free after the fact — see
    :func:`calibrate`.
    """
    if not text:
        return 0
    return int(len(text) / max(chars_per_token, _MIN_RATIO)) + 1


def calibrate(previous: float, *, characters: int, actual_tokens: int) -> float:
    """Fold a real prompt-token count back into the chars-per-token estimate.

    Ollama returns ``prompt_eval_count``: the true token count of the prompt it
    just processed. Using it means the estimate converges on whatever this
    model does with this operator's language, instead of staying at a guess
    chosen for the worst case.

    Exponentially weighted, so one unusual prompt moves it a little and a
    consistent bias moves it a lot.
    """
    if actual_tokens <= 0 or characters <= 0:
        return previous
    observed = characters / actual_tokens
    if not (_MIN_RATIO <= observed <= _MAX_RATIO):
        logger.debug("Ignoring implausible chars/token ratio %.2f", observed)
        return previous
    return round(previous * 0.7 + observed * 0.3, 3)


def required_context(prompt_tokens: int, output_tokens: int) -> int:
    """Total window a request needs: what goes in, plus what comes out.

    A runtime's context window covers both. Sizing it to the prompt alone leaves
    the completion competing with the input for the same space, which shows up
    as a JSON response that stops mid-array — the exact failure the transcription
    ceiling in ``providers/base.py`` was raised to avoid.
    """
    return int((max(prompt_tokens, 0) + max(output_tokens, 0)) * SAFETY_MARGIN)


def plan_context_window(
    prompt_tokens: int,
    output_tokens: int,
    *,
    ceiling: int | None = None,
    model_max: int | None = None,
) -> int:
    """The window to ask for: the smallest bucket that holds this request.

    ``ceiling`` is the operator's setting — a cap, not a target. It exists
    because the operator knows something this code cannot measure: how much
    VRAM the box has. Asking for more than the hardware holds does not fail, it
    silently moves half the model to the CPU and runs at a third of the speed.

    Raises :class:`ContextTooSmall` when the request does not fit under the
    cap, which is the caller's signal to split the input rather than send it
    and hope.
    """
    needed = max(required_context(prompt_tokens, output_tokens), MIN_CONTEXT)

    limit = min([v for v in (ceiling, model_max) if v], default=0)
    if limit and needed > limit:
        raise ContextTooSmall(f"needs about {needed} tokens of context, limit is {limit}")

    for bucket in CONTEXT_BUCKETS:
        if bucket >= needed and (not limit or bucket <= limit):
            return bucket

    # Past the largest bucket but under the limit: ask for exactly the limit.
    return limit or needed


def usable_input_tokens(window: int, *, reserved_tokens: int, output_tokens: int) -> int:
    """How much of *window* is left for the variable part of a prompt.

    ``reserved_tokens`` is the fixed cost — the system prompt, the rubric, the
    JSON contract — which is charged whether the transcript is one line or ten
    thousand.
    """
    room = int(window / SAFETY_MARGIN) - reserved_tokens - output_tokens
    return max(room, 0)


def split_dialogue(
    lines: Sequence[str],
    *,
    max_tokens: int,
    overlap_lines: int = 2,
    chars_per_token: float = DEFAULT_CHARS_PER_TOKEN,
) -> list[list[str]]:
    """Group *lines* into windows of at most ``max_tokens``, with overlap.

    Splits on line boundaries, which for a rendered transcript means speaker
    turns — a chunk always begins with somebody starting to speak.

    The overlap is not decoration. An exchange that straddles a boundary is
    unintelligible in both halves without it: the customer's complaint lands in
    one chunk and the agent's reply in the next, and neither chunk contains a
    resolution. ``rag.py`` carries one segment of overlap for the same reason,
    at a much smaller chunk size.

    A single line longer than the budget is emitted alone rather than dropped.
    It will be truncated by the runtime, which is bad, but losing it entirely
    is worse and silent.
    """
    if max_tokens <= 0:
        raise ValueError("max_tokens must be positive")

    windows: list[list[str]] = []
    current: list[str] = []
    current_tokens = 0

    for line in lines:
        cost = estimate_tokens(line, chars_per_token=chars_per_token) + 1  # +1 for the newline

        if current and current_tokens + cost > max_tokens:
            windows.append(current)
            # Carry the tail forward so the next window has the run-up to
            # whatever it starts in the middle of.
            carried = current[-overlap_lines:] if overlap_lines else []
            current = list(carried)
            current_tokens = sum(
                estimate_tokens(c, chars_per_token=chars_per_token) + 1 for c in current
            )

        current.append(line)
        current_tokens += cost

    if current:
        windows.append(current)
    return windows


def describe_split(windows: Sequence[Sequence[str]]) -> str:
    """One line for the log and for the operator, so a split is never silent."""
    return (
        f"{len(windows)} windows of "
        f"{', '.join(str(len(w)) for w in windows[:6])}"
        f"{'…' if len(windows) > 6 else ''} lines"
    )


def sample_lines(
    lines: Sequence[str], *, max_tokens: int, chars_per_token: float = DEFAULT_CHARS_PER_TOKEN
) -> list[str]:
    """A representative excerpt, for questions that do not need the whole call.

    Takes from the beginning and the end. Identifying which speaker is the
    agent needs the greeting and the sign-off far more than it needs minute
    forty — sending the whole transcript for that was paying full price for a
    question answerable from a sample.
    """
    if not lines:
        return []

    def cost(line: str) -> int:
        return estimate_tokens(line, chars_per_token=chars_per_token) + 1

    if sum(cost(line) for line in lines) <= max_tokens:
        return list(lines)

    # Two-thirds to the opening, which carries the greeting and the reason for
    # the call; one third to the close, which carries the resolution.
    head_budget = max_tokens * 2 // 3
    tail_budget = max_tokens - head_budget

    head: list[str] = []
    used = 0
    for line in lines:
        if used + cost(line) > head_budget:
            break
        head.append(line)
        used += cost(line)

    tail: list[str] = []
    used = 0
    for line in reversed(lines[len(head) :]):
        if used + cost(line) > tail_budget:
            break
        tail.append(line)
        used += cost(line)
    tail.reverse()

    if not head and not tail:
        # One enormous opening line. Send it and let the runtime decide; an
        # empty sample would silently turn speaker identification into a no-op.
        return [lines[0]]

    return [*head, "[…]", *tail]
