import { expect, describe, it, jest } from "@jest/globals";
import type { PrismaClient } from "@prisma/client";
import {
  mintToken,
  hashToken,
  userIdForToken,
  bearerFrom,
} from "@/server/api/tokens";

/**
 * A token is the one credential in this product that lives outside a browser
 * session, so what is asserted here is the properties that make losing the
 * database survivable and losing a token recoverable.
 */

/** A Prisma stand-in that records what it was asked for. */
function fakeDb(record: unknown) {
  const findUnique = jest.fn(async () => record);
  const update = jest.fn(async () => ({}));
  return {
    db: { api_token: { findUnique, update } } as unknown as PrismaClient,
    findUnique,
    update,
  };
}

describe("mintToken", () => {
  it("produces a recognisable, unguessable value", () => {
    const { token, prefix, hash } = mintToken();

    expect(token.startsWith("hlx_")).toBe(true);
    expect(prefix).toBe(token.slice(0, 12));
    // 32 random bytes in base64url, plus the prefix.
    expect(token.length).toBeGreaterThan(40);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("never repeats", () => {
    const tokens = new Set(
      Array.from({ length: 200 }, () => mintToken().token),
    );
    expect(tokens.size).toBe(200);
  });

  it("does not carry the token inside its own hash", () => {
    const { token, hash } = mintToken();
    expect(hash).not.toContain(token.slice(4, 20));
  });
});

describe("hashToken", () => {
  it("is deterministic", () => {
    expect(hashToken("hlx_abc")).toBe(hashToken("hlx_abc"));
  });

  it("separates values that differ by one character", () => {
    expect(hashToken("hlx_abc")).not.toBe(hashToken("hlx_abd"));
  });
});

describe("userIdForToken", () => {
  it("accepts a live token", async () => {
    const { token, hash } = mintToken();
    const { db } = fakeDb({
      id: 1,
      user_id: "user-1",
      token_hash: hash,
      revoked_at: null,
    });

    await expect(userIdForToken(db, token)).resolves.toBe("user-1");
  });

  it("refuses a revoked token", async () => {
    const { token, hash } = mintToken();
    const { db } = fakeDb({
      id: 1,
      user_id: "user-1",
      token_hash: hash,
      revoked_at: new Date(),
    });

    await expect(userIdForToken(db, token)).resolves.toBeNull();
  });

  it("refuses an unknown token", async () => {
    const { token } = mintToken();
    const { db } = fakeDb(null);

    await expect(userIdForToken(db, token)).resolves.toBeNull();
  });

  it("rejects anything without the prefix before reaching the database", async () => {
    // A wrong-shaped value should cost nothing and leave no trace: no query
    // means no timing signal and no load from a scanner throwing garbage.
    const { db, findUnique } = fakeDb(null);

    for (const bad of ["", "Bearer x", "sk-live-whatever", null, undefined]) {
      await expect(userIdForToken(db, bad)).resolves.toBeNull();
    }
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("looks the token up by hash, never by prefix", async () => {
    // Looking up by prefix would turn the displayable fragment into the
    // credential, and the constant-time compare would become load-bearing.
    const { token, hash } = mintToken();
    const { db, findUnique } = fakeDb({
      id: 1,
      user_id: "u",
      token_hash: hash,
      revoked_at: null,
    });

    await userIdForToken(db, token);

    const where = (
      findUnique.mock.calls[0] as unknown as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(where).toEqual({ token_hash: hash });
  });

  it("records use without letting a failed write fail the request", async () => {
    const { token, hash } = mintToken();
    const findUnique = jest.fn(async () => ({
      id: 7,
      user_id: "user-1",
      token_hash: hash,
      revoked_at: null,
    }));
    const update = jest.fn(async () => {
      throw new Error("database is having a moment");
    });
    const db = { api_token: { findUnique, update } } as unknown as PrismaClient;

    await expect(userIdForToken(db, token)).resolves.toBe("user-1");
    expect(update).toHaveBeenCalled();
  });
});

describe("bearerFrom", () => {
  it("reads a bearer header", () => {
    expect(bearerFrom(new Headers({ authorization: "Bearer hlx_abc" }))).toBe(
      "hlx_abc",
    );
  });

  it("is case-insensitive about the scheme", () => {
    expect(bearerFrom(new Headers({ authorization: "bearer hlx_abc" }))).toBe(
      "hlx_abc",
    );
  });

  it("ignores other schemes and malformed headers", () => {
    expect(bearerFrom(new Headers({ authorization: "Basic abc" }))).toBeNull();
    expect(bearerFrom(new Headers({ authorization: "Bearer" }))).toBeNull();
    expect(bearerFrom(new Headers())).toBeNull();
  });
});
