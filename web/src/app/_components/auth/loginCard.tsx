"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import FormField from "./formField";
import LoginWith from "./loginWith";
import Button from "../button";
import ErrorMessage from "./errorMessage";
import { lockoutMessage, parseLockoutCode } from "@/app/utils/loginLockout";

const LoginCard = () => {
  const searchParams = useSearchParams();
  // Carried over from a successful signup, so nobody retypes the address they
  // just registered with.
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!email.trim()) return setError("Email vacío");
    if (!password) return setError("Contraseña vacía");

    setError("");
    setSubmitting(true);

    try {
      const res = await signIn("credentials", {
        email: email.trim(),
        password,
        redirect: false,
      });

      // next-auth reports a bad credential as `error` on the result; some
      // versions throw instead, which is why this is inside a try.
      if (!res || res.error) {
        // Too many failures: the password was not even checked, so "wrong
        // password" would be untrue, and the person needs to know to wait.
        const waitSeconds = parseLockoutCode(res?.code);
        if (waitSeconds !== null) {
          setError(lockoutMessage(waitSeconds));
          return;
        }
        setError("Usuario o contraseña incorrectos");
        // The password is wrong far more often than the address, and clearing
        // both means retyping an email that was fine.
        setPassword("");
        return;
      }

      toast.success("Sesión iniciada");
      router.push("/main");
      // Deliberately not clearing state here: the push unmounts this card, and
      // clearing first made the form flash empty on the way out.
    } catch (err) {
      setError(
        `No se pudo contactar al servidor: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="login-card"
      className="flex w-full max-w-md flex-col rounded-lg bg-white p-6 sm:p-10"
    >
      <h1 className="pb-8 text-center text-2xl font-normal">Iniciar sesión</h1>

      <form
        onSubmit={handleLogin}
        className="flex w-full flex-col items-center"
      >
        {error && <ErrorMessage message={error} />}

        <div className="flex w-full flex-col gap-4">
          <FormField
            testId="login-email"
            type="email"
            name="email"
            label="Email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <FormField
            testId="login-password"
            type="password"
            name="password"
            label="Contraseña"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div className="flex w-full flex-row justify-center py-8">
          {/* Disabled while in flight: the handler was re-entrant, so a double
              click fired two sign-in requests. */}
          <Button
            label={submitting ? "Entrando…" : "Iniciar sesión"}
            xl
            type="submit"
            disabled={submitting}
          />
        </div>

        <LoginWith login />
      </form>
    </div>
  );
};

export default LoginCard;
