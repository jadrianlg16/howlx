import { expect, describe, it } from "@jest/globals";
import {
  validateSignup,
  PASSWORD_RULES,
} from "@/app/utils/schemas/authSchemas";

/**
 * Signup validation used to live inside the card as three helpers that set an
 * error message as a side effect, two of which returned `undefined` rather than
 * `false`, chained with `&&`. A form with three problems reported them one
 * submit at a time and could not be tested without rendering a tRPC provider.
 */

const good = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "Analytical1!",
};

describe("validateSignup", () => {
  it("accepts a valid signup", () => {
    expect(validateSignup(good)).toEqual([]);
  });

  it("reports EVERY problem at once, not just the first", () => {
    const problems = validateSignup({
      name: "",
      email: "nope",
      password: "short",
    });
    expect(problems.length).toBeGreaterThanOrEqual(3);
    expect(problems.some((p) => /Nombre/.test(p))).toBe(true);
    expect(problems.some((p) => /Correo/.test(p))).toBe(true);
    expect(problems.some((p) => /contraseña/i.test(p))).toBe(true);
  });

  it("names each unmet password rule rather than only the first", () => {
    const [problem] = validateSignup({ ...good, password: "lowercase" });
    expect(problem).toMatch(/mayúscula/);
    expect(problem).toMatch(/número/);
    expect(problem).toMatch(/especial/);
  });

  it.each([
    ["too short", "Ab1!"],
    ["no uppercase", "analytical1!"],
    ["no digit", "Analytical!"],
    ["no special character", "Analytical1"],
  ])("rejects a password with %s", (_label, password) => {
    expect(validateSignup({ ...good, password })).not.toEqual([]);
  });

  it("treats whitespace as empty rather than as a name", () => {
    expect(validateSignup({ ...good, name: "   " })).toContain("Nombre vacío");
    expect(validateSignup({ ...good, email: "   " })).toContain("Email vacío");
  });

  it('trims before measuring, so " ab " is still too short', () => {
    const problems = validateSignup({ ...good, name: "  ab  " });
    expect(problems.some((p) => /muy corto/.test(p))).toBe(true);
  });

  it("accepts an address with surrounding whitespace", () => {
    expect(validateSignup({ ...good, email: "  ada@example.com  " })).toEqual(
      [],
    );
  });

  it("rejects a name over fifty characters", () => {
    const problems = validateSignup({ ...good, name: "a".repeat(51) });
    expect(problems.some((p) => /muy largo/.test(p))).toBe(true);
  });
});

describe("PASSWORD_RULES", () => {
  it("is the same set the validator enforces", () => {
    // The list shown under the field and the list applied on submit have to be
    // one thing, or the form tells people a rule it does not check.
    expect(PASSWORD_RULES.every((rule) => rule.test(good.password))).toBe(true);
    expect(validateSignup(good)).toEqual([]);
  });

  it("marks each rule independently", () => {
    const byLabel = Object.fromEntries(
      PASSWORD_RULES.map((r) => [r.label, r.test]),
    );
    expect(byLabel["Al menos 8 caracteres"]!("abcdefgh")).toBe(true);
    expect(byLabel["Al menos 8 caracteres"]!("abcdefg")).toBe(false);
    expect(byLabel["Una letra mayúscula"]!("aB")).toBe(true);
    expect(byLabel["Un número"]!("a1")).toBe(true);
    expect(byLabel["Un caracter especial (!@#$%^&*)"]!("a!")).toBe(true);
    expect(byLabel["Un caracter especial (!@#$%^&*)"]!("a?")).toBe(false);
  });
});
