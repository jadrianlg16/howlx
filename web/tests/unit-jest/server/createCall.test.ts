import { expect, describe, it, jest } from "@jest/globals";

/**
 * Saving a call: it is filed under the consultant who saves it, whatever id
 * the payload carries.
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
import { callRouter } from "@/server/api/routers/calls";
import { codeOf, contextFor, fakeDb } from "./fakeDb";

const router = createTRPCRouter({ calls: callRouter });
const createCaller = createCallerFactory(router);

function callerAs(userId: string) {
  const { db, createdCalls } = fakeDb();
  return { api: createCaller(contextFor(db, userId)), db, createdCalls };
}

describe("calls.createCall", () => {
  const payload = (consultantId: number) => ({
    name: "Call",
    duration: 60,
    date: new Date("2026-01-01T00:00:00Z"),
    main_ideas: [],
    consultant_id: consultantId,
    client_id: 100,
    risk_words: [],
  });

  it("files a call under the caller", async () => {
    const { api, createdCalls } = callerAs("user-agent");
    await api.calls.createCall(payload(3));
    expect(createdCalls[0]).toMatchObject({
      consultant: { connect: { id: 3 } },
    });
  });

  it("refuses to file a call under somebody else", async () => {
    const { api, createdCalls } = callerAs("user-agent");
    await expect(codeOf(api.calls.createCall(payload(4)))).resolves.toBe(
      "FORBIDDEN",
    );
    expect(createdCalls).toHaveLength(0);
  });

  it("refuses an account with no consultant profile", async () => {
    const { api } = callerAs("user-new");
    await expect(codeOf(api.calls.createCall(payload(3)))).resolves.toBe(
      "FORBIDDEN",
    );
  });
});
