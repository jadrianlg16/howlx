import { z } from "zod";

/**
 * What a password has to satisfy, as data rather than only as a schema.
 *
 * The rules were enforced but never shown. The form reported `errors[0]` — one
 * failure at a time — so a person typing "password" was told to add a capital,
 * fixed that, was told to add a digit, fixed that, and was told to add a
 * special character: three round trips to learn a rule that fits on one line.
 * Listing them up front costs nothing and removes the guessing.
 */
export const PASSWORD_RULES = [
  {
    label: "Al menos 8 caracteres",
    test: (value: string) => value.length >= 8,
  },
  {
    label: "Una letra mayúscula",
    test: (value: string) => /[A-Z]/.test(value),
  },
  { label: "Un número", test: (value: string) => /\d/.test(value) },
  {
    label: "Un caracter especial (!@#$%^&*)",
    test: (value: string) => /[!@#$%^&*]/.test(value),
  },
] as const;

export const passwordSchema = z
  .string()
  .min(8, "La contraseña debe tener al menos 8 caracteres")
  .regex(/[A-Z]/, "La contraseña debe tener al menos una letra mayúscula")
  .regex(/\d/, "La contraseña debe tener al menos un número")
  .regex(
    /[!@#$%^&*]/,
    "La contraseña debe tener al menos un caracter especial",
  );

export const emailSchema = z.string().trim().email("Correo inválido");

export const nameSchema = z
  .string()
  .trim()
  .min(3, "Nombre muy corto. (Al menos 3 caracteres)")
  .max(50, "Nombre muy largo");

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

/**
 * Every problem with a signup, not just the first one.
 *
 * The card used to validate with `validName() && validEmail() && validPassword()`,
 * where each helper set the error message as a side effect and two of the three
 * returned `undefined` rather than `false` on failure. Short-circuiting meant a
 * form with three problems reported them one submit at a time, and validation
 * could not be tested without rendering a component and a tRPC provider.
 *
 * Pure, so it can be. Empty array means the input is good.
 */
export function validateSignup(input: SignupInput): string[] {
  const problems: string[] = [];

  if (!input.name.trim()) {
    problems.push("Nombre vacío");
  } else {
    const name = nameSchema.safeParse(input.name);
    if (!name.success)
      problems.push(...name.error.errors.map((e) => e.message));
  }

  if (!input.email.trim()) {
    problems.push("Email vacío");
  } else {
    const email = emailSchema.safeParse(input.email);
    if (!email.success)
      problems.push(...email.error.errors.map((e) => e.message));
  }

  if (!input.password) {
    problems.push("Contraseña vacía");
  } else {
    const failed = PASSWORD_RULES.filter((rule) => !rule.test(input.password));
    if (failed.length > 0) {
      problems.push(
        `La contraseña necesita: ${failed.map((r) => r.label.toLowerCase()).join(", ")}`,
      );
    }
  }

  return problems;
}
