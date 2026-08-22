"""HTTP routing.

One module per area of the API. Each router owns only request parsing,
dependency wiring and response shaping — the work itself lives in ``services``.
"""

from . import analysis, chat, generate, guide, health, pages, rag, rubric, settings

__all__ = ["analysis", "chat", "generate", "guide", "health", "pages", "rag", "rubric", "settings"]
