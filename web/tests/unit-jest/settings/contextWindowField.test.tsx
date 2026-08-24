/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import type { ContextPreset } from "@/app/_components/settings/aiProviderTypes";
import { ContextWindowField } from "@/app/_components/settings/contextWindowField";

/**
 * The ceiling is picked from tiers named after VRAM, not typed as a number.
 *
 * The right value is (VRAM − model weights) ÷ KV-cache-per-token, and that last
 * term follows the model's attention design rather than its parameter count,
 * so an administrator should not have to derive it in a form field. The page
 * also says when the ceiling is above what the selected model advertises,
 * because the runtime clamps that without a word.
 */

const PRESETS: ContextPreset[] = [
  { tokens: 0, label: "Sin techo", detail: "Nada se limita." },
  { tokens: 8192, label: "8 GB de VRAM", detail: "Clase de 8 GB." },
  { tokens: 16384, label: "12 GB de VRAM", detail: "Clase de 12 GB." },
  { tokens: 65536, label: "24 GB de VRAM", detail: "Clase de 24 GB." },
];

function renderField(
  props: Partial<React.ComponentProps<typeof ContextWindowField>> = {},
) {
  const onChange = jest.fn();
  render(
    <ContextWindowField
      value={8192}
      onChange={onChange}
      presets={PRESETS}
      model="llama3.1:8b"
      modelContextLength={null}
      {...props}
    />,
  );
  return onChange;
}

const picker = () =>
  screen.getByLabelText("Ventana de contexto máxima") as HTMLSelectElement;
const customField = () =>
  screen.queryByPlaceholderText(
    "Tokens. 0 = sin techo.",
  ) as HTMLInputElement | null;

describe("ContextWindowField tiers", () => {
  it("offers the tiers the API served, and a custom escape hatch", () => {
    renderField();
    const labels = Array.from(picker().options).map((o) => o.textContent ?? "");

    expect(labels.some((l) => l.includes("8 GB de VRAM"))).toBe(true);
    expect(labels.some((l) => l.includes("24 GB de VRAM"))).toBe(true);
    expect(labels.some((l) => l.includes("Personalizado"))).toBe(true);
  });

  it("opens on the tier matching the saved value, with no number field", () => {
    renderField({ value: 16384 });
    expect(picker().value).toBe("16384");
    expect(customField()).toBeNull();
  });

  it("explains the selected tier, so the choice is not a guess", () => {
    renderField({ value: 8192 });
    expect(screen.getByText("Clase de 8 GB.")).toBeTruthy();
  });

  it("opens on Personalizado for a saved value that is not a tier", () => {
    // Anything set before the picker existed, or by hand. Rounding it to
    // whichever tier came first would silently change the configuration on a
    // page the administrator only opened to look at.
    renderField({ value: 12345 });
    expect(picker().value).toBe("custom");
    expect(customField()?.value).toBe("12345");
  });

  it("reveals the number field when Personalizado is chosen", () => {
    const onChange = renderField({ value: 8192 });
    expect(customField()).toBeNull();

    fireEvent.change(picker(), { target: { value: "custom" } });

    expect(customField()).not.toBeNull();
    // Choosing it changes how the value is entered, not the value.
    expect(onChange).not.toHaveBeenCalled();
    expect(picker().value).toBe("custom");
  });

  it("hands the chosen tier to the page", () => {
    const onChange = renderField({ value: 8192 });
    fireEvent.change(picker(), { target: { value: "65536" } });
    expect(onChange).toHaveBeenCalledWith("65536");
  });

  it("hands typed text to the page, which owns the parsing", () => {
    const onChange = renderField({ value: 12345 });
    fireEvent.change(customField() as HTMLInputElement, {
      target: { value: "20000" },
    });
    expect(onChange).toHaveBeenCalledWith("20000");
  });
});

describe("ContextWindowField without tiers", () => {
  it("falls back to a plain number field when the API served none", () => {
    // An older API build, or a catalogue that could not be read.
    renderField({ presets: [], value: 16384 });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(customField()?.value).toBe("16384");
  });
});

describe("ContextWindowField against the model's own window", () => {
  it("warns when the ceiling is above what the model advertises", () => {
    renderField({ value: 65536, modelContextLength: 32768 });
    expect(screen.getByText(/Más alto de lo que anuncia/)).toBeTruthy();
  });

  it("does not warn within the model's window", () => {
    renderField({ value: 8192, modelContextLength: 32768 });
    expect(screen.queryByText(/Más alto de lo que anuncia/)).toBeNull();
  });

  it("says what the model advertises, or how to find out", () => {
    renderField({ modelContextLength: 32768 });
    expect(screen.getByText(/llama3\.1:8b anuncia 32,768 tokens/)).toBeTruthy();
  });

  it("points at the refresh button before discovery has run", () => {
    renderField({ modelContextLength: null });
    expect(screen.getByText(/Actualizar lista de modelos/)).toBeTruthy();
  });
});
