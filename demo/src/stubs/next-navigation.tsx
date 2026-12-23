/**
 * Stands in for `next/navigation`.
 *
 * The demo has three real screens — the landing page at `/`, the call
 * workspace at `/main` and the dashboard at `/dashboard` — and no router, so this module is the router: one
 * path in a tiny store, read with useSyncExternalStore. The navbar reads it
 * through `usePathname()` exactly as it does under Next, which is what makes
 * it switch between its transparent landing style and its solid workspace one.
 *
 * Anything outside those three screens is not part of the demo. Following such a
 * link says so in a toast and stays put, rather than landing on a blank page.
 */
import { useSyncExternalStore } from "react";
import toast from "react-hot-toast";

/** Where each path the product links to ends up in the demo. */
const SCREENS: Record<string, string> = {
  "/": "/",
  "/main": "/main",
  "/dashboard": "/dashboard",
  // Already signed in: the landing's Login and Sign up go straight in.
  "/auth": "/main",
};

let current = "/";
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Go to `href` if the demo has that screen. Returns whether it does. */
export function navigate(href: string): boolean {
  const path = href.split(/[?#]/)[0] || "/";
  const target = SCREENS[path];

  if (!target) {
    toast("This demo covers the landing page, the call workspace and the dashboard.", {
      id: "demo-out-of-scope",
      icon: "🦉",
    });
    return false;
  }
  if (target !== current) {
    current = target;
    listeners.forEach((listener) => listener());
  }
  return true;
}

export const usePathname = () => useSyncExternalStore(subscribe, () => current);
export const useSearchParams = () => new URLSearchParams();
export const useRouter = () => ({
  push: (href: string) => void navigate(href),
  replace: (href: string) => void navigate(href),
  refresh: () => undefined,
  back: () => undefined,
  forward: () => undefined,
  prefetch: () => undefined,
});
export const redirect = () => undefined;
export const notFound = () => undefined;
