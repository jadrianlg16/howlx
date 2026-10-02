"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import SignUpCard from "@/app/_components/auth/signupCard";
import LoginCard from "@/app/_components/auth/loginCard";

/**
 * The layout was `h-screen flex flex-row ... gap-20` around a card fixed at
 * `w-1/3` with `px-20`. On a 390px phone that is a 130px card carrying 160px of
 * horizontal padding — the content box computes negative, and the form was
 * unusable on the device this product treats as primary. The card sizes itself
 * now and the page scrolls rather than clipping when the keyboard is up.
 */
function AuthContent() {
  const searchParams = useSearchParams();
  const login = searchParams.get("mode") === "login";

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg-dark p-4 py-10">
      {login ? <LoginCard /> : <SignUpCard />}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg-dark">
          Loading...
        </div>
      }
    >
      <AuthContent />
    </Suspense>
  );
}
