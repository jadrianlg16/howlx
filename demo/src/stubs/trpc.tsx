/**
 * Stands in for `@/trpc/react`.
 *
 * The components on show call nine read procedures and four writes between them. Each one is
 * answered here from the fixture module, synchronously, with the same shape
 * the real router returns — see ../fixtures/trpc.ts for where each shape came
 * from. `useQuery` reports `isLoading: false` because the data is already
 * here; the loading branches in the components are real code paths that this
 * demo simply never enters.
 */
import type { ReactNode } from "react";
import { savedCalls, clients, companies, consultantId, notesByCall } from "../fixtures/trpc";

type QueryResult<T> = {
  data: T;
  isLoading: false;
  isPending: false;
  isError: false;
  error: null;
  refetch: () => Promise<{ data: T }>;
};

const query = <T,>(data: T): QueryResult<T> => ({
  data,
  isLoading: false,
  isPending: false,
  isError: false,
  error: null,
  refetch: () => Promise.resolve({ data }),
});

type MutationOpts<TInput, TOutput> = {
  onSuccess?: (data: TOutput, variables: TInput) => unknown;
  onError?: (error: { message: string }, variables: TInput) => unknown;
};

/**
 * Writes are the one thing a demo cannot honestly fake, so they are refused
 * rather than pretended: `onError` fires with a message saying so, and the
 * component's existing error toast puts it on screen in its own styling.
 */
const readOnlyMutation = <TInput,>() => ({
  mutate: (variables: TInput, opts?: MutationOpts<TInput, never>) => {
    const error = { message: "esto es una demo — no hay base de datos detrás" };
    opts?.onError?.(error, variables);
  },
  mutateAsync: (variables: TInput) =>
    Promise.reject(new Error("esto es una demo — no hay base de datos detrás")),
  isPending: false,
  isLoading: false,
});

// Module constants, not literals at the call site: the component keys an effect
// on this value, and a fresh array every render would run it forever.
const noConsultants: never[] = [];
const noFeedback: never[] = [];

/** Same object, but bound to the options passed at the call site. */
const mutation = <TInput, TOutput>(opts?: MutationOpts<TInput, TOutput>) => ({
  ...readOnlyMutation<TInput>(),
  mutate: (variables: TInput) => {
    opts?.onError?.({ message: "esto es una demo — no hay base de datos detrás" }, variables);
  },
});

export const api = {
  calls: {
    getRecentForWorkspace: { useQuery: () => query(savedCalls) },
    createCall: { useMutation: mutation },
  },
  companyClient: {
    getAll: { useQuery: () => query(clients) },
  },
  company: {
    getAll: { useQuery: () => query(companies) },
  },
  user: {
    getConsultantId: { useQuery: () => query(consultantId) },
  },
  notes: {
    listForCall: {
      useQuery: (callId: number, _opts?: { enabled?: boolean }) =>
        query(notesByCall[callId] ?? []),
    },
    create: { useMutation: mutation },
    update: { useMutation: mutation },
    remove: { useMutation: mutation },
  },
  // The dashboard's survey tab. Nothing fills that table in a stock install
  // either, so it shows the product's own empty state.
  consultant: {
    getAll: { useQuery: () => query(noConsultants) },
  },
  feedback: {
    getAll: { useQuery: (_input?: unknown) => query(noFeedback) },
  },
  useUtils: () => ({
    calls: { getWorkspaceFile: { fetch: () => Promise.reject(new Error("demo")) } },
    notes: { listForCall: { invalidate: () => Promise.resolve() } },
  }),
};

export function TRPCReactProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
