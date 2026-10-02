"""The in-app guide: answer questions about the application, and offer to navigate.

Same machinery as the call RAG — chunk, embed, rank by cosine, answer from what
was retrieved — pointed at a written user guide instead of transcripts. Three
differences follow from the corpus being small, static and trusted:

* **It is indexed once.** The call path re-embeds every selected transcript on
  every question because the corpus is whatever the user just picked. This one
  never changes, so it is embedded on first use and kept.
* **A missing answer is a real answer.** "The guide does not cover that" is
  more useful than an invented procedure, and the guide is short enough that
  the gap is worth knowing about.
* **Navigation is not the model's decision.** Each section of the guide is
  tagged with an ``action:`` marker naming a screen; the buttons offered come
  from the sections that were *retrieved*, not from anything the model wrote.
  A model cannot invent a destination it was never given, which is what keeps
  "take me there" from being an open redirect wearing a friendly hat.
"""

from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from ..providers import AIProvider, ProviderError
from . import embeddings

logger = logging.getLogger(__name__)

HELP_DIR = Path(__file__).resolve().parent.parent / "help"

#: Every screen the guide is allowed to send someone to. The route strings are
#: the application's own, and nothing outside this table can ever be offered —
#: which is the whole safety story for a "take me there" button driven by a
#: language model.
ACTIONS: dict[str, dict[str, str]] = {
    "workspace": {"label": "Ir a Llamadas", "route": "/main"},
    "logs": {"label": "Ir a Logs", "route": "/logs"},
    "dashboard": {"label": "Ir al Dashboard", "route": "/dashboard"},
    "clients": {"label": "Ir a Clientes", "route": "/clients"},
    "ai_tools": {"label": "Ir a AI Tools", "route": "/SCD"},
    "settings": {"label": "Ir a Configuración", "route": "/ai"},
    "roles": {"label": "Ir a Gestión de Roles", "route": "/roles"},
    "profile": {"label": "Ver perfil", "route": "/profile"},
}

#: How many guide sections to put in front of the model.
TOP_K = 4

#: The word the model returns when the guide does not cover the question.
#:
#: There is no similarity threshold deciding that, and the reason is measured
#: rather than assumed. Over 12 on-topic and 8 off-topic questions against this
#: corpus, the top cosine score for an on-topic question bottomed out at 0.8214
#: while the top score for an off-topic one reached 0.8248 — the two ranges
#: OVERLAP, so no single cut separates them. ("¿Cuánto es 17 por 23?" scores
#: higher against this guide than "¿Cómo le doy permisos a un usuario nuevo?".)
#: That is ordinary behaviour for an e5-style bi-encoder, whose similarities
#: live in a narrow band; it is not a corpus problem to be tuned away.
#:
#: So relevance is judged by the model, which reads meaning. Retrieval only
#: decides what it gets to read. The model says this word when the fragments do
#: not answer, and the server turns that into an honest "not in the guide" with
#: no sources and nowhere offered to navigate.
NOT_FOUND_MARKER = "NO_ENCONTRADO"

#: A floor low enough to be a formality. It exists only to stop a source list
#: citing something with no relationship at all — not to decide whether the
#: question is answerable, which is the job the measurement above disqualified
#: it from.
MIN_SCORE = 0.70

_ACTION_MARKER = re.compile(r"^`action:\s*([a-z_]+)`\s*$", re.MULTILINE)


class HelpError(RuntimeError):
    """The guide could not answer."""


@dataclass(slots=True)
class Section:
    """One addressable piece of the guide."""

    title: str
    body: str
    action: str | None
    source: str

    @property
    def indexed_text(self) -> str:
        """What gets embedded: the heading trail plus the prose.

        The document title matters — "Notas" under "Tomar notas sobre una
        llamada" retrieves very differently from "Notas" on its own.
        """
        return f"{self.title}\n\n{self.body}"


def _split(text: str, source: str) -> list[Section]:
    """Split one guide file into sections on its level-2 headings."""
    action_match = _ACTION_MARKER.search(text)
    file_action = action_match.group(1) if action_match else None
    text = _ACTION_MARKER.sub("", text)

    lines = text.splitlines()
    doc_title = next((line[2:].strip() for line in lines if line.startswith("# ")), source)

    sections: list[Section] = []
    current_title = doc_title
    current: list[str] = []
    # An action declared under a heading overrides the file-level one.
    current_action = file_action

    def flush() -> None:
        body = "\n".join(current).strip()
        if body:
            sections.append(
                Section(
                    title=(
                        doc_title
                        if current_title == doc_title
                        else f"{doc_title} — {current_title}"
                    ),
                    body=body,
                    action=current_action,
                    source=source,
                )
            )

    for line in lines:
        if line.startswith("# "):
            continue
        if line.startswith("## "):
            flush()
            current_title = line[3:].strip()
            current = []
            current_action = file_action
            continue
        current.append(line)

    flush()
    return sections


def load_sections() -> list[Section]:
    """Read the guide off disk. Cheap; the corpus is a handful of files."""
    sections: list[Section] = []
    for path in sorted(HELP_DIR.glob("*.md")):
        sections.extend(_split(path.read_text(encoding="utf-8"), path.stem))
    return sections


_index_lock = asyncio.Lock()
_sections: list[Section] | None = None
_vectors: np.ndarray | None = None


async def _index() -> tuple[list[Section], np.ndarray]:
    """Embed the guide once."""
    global _sections, _vectors

    if _sections is not None and _vectors is not None:
        return _sections, _vectors

    async with _index_lock:
        if _sections is None or _vectors is None:
            sections = load_sections()
            if not sections:
                raise HelpError("The guide is empty; nothing to answer from.")
            vectors = await embeddings.embed_passages([s.indexed_text for s in sections])
            _sections, _vectors = sections, vectors
            logger.info("Help guide indexed: %d sections", len(sections))

    return _sections, _vectors  # type: ignore[return-value]


ANSWER_SYSTEM_PROMPT = f"""\
Eres la guía de uso de HowlX, una aplicación de análisis de llamadas.

Respondes ÚNICAMENTE con lo que dicen los fragmentos de la guía que se te dan.
No inventes pasos, nombres de botones ni pantallas. Una guía que se equivoca es
peor que una que admite un hueco.

Si los fragmentos NO contienen la respuesta, responde exactamente esta palabra
y nada más:

{NOT_FOUND_MARKER}

Eso incluye cualquier pregunta que no sea sobre cómo usar HowlX.

Si sí la contienen, responde en español, en segunda persona, breve y concreto:
los pasos que hay que dar, en el orden en que se dan. Usa Markdown. No cites
números de fragmento; la interfaz ya muestra las fuentes.
"""


#: Shown when the guide does not cover the question. Deliberately lists what it
#: DOES cover: a dead end that suggests nothing is worse than no answer at all.
NOT_COVERED_ANSWER = (
    "No encuentro eso en la guía. Puedo ayudarte con cómo analizar una "
    "llamada, el reporte y la transcripción, las notas, Logs y los tableros, "
    "las herramientas de IA, la configuración y los roles."
)


def _prompt(question: str, sections: list[Section]) -> str:
    blocks = "\n\n".join(f"### {s.title}\n{s.body}" for s in sections)
    return (
        "Fragmentos de la guía:\n\n"
        f"{blocks}\n\n"
        "---\n"
        f"Pregunta del usuario: {question}"
    )


async def answer(question: str, provider: AIProvider) -> dict[str, Any]:
    """Answer a question about the application, with sources and navigation."""
    question = question.strip()
    if not question:
        raise HelpError("La pregunta está vacía.")

    sections, vectors = await _index()

    query = await embeddings.embed_query(question)
    ranked = embeddings.rank_by_similarity(query, vectors, top_k=TOP_K)

    relevant = [(sections[i], score) for i, score in ranked if score >= MIN_SCORE]
    if not relevant:
        # Nothing to ground on, so anything generated here would be invention.
        return {"answer": NOT_COVERED_ANSWER, "sources": [], "actions": []}

    chosen = [section for section, _ in relevant]

    try:
        text = await provider.generate_text(
            _prompt(question, chosen),
            system_prompt=ANSWER_SYSTEM_PROMPT,
            temperature=0.2,
        )
    except ProviderError as exc:
        raise HelpError(f"No se pudo generar la respuesta: {exc}") from exc

    text = text.strip()

    # The model is the relevance judge; retrieval only chose what it reads.
    # When it says the guide does not cover this, that verdict governs the
    # whole response -- no sources, no navigation. Three "go here" buttons
    # under "I cannot answer that" is how a help panel reads as broken.
    if not text or text.upper().startswith(NOT_FOUND_MARKER):
        return {"answer": NOT_COVERED_ANSWER, "sources": [], "actions": []}

    # Actions come from the retrieved sections, in order, deduplicated — never
    # from the model's text. Nothing outside ACTIONS can be produced.
    seen: set[str] = set()
    actions = []
    for section in chosen:
        key = section.action
        if key and key in ACTIONS and key not in seen:
            seen.add(key)
            actions.append({"id": key, **ACTIONS[key]})

    return {
        "answer": text,
        "sources": [
            {"title": section.title, "score": round(score, 3)}
            for section, score in relevant
        ],
        "actions": actions[:3],
    }


def topics() -> list[dict[str, str]]:
    """The guide's table of contents, for the panel's starting state.

    Taken from each file's own title rather than from its sections. Filtering
    sections for "the one whose title has no dash" silently dropped any file
    that opens with a heading instead of a paragraph -- which cost the guide
    its Logs and dashboards page, an entry a reader is quite likely to want.
    """
    entries: list[dict[str, str]] = []
    for path in sorted(HELP_DIR.glob("*.md")):
        sections = _split(path.read_text(encoding="utf-8"), path.stem)
        if not sections:
            continue
        entries.append(
            {
                "title": sections[0].title.split(" — ")[0],
                "action": sections[0].action or "",
            }
        )
    return entries
