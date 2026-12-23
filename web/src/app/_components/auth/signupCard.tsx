"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { api } from "@/trpc/react";
import FormField from "./formField";
import LoginWith from "./loginWith";
import Button from "../button";
import ErrorMessage from "./errorMessage";
import {
  PASSWORD_RULES,
  validateSignup,
} from "@/app/utils/schemas/authSchemas";

const SignUpCard = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const router = useRouter();

  const signupMutation = api.signup.signup.useMutation({
    onSuccess: () => {
      // signup creates the User row only. Access to Logs, saving a call and
      // every AI tool needs a `consultant` row, which only an administrator can
      // create — so "Registro exitoso" alone left the new user staring at raw
      // Spanish errors with no explanation.
      // The same message whether the address was new or already had an
      // account: the server no longer says which, so neither does the form.
      toast.success(
        "Si el correo podía usarse, la cuenta quedó creada: inicia sesión. Un administrador debe activarla antes de que puedas registrar llamadas.",
        { duration: 8000 },
      );
      // Hand the address over so the login form is already filled in.
      router.push(`/auth?mode=login&email=${encodeURIComponent(email.trim())}`);
    },
    onError: (error) => {
      // The form is NOT cleared here. It used to be reset synchronously right
      // after `mutate()`, before the request resolved, so any failure — today
      // most likely the per-network sign-up limit — wiped the name and email
      // the person had just typed and made them start over.
      setProblems([error.message]);
      toast.error("Error al registrar");
    },
  });

  const handleSignup = (e: React.FormEvent) => {
    e.preventDefault();
    if (signupMutation.isPending) return;

    // Every problem at once. The old form validated with `a() && b() && c()`,
    // so three mistakes took three submits to discover.
    const found = validateSignup({ name, email, password });
    setProblems(found);
    if (found.length > 0) return;

    signupMutation.mutate({ name: name.trim(), email: email.trim(), password });
  };

  const unmet = PASSWORD_RULES.filter((rule) => !rule.test(password));

  return (
    <div
      data-testid="signup-card"
      className="flex w-full max-w-md flex-col rounded-lg bg-white p-6 sm:p-10"
    >
      <h1 className="pb-6 text-center text-2xl font-normal">Registro</h1>

      <form
        onSubmit={handleSignup}
        className="flex w-full flex-col items-center"
      >
        {problems.length > 0 && <ErrorMessage message={problems.join(". ")} />}

        <div className="flex w-full flex-col gap-3">
          <FormField
            testId="signup-name"
            label="Nombre"
            xl
            type="text"
            name="name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <FormField
            testId="signup-email"
            label="Email"
            xl
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <FormField
            testId="signup-password"
            label="Contraseña"
            xl
            type="password"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {/* The rules, visible before they are broken rather than one per
              failed submit. */}
          <ul data-testid="password-rules" className="mt-1 space-y-0.5 text-xs">
            {PASSWORD_RULES.map((rule) => {
              const met = rule.test(password);
              return (
                <li
                  key={rule.label}
                  className={met ? "text-green-600" : "text-text-light"}
                >
                  <span aria-hidden className="pr-1.5">
                    {met ? "✓" : "•"}
                  </span>
                  {rule.label}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex w-full flex-row justify-center py-8">
          <Button
            label={signupMutation.isPending ? "Registrando…" : "Registrar"}
            xl
            type="submit"
            disabled={
              signupMutation.isPending ||
              (password.length > 0 && unmet.length > 0)
            }
          />
        </div>

        <LoginWith />
      </form>
    </div>
  );
};

export default SignUpCard;
