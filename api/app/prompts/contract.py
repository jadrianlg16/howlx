"""The JSON shape in the report prompt, generated from the model that validates it.

The shape used to be a hand-written string inside the prompt, sitting a few
hundred characters away from the Pydantic model it had to agree with. That is a
drift waiting to happen, and it had already happened once: ``satisfaction`` was
added to ``CallReport`` while the prompt still described the old shape, so the
model was never asked for the field the whole product measures.

Generating it closes that gap by construction — and it is what makes the
scoring rubric safely editable. An operator can rewrite how a call should be
judged without being able to change *what the response must look like*, because
the contract is not text they can reach.
"""

from __future__ import annotations

import typing

from pydantic import BaseModel
from pydantic.fields import FieldInfo

from ..schemas import CallReport


def _constraint(field: FieldInfo, name: str) -> object | None:
    """Read a Pydantic v2 constraint (``ge``, ``le``, …) off a field."""
    for meta in field.metadata:
        value = getattr(meta, name, None)
        if value is not None:
            return value
    return None


def _example(name: str, field: FieldInfo) -> str:
    """A JSON literal standing in for this field's value."""
    annotation = field.annotation
    origin = typing.get_origin(annotation)

    # A closed vocabulary is spelled out in full: the model needs to see the
    # options, and they come from the Literal the validator enforces.
    if origin is typing.Literal:
        return json_quote("|".join(str(a) for a in typing.get_args(annotation)))

    if origin in (list, typing.List):
        return '["..."]'

    if annotation is int:
        low, high = _constraint(field, "ge"), _constraint(field, "le")
        return f"0  // {low}-{high}" if low is not None and high is not None else "0"

    description = field.description or _fallback_description(name)
    return json_quote(description)


def json_quote(text: str) -> str:
    return '"' + text.replace('"', "'") + '"'


#: Descriptions for fields whose meaning is not obvious from the name and which
#: carry no `description=` on the model. Kept here rather than added to the
#: schema so the schema stays a contract rather than documentation.
_FALLBACK_DESCRIPTIONS = {
    "summary": "what happened on the call",
    "keyTopics": "topic",
    "emotions": "emotion",
    "riskWords": "phrase",
}


def _fallback_description(name: str) -> str:
    return _FALLBACK_DESCRIPTIONS.get(name, name)


def report_shape(model: type[BaseModel] = CallReport) -> str:
    """Render *model* as the JSON object literal to put in a prompt."""
    lines = ["{"]
    fields = list(model.model_fields.items())
    for index, (name, field) in enumerate(fields):
        comma = "," if index < len(fields) - 1 else ""
        value = _example(name, field)
        # A trailing `// 0-5` comment has to follow the comma, not precede it,
        # or the object stops being copy-pasteable JSON.
        if "  //" in value:
            literal, note = value.split("  //", 1)
            lines.append(f'  {json_quote(name)}: {literal}{comma}  //{note}')
        else:
            lines.append(f"  {json_quote(name)}: {value}{comma}")
    lines.append("}")
    return "\n".join(lines)
