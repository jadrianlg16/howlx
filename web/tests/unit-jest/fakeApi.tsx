import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { api } from "@/trpc/react";

/** Answers by procedure path; one that throws or rejects is a failed call. */
export type Handlers = Record<string, (input: never) => unknown>;

/**
 * The provider a component needs to use `api`, answering from *handlers*.
 *
 * Only the network is replaced: the hooks, the cache and the pending and error
 * states are tRPC's and React Query's own. A test file that uses it has to mock
 * `superjson`, which is ESM-only, before importing this.
 */
export function fakeApi(handlers: Handlers) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const client = api.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            const handler = handlers[op.path];
            Promise.resolve()
              .then(() => {
                if (!handler) throw new Error(`No handler for ${op.path}`);
                return handler(op.input as never);
              })
              .then(
                (data) => {
                  observer.next({ result: { type: "data", data } });
                  observer.complete();
                },
                (error: Error) => observer.error(TRPCClientError.from(error)),
              );
          }),
    ],
  });

  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <api.Provider client={client} queryClient={queryClient}>
        {children}
      </api.Provider>
    </QueryClientProvider>
  );

  return { Wrapper, queryClient };
}
