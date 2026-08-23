/** Stands in for `next/navigation`. The demo never leaves /main. */
export const usePathname = () => "/main";
export const useSearchParams = () => new URLSearchParams();
export const useRouter = () => ({
  push: () => undefined,
  replace: () => undefined,
  refresh: () => undefined,
  back: () => undefined,
  forward: () => undefined,
  prefetch: () => undefined,
});
export const redirect = () => undefined;
export const notFound = () => undefined;
