import { expect, describe, it, jest } from "@jest/globals";

/**
 * The public signup procedure: the same password policy as the form, and no
 * password hash in what it returns.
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
import { signupRouter } from "@/server/api/routers/signup";
import { codeOf, contextFor, fakeDb } from "./fakeDb";

const router = createTRPCRouter({ signup: signupRouter });
const createCaller = createCallerFactory(router);

function callerAs(userId: string) {
  const { db, createdCalls } = fakeDb();
  return { api: createCaller(contextFor(db, userId)), db, createdCalls };
}

describe("signup.signup", () => {
  it("never returns the password hash", async () => {
    const { api } = callerAs("anonymous");
    const result = await api.signup.signup({
      name: "New Person",
      email: "new@example.com",
      password: "Str0ng!pass",
    });
    expect(result.user).toEqual({
      id: "user-created",
      name: "New Person",
      email: "new@example.com",
    });
  });

  it("applies the password policy the form shows", async () => {
    const { api } = callerAs("anonymous");
    await expect(
      codeOf(
        api.signup.signup({
          name: "New Person",
          email: "new@example.com",
          password: "abcdef",
        }),
      ),
    ).resolves.toBe("BAD_REQUEST");
  });
});
