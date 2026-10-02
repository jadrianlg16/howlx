/**
 * How a throttled sign-in is reported, shared by the server that refuses it
 * and the login form that explains it.
 *
 * next-auth passes a credentials error to the browser only as a short `code`
 * in the redirect URL, so the wait travels inside that code.
 */

/** The next-auth error code for a refusal with *seconds* left to wait. */
export function lockoutCode(seconds: number): string {
  return `too_many_attempts:${Math.max(1, Math.ceil(seconds))}`;
}

/** The seconds left in a lockout code, or null for any other code. */
export function parseLockoutCode(
  code: string | null | undefined,
): number | null {
  const match = /^too_many_attempts:(\d+)$/.exec(code ?? "");
  return match ? Number(match[1]) : null;
}

/** What the person who was refused reads. */
export function lockoutMessage(seconds: number): string {
  const wait =
    seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`;
  return `Demasiados intentos fallidos. Vuelve a intentarlo en ${wait}.`;
}
