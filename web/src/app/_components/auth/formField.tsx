"use client";

import { useId, useState } from "react";
import { IoMdEye, IoMdEyeOff } from "react-icons/io";

interface FormFieldProps {
  label: string;
  type?: string;
  xl?: boolean;
  value: string;
  testId?: string;
  /** Browsers and password managers key off this; without it neither can help. */
  autoComplete?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const FormField = ({
  label,
  type,
  value,
  onChange,
  testId,
  xl,
  autoComplete,
  name,
  placeholder,
  required = true,
}: FormFieldProps) => {
  const id = useId();
  const isPassword = (type ?? "text") === "password";

  /**
   * One piece of state, not two.
   *
   * There used to be a `view` flag and a separate `inputType` string, and the
   * handler read `view` *before* its own update applied:
   *
   *     setView(!view);
   *     if (view) setInputType("text"); else setInputType("password");
   *
   * On the first click `view` is still false, so it set the type it already
   * had — the eye did nothing. From the second click on it worked, one step out
   * of phase. Deriving the type from a single boolean makes the bug
   * unexpressible.
   */
  const [revealed, setRevealed] = useState(false);
  const inputType = isPassword
    ? revealed
      ? "text"
      : "password"
    : (type ?? "text");

  return (
    <div className="flex w-full flex-col gap-1">
      {/* A real label: clicking it focuses the input, which a <div> never did. */}
      <label htmlFor={id} className="text-sm text-text-light">
        {label}
      </label>

      <div className="relative flex flex-row items-center justify-center">
        <input
          id={id}
          name={name}
          data-testid={testId}
          type={inputType}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
          className={`w-full rounded-md bg-bg-dark px-3 outline-none focus:ring-2 focus:ring-primary/60 ${
            xl ? "py-2" : "py-1.5"
          } ${isPassword ? "pr-9" : ""}`}
        />

        {isPassword && (
          <button
            type="button"
            // tabIndex -1 so Tab goes straight from the password to Submit;
            // the control is still reachable by click and by screen readers.
            tabIndex={-1}
            aria-label={
              revealed ? "Ocultar la contraseña" : "Mostrar la contraseña"
            }
            aria-pressed={revealed}
            className="absolute right-0 mr-2 text-text-light hover:text-gray-500"
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? <IoMdEyeOff /> : <IoMdEye />}
          </button>
        )}
      </div>
    </div>
  );
};

export default FormField;
