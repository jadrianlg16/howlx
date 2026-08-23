/**
 * Stands in for `next-auth/react`.
 *
 * The demo is always signed in as the consultant the fixtures belong to —
 * every gated component in the workspace resolves its role from this session,
 * and a demo that showed `RestrictedAccess` would be showing nothing.
 */
import type { ReactNode } from "react";

const session = {
  user: {
    id: "demo-consultant",
    name: "Demo",
    email: "demo@howlx.local",
    role: "administrator",
  },
  expires: "2099-01-01T00:00:00.000Z",
};

export function useSession() {
  return { data: session, status: "authenticated" as const, update: () => Promise.resolve(session) };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export const signIn = () => Promise.resolve();
export const signOut = () => Promise.resolve();
export const getSession = () => Promise.resolve(session);
