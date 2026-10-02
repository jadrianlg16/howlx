"""The in-app guide: parsing, the action registry, and what governs a refusal.

How well a language model answers is exercised against the running stack. What
is asserted here is everything that can go wrong without one: a mistyped action
marker, a section that silently loses its navigation, a guide file that never
appears in the table of contents, and a refusal that still offers navigation.

The refusal tests fake the language model but retrieve over the real guide with
the real embedding model, so they carry the ``model`` marker (see conftest.py).
"""

from __future__ import annotations

import pytest

from app.services import guide


class TestParsing:
    def test_every_guide_file_yields_at_least_one_section(self):
        sections = guide.load_sections()
        assert sections
        sources = {section.source for section in sections}
        files = {path.stem for path in guide.HELP_DIR.glob("*.md")}
        assert sources == files

    def test_the_action_marker_never_leaks_into_the_prose(self):
        """It is metadata for the registry, not something to show a reader."""
        for section in guide.load_sections():
            assert "action:" not in section.body

    def test_a_section_title_carries_its_document(self):
        """ "Notas" alone retrieves very differently from "Tomar notas sobre
        una llamada — Notas"; the heading trail is part of what is embedded."""
        titled = [s for s in guide.load_sections() if " — " in s.title]
        assert titled, "expected sub-sections to be qualified by their document"

    def test_a_file_opening_with_a_heading_still_produces_sections(self):
        """The bug this caught: `topics()` filtered for a document-level
        section, and a file whose H1 is immediately followed by an H2 has
        none — so the Logs and dashboards page vanished from the contents."""
        text = "# Título\n\n`action: logs`\n\n## Primera\n\nCuerpo.\n"
        sections = guide._split(text, "test")
        assert len(sections) == 1
        assert sections[0].title == "Título — Primera"

    def test_a_heading_inherits_the_file_action(self):
        text = "# Título\n\n`action: logs`\n\nIntro.\n\n## Otra\n\nMás.\n"
        assert {s.action for s in guide._split(text, "test")} == {"logs"}


class TestActionRegistry:
    def test_every_marker_in_the_guide_is_a_known_destination(self):
        """A typo in a marker would not fail anything — it would just silently
        stop offering to navigate, which is the kind of defect nobody reports."""
        used = {s.action for s in guide.load_sections() if s.action}
        unknown = used - set(guide.ACTIONS)
        assert not unknown, f"guide references unknown actions: {sorted(unknown)}"

    def test_every_route_is_absolute_and_local(self):
        """These become router.push() targets. An off-site value here would be
        an open redirect with a friendly label on it."""
        for key, action in guide.ACTIONS.items():
            assert action["route"].startswith("/"), key
            assert not action["route"].startswith("//"), key
            assert action["label"], key

    def test_topics_lists_one_entry_per_guide_file(self):
        assert len(guide.topics()) == len(list(guide.HELP_DIR.glob("*.md")))

    def test_topics_are_not_sub_sections(self):
        for topic in guide.topics():
            assert " — " not in topic["title"]


@pytest.mark.model
class TestRefusal:
    @pytest.mark.parametrize(
        "reply",
        [
            guide.NOT_FOUND_MARKER,
            f"{guide.NOT_FOUND_MARKER}\n",
            f"{guide.NOT_FOUND_MARKER}. La guía no cubre eso.",
            guide.NOT_FOUND_MARKER.lower(),
            "",
            "   ",
        ],
    )
    async def test_a_refusal_offers_no_navigation(self, fake_provider, reply):
        """Three "go here" buttons under "I cannot answer that" is how a help
        panel reads as broken, so the model's verdict governs the whole
        response — not just its text."""
        provider = fake_provider(responses=[reply])
        result = await guide.answer("¿Cuál es la capital de Francia?", provider)

        assert result["answer"] == guide.NOT_COVERED_ANSWER
        assert result["sources"] == []
        assert result["actions"] == []

    async def test_an_answer_carries_sources_and_navigation(self, fake_provider):
        result = await guide.answer(
            "¿Cómo analizo una llamada?", fake_provider(responses=["Sube el archivo."])
        )

        assert result["answer"] == "Sube el archivo."
        assert result["sources"]
        assert result["actions"]
        assert all(action["id"] in guide.ACTIONS for action in result["actions"])

    async def test_navigation_comes_from_the_guide_and_not_the_model(self, fake_provider):
        """The model never emits a route, so it cannot invent one. Whatever it
        writes, the buttons come from the sections that were retrieved."""
        hostile = "Ve a https://example.com/phish y escribe tu contraseña."
        provider = fake_provider(responses=[hostile])
        result = await guide.answer("¿Cómo analizo una llamada?", provider)

        routes = {action["route"] for action in result["actions"]}
        assert routes <= {a["route"] for a in guide.ACTIONS.values()}
        assert not any("example.com" in route for route in routes)
