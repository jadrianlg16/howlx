import { expect, describe, it, jest } from "@jest/globals";

/**
 * The client, company and consultant directory, by role.
 *
 * A consultant needs names to file a call against; only an administrator,
 * whose directory screen is the one place that shows them, gets client email
 * addresses; an account outside the organisation chart gets nothing.
 */

// trpc.ts imports these for the HTTP context; a caller supplies its own.
jest.mock("howl/server/auth", () => ({ auth: jest.fn() }));
jest.mock("howl/server/db", () => ({ db: {} }));
// ESM-only, and only used to serialise HTTP responses, which a caller skips.
jest.mock("superjson", () => ({
  __esModule: true,
  default: {
    serialize: (value: unknown) => ({ json: value }),
    deserialize: (payload: { json: unknown }) => payload.json,
  },
}));

import { createCallerFactory, createTRPCRouter } from "@/server/api/trpc";
import { clientRouter } from "@/server/api/routers/companyClient";
import { companyRouter } from "@/server/api/routers/company";
import { consultantRouter } from "@/server/api/routers/consultant";
import { codeOf, contextFor, fakeDb } from "./fakeDb";

const router = createTRPCRouter({
  companyClient: clientRouter,
  company: companyRouter,
  consultant: consultantRouter,
});
const createCaller = createCallerFactory(router);

function callerAs(userId: string) {
  const { db, createdCalls } = fakeDb();
  return { api: createCaller(contextFor(db, userId)), db, createdCalls };
}

describe("the client and company directory", () => {
  it("lists clients for pickers without their email addresses", async () => {
    const { api } = callerAs("user-agent");
    const clients = await api.companyClient.getAll();
    expect(clients).toHaveLength(3);
    for (const client of clients) expect(client).not.toHaveProperty("email");
  });

  it("refuses the picker lists to an account with no consultant profile", async () => {
    const { api } = callerAs("user-new");
    await expect(codeOf(api.companyClient.getAll())).resolves.toBe("FORBIDDEN");
    await expect(codeOf(api.company.getAll())).resolves.toBe("FORBIDDEN");
  });

  it("keeps full client rows, emails included, to administrators", async () => {
    const agent = callerAs("user-agent").api;
    await expect(codeOf(agent.companyClient.get(null))).resolves.toBe(
      "FORBIDDEN",
    );
    await expect(codeOf(agent.companyClient.getById(100))).resolves.toBe(
      "FORBIDDEN",
    );
    await expect(codeOf(agent.company.getById(10))).resolves.toBe("FORBIDDEN");

    const admin = callerAs("user-admin").api;
    const clients = await admin.companyClient.get(null);
    expect(clients.map((c) => c.email)).toContain("ana@example.com");
  });

  it("keeps the consultant roster to administrators", async () => {
    await expect(
      codeOf(callerAs("user-sup").api.consultant.getAll()),
    ).resolves.toBe("FORBIDDEN");
    await expect(
      callerAs("user-admin").api.consultant.getAll(),
    ).resolves.toHaveLength(4);
  });
});
