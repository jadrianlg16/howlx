"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import FormField from "./formField";
import LoginWith from "./loginWith";
import Button from "../button";
import ErrorMessage from "./errorMessage";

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
      className="bg-white w-full max-w-md p-6 sm:p-10 rounded-lg flex flex-col"
    >
      <h1 className="text-center font-normal text-2xl pb-8">Login</h1>

      <form onSubmit={handleLogin} className="flex flex-col items-center w-full">
        {error && <ErrorMessage message={error} />}

        <div className="flex flex-col gap-4 w-full">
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
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div className="flex flex-row justify-center py-8 w-full">
          {/* Disabled while in flight: the handler was re-entrant, so a double
              click fired two sign-in requests. */}
          <Button
            label={submitting ? "Entrando…" : "Login"}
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
