import type { PrismaClient } from "@prisma/client";
import type { Session } from "next-auth";
import { TRPCError } from "@trpc/server";

/**
 * An in-memory stand-in for the slice of Prisma the authorization code uses.
 *
 * It honours the `where` clauses those queries pass — a consultant filter on a
 * client's calls, `calls: { some: … }` on clients, `select` — so a test can
 * tell a procedure that filtered from one that read everything and left the
 * filtering to the caller.
 */

export interface Org {
  /** consultant id → owning User id */
  consultants: Record<number, string>;
  administrators: number[];
  supervision: { supervisor_id: number; supervised_id: number }[];
  clients: {
    id: number;
    firstname: string;
    lastname: string;
    email: string;
    company_id: number | null;
  }[];
  companies: { id: number; name: string }[];
  calls: {
    id: number;
    client_id: number;
    consultant_id: number;
    summary: string;
  }[];
}

/**
 * Three consultants and a stranger.
 *
 *   user-admin  → consultant 1, administrator
 *   user-sup    → consultant 2, supervises 3
 *   user-agent  → consultant 3
 *   user-other  → consultant 4, nobody's supervisor and supervised by nobody
 *   user-new    → no consultant profile (a fresh signup)
 */
export function defaultOrg(): Org {
  return {
    consultants: {
      1: "user-admin",
      2: "user-sup",
      3: "user-agent",
      4: "user-other",
    },
    administrators: [1],
    supervision: [
      // A supervisor row pointing at itself is how the roles screen marks the
      // role; see roleManagement/access.
      { supervisor_id: 2, supervised_id: 2 },
      { supervisor_id: 2, supervised_id: 3 },
    ],
    companies: [
      { id: 10, name: "Alphatech" },
      { id: 11, name: "Betasoft" },
    ],
    clients: [
      {
        id: 100,
        firstname: "Ana",
        lastname: "Ruiz",
        email: "ana@example.com",
        company_id: 10,
      },
      {
        id: 101,
        firstname: "Beto",
        lastname: "Sosa",
        email: "beto@example.com",
        company_id: 11,
      },
      {
        id: 102,
        firstname: "Carla",
        lastname: "Toro",
        email: "carla@example.com",
        company_id: null,
      },
    ],
    calls: [
      // Ana has spoken to the agent, the supervisor and the outsider.
      { id: 1, client_id: 100, consultant_id: 3, summary: "agent on Ana" },
      { id: 2, client_id: 100, consultant_id: 2, summary: "supervisor on Ana" },
      { id: 3, client_id: 100, consultant_id: 4, summary: "other on Ana" },
      // Beto only to the outsider.
      { id: 4, client_id: 101, consultant_id: 4, summary: "other on Beto" },
    ],
  };
}

type Where = Record<string, unknown> | undefined;

function inFilter(where: Where, key: string): number[] | undefined {
  const clause = where?.[key] as { in?: number[] } | number | undefined;
  if (typeof clause === "number") return [clause];
  return clause?.in;
}

function pick<T extends Record<string, unknown>>(
  row: T,
  select: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!select) return row;
  return Object.fromEntries(
    Object.keys(select)
      .filter((key) => key in row)
      .map((key) => [key, row[key]]),
  );
}

export function fakeDb(org: Org = defaultOrg()) {
  const companyOf = (id: number | null) =>
    org.companies.find((company) => company.id === id) ?? null;

  const callRows = (clientId: number, where: Where) => {
    const allowed = inFilter(where, "consultant_id");
    return org.calls
      .filter((call) => call.client_id === clientId)
      .filter((call) => !allowed || allowed.includes(call.consultant_id))
      .map((call) => ({
        ...call,
        name: `Call ${call.id}`,
        date: new Date("2026-01-01T00:00:00Z"),
        type: "support",
        duration: 60,
        feedback: "",
        main_ideas: [],
        sentiment_analysis: "",
        output: "",
        satisfaction: 7,
        diarized_transcript: [{ speaker: "A", text: call.summary }],
        call_emotions: [],
      }));
  };

  const createdCalls: Record<string, unknown>[] = [];

  const db = {
    consultant: {
      findFirst: async ({ where }: { where: { user_id: string } }) => {
        const entry = Object.entries(org.consultants).find(
          ([, userId]) => userId === where.user_id,
        );
        return entry ? { id: Number(entry[0]) } : null;
      },
      findMany: async () =>
        Object.keys(org.consultants).map((id) => ({
          id: Number(id),
          firstname: `C${id}`,
          lastname: "Test",
        })),
    },
    administration: {
      findFirst: async ({ where }: { where: { administrator_id: number } }) =>
        org.administrators.includes(where.administrator_id)
          ? { administrator_id: where.administrator_id }
          : null,
    },
    supervision: {
      findFirst: async ({
        where,
      }: {
        where: { supervisor_id: number; supervised_id?: number };
      }) =>
        org.supervision.find(
          (row) =>
            row.supervisor_id === where.supervisor_id &&
            (where.supervised_id === undefined ||
              row.supervised_id === where.supervised_id),
        ) ?? null,
      findMany: async ({ where }: { where: { supervisor_id: number } }) =>
        org.supervision.filter(
          (row) => row.supervisor_id === where.supervisor_id,
        ),
    },
    company: {
      findMany: async () =>
        org.companies.map((company) => ({
          ...company,
          address: null,
          _count: {
            client: org.clients.filter((c) => c.company_id === company.id)
              .length,
          },
        })),
      findUnique: async ({ where }: { where: { id: number } }) =>
        companyOf(where.id),
    },
    client: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: number };
        include?: { calls?: { where?: Where } };
      }) => {
        const client = org.clients.find((c) => c.id === where.id);
        if (!client) return null;
        return {
          ...client,
          company: companyOf(client.company_id),
          ...(include?.calls
            ? { calls: callRows(client.id, include.calls.where) }
            : {}),
        };
      },
      findMany: async ({
        where,
        select,
      }: {
        where?: { company_id?: number; calls?: { some?: Where } };
        select?: Record<string, unknown>;
      } = {}) => {
        let rows = org.clients;
        if (where?.company_id !== undefined) {
          rows = rows.filter((c) => c.company_id === where.company_id);
        }
        if (where?.calls?.some) {
          const some = where.calls.some;
          rows = rows.filter((c) => callRows(c.id, some).length > 0);
        }
        return rows.map((client) =>
          pick(
            {
              ...client,
              company: select?.company
                ? (() => {
                    const company = companyOf(client.company_id);
                    return company
                      ? { id: company.id, name: company.name }
                      : null;
                  })()
                : companyOf(client.company_id),
            },
            select,
          ),
        );
      },
    },
    calls: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 900 + createdCalls.length, ...data };
        createdCalls.push(row);
        return row;
      },
    },
    emotions: {
      upsert: async ({ create }: { create: { name: string } }) => ({
        id: 1,
        ...create,
      }),
    },
    call_emotions: { create: async () => ({}) },
    user: {
      findUnique: async () => null,
      create: async ({
        data,
        select,
      }: {
        data: Record<string, unknown>;
        select?: Record<string, unknown>;
      }) => pick({ id: "user-created", ...data }, select),
    },
  };

  return { db: db as unknown as PrismaClient, createdCalls };
}

/** The tRPC context a signed-in request would carry. */
export function contextFor(
  db: PrismaClient,
  userId: string | null,
  headers: Headers = new Headers(),
) {
  const session = userId
    ? ({
        user: { id: userId },
        expires: new Date(Date.now() + 60_000).toISOString(),
      } as Session)
    : null;
  return { db, session, headers };
}

/** The tRPC error code a rejected call carries, or "RESOLVED". */
export async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TRPCError) return error.code;
    throw error;
  }
  return "RESOLVED";
}
