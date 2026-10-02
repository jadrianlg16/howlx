import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import bcrypt from "bcryptjs";
import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * The public sign-up: the form's password policy, one answer whether or not
 * the address is already registered, and a limit per client address.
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
import { codeOf, contextFor } from "./fakeDb";

const createCaller = createCallerFactory(
  createTRPCRouter({ signup: signupRouter }),
);

/** A user table holding one existing account. */
function users(createError?: Error) {
  const created: Record<string, unknown>[] = [];
  const db = {
    user: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        where.email === "taken@example.com" ? { id: "existing" } : null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (createError) throw createError;
        created.push(data);
        return { id: "new" };
      },
    },
  } as unknown as PrismaClient;
  return { db, created };
}

function signupFrom(db: PrismaClient, address = "203.0.113.7") {
  const api = createCaller(
    contextFor(db, null, new Headers({ "x-forwarded-for": address })),
  );
  return (email: string, password = "Str0ng!pass") =>
    api.signup.signup({ name: "New Person", email, password });
}

beforeEach(() => {
  globalThis._signupThrottle = undefined;
});

describe("signup.signup", () => {
  it("creates an account for a new address and returns nothing about it", async () => {
    const { db, created } = users();
    await expect(signupFrom(db)("new@example.com")).resolves.toEqual({
      success: true,
    });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ email: "new@example.com" });
    expect(created[0]?.hashedPassword).not.toBe("Str0ng!pass");
  });

  it("answers a registered address exactly like a new one, after the same work", async () => {
    const { db, created } = users();
    const hash = jest.spyOn(bcrypt, "hash");

    const fresh = await signupFrom(db)("new@example.com");
    const taken = await signupFrom(db)("taken@example.com");

    expect(taken).toEqual(fresh);
    // Hashed in both cases, so the existing address is not the fast one.
    expect(hash).toHaveBeenCalledTimes(2);
    // And the existing account is left alone.
    expect(created.map((row) => row.email)).toEqual(["new@example.com"]);
    hash.mockRestore();
  });

  it("answers the loser of a race for one address the same way", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("unique", {
      code: "P2002",
      clientVersion: "test",
    });
    const { db } = users(duplicate);
    await expect(signupFrom(db)("new@example.com")).resolves.toEqual({
      success: true,
    });
  });

  it("applies the password policy the form shows", async () => {
    const { db } = users();
    await expect(
      codeOf(signupFrom(db)("new@example.com", "abcdef")),
    ).resolves.toBe("BAD_REQUEST");
  });

  it("limits sign-ups from one address, and only that address", async () => {
    const { db } = users();
    const fromOne = signupFrom(db, "198.51.100.40");
    for (let i = 0; i < 10; i++) await fromOne(`user${i}@example.com`);

    await expect(codeOf(fromOne("one-more@example.com"))).resolves.toBe(
      "TOO_MANY_REQUESTS",
    );
    await expect(
      signupFrom(db, "198.51.100.41")("elsewhere@example.com"),
    ).resolves.toEqual({ success: true });
  });
});
