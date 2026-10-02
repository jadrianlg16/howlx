/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import FormField from "@/app/_components/auth/formField";

/**
 * Regression: the password reveal was off by one click.
 *
 * The handler read `view` before its own `setView` applied:
 *
 *     setView(!view);
 *     if (view) setInputType("text"); else setInputType("password");
 *
 * so the first press set the type it already had and appeared to do nothing.
 * These pin the behaviour from the first click, which is the one that was
 * broken.
 */
describe("FormField password reveal", () => {
  const renderPassword = () =>
    render(
      <FormField
        label="Password"
        type="password"
        testId="pw"
        value="hunter2"
        onChange={jest.fn()}
      />,
    );

  it("starts masked", () => {
    renderPassword();
    expect((screen.getByTestId("pw") as HTMLInputElement).type).toBe(
      "password",
    );
  });

  it("reveals on the FIRST click", () => {
    renderPassword();
    fireEvent.click(screen.getByRole("button"));
    expect((screen.getByTestId("pw") as HTMLInputElement).type).toBe("text");
  });

  it("hides again on the second", () => {
    renderPassword();
    const toggle = screen.getByRole("button");
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect((screen.getByTestId("pw") as HTMLInputElement).type).toBe(
      "password",
    );
  });

  it("stays in step over many clicks", () => {
    renderPassword();
    const toggle = screen.getByRole("button");
    for (let i = 1; i <= 6; i++) {
      fireEvent.click(toggle);
      const expected = i % 2 === 1 ? "text" : "password";
      expect((screen.getByTestId("pw") as HTMLInputElement).type).toBe(
        expected,
      );
    }
  });

  it("describes its own state to a screen reader", () => {
    renderPassword();
    const toggle = screen.getByRole("button");
    expect(toggle.getAttribute("aria-label")).toBe("Mostrar la contraseña");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-label")).toBe("Ocultar la contraseña");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("offers no toggle on a field that is not a password", () => {
    render(
      <FormField
        label="Email"
        type="email"
        testId="em"
        value="a@b.c"
        onChange={jest.fn()}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("FormField wiring", () => {
  it("associates its label with its input, so clicking the label focuses it", () => {
    render(
      <FormField
        label="Email"
        type="email"
        testId="em"
        value=""
        onChange={jest.fn()}
      />,
    );

    const input = screen.getByTestId("em") as HTMLInputElement;
    const label = screen.getByText("Email") as HTMLLabelElement;

    expect(input.id).toBeTruthy();
    expect(label.htmlFor).toBe(input.id);
  });

  it("passes autoComplete through, so a password manager can fill it", () => {
    render(
      <FormField
        label="Password"
        type="password"
        testId="pw"
        autoComplete="current-password"
        value=""
        onChange={jest.fn()}
      />,
    );
    expect((screen.getByTestId("pw") as HTMLInputElement).autocomplete).toBe(
      "current-password",
    );
  });

  it("reports every keystroke to its owner", () => {
    const onChange = jest.fn();
    render(
      <FormField label="Email" testId="em" value="" onChange={onChange} />,
    );

    fireEvent.change(screen.getByTestId("em"), { target: { value: "x" } });
    expect(onChange).toHaveBeenCalled();
  });
});
