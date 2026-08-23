/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

import { ContextWindowField } from "@/app/_components/settings/contextWindowField";

/**
 * The ceiling is a number the administrator sets, and the page says what that
 * number does and when it will be quietly clamped by the runtime.
 */
const field = () =>
  screen.getByLabelText("Ventana de contexto máxima (tokens)");

describe("ContextWindowField", () => {
  it("shows the saved ceiling", () => {
    render(
      <ContextWindowField
        value={16384}
        onChange={jest.fn()}
        model="llama3.1:8b"
        modelContextLength={null}
      />,
    );
    expect((field() as HTMLInputElement).value).toBe("16384");
  });

  it("hands the typed text to the page, which owns the parsing", () => {
    const onChange = jest.fn();
    render(
      <ContextWindowField
        value={0}
        onChange={onChange}
        model="llama3.1:8b"
        modelContextLength={null}
      />,
    );
    fireEvent.change(field(), { target: { value: "8192" } });
    expect(onChange).toHaveBeenCalledWith("8192");
  });

  it("warns when the ceiling is above what the model advertises", () => {
    render(
      <ContextWindowField
        value={65536}
        onChange={jest.fn()}
        model="llama3.1:8b"
        modelContextLength={32768}
      />,
    );
    expect(screen.getByText(/Más alto de lo que anuncia/)).toBeTruthy();
    expect(screen.getByText(/32,768 tokens/)).toBeTruthy();
  });

  it("does not warn when the ceiling is within the model's window", () => {
    render(
      <ContextWindowField
        value={8192}
        onChange={jest.fn()}
        model="llama3.1:8b"
        modelContextLength={32768}
      />,
    );
    expect(screen.queryByText(/Más alto de lo que anuncia/)).toBeNull();
  });
});
