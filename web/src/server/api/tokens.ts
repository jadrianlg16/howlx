import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type { PrismaClient } from "@prisma/client";

/**
 * Personal API tokens.
 *
 * These let something outside a browser — an MCP server, a script — act as one
 * specific person, limited to exactly what that person can already see.
 *
 * The token is generated here, shown once, and never stored. What is stored is
 * its SHA-256, which is the right primitive for a high-entropy secret: bcrypt
 * and friends exist to make guessing at a low-entropy password expensive, and
 * there is nothing to guess in 32 random bytes. Hashing still matters — a
 * database dump must not hand over working credentials.
 */

/** Recognisable at a glance in a config file or a log someone is scanning. */
const PREFIX = "hlx_";

/** 32 bytes. Base64url, so it survives a header, a URL and a shell unquoted. */
const TOKEN_BYTES = 32;

export interface MintedToken {
  /** The only time this value exists outside the caller's hands. */
  token: string;
  prefix: string;
  hash: string;
}

export function mintToken(): MintedToken {
  const token = PREFIX + randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, prefix: token.slice(0, 12), hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Resolve a bearer token to the user id it belongs to, or null.
 *
 * The lookup is by hash, so the stored value is the index key and the
 * comparison is an equality check the database performs — there is no list to
 * walk and therefore no timing signal about which tokens exist. The explicit
 * constant-time compare afterwards guards the one case that could leak: two
 * rows colliding on prefix is impossible, but a future change that looked up by
 * prefix would silently become vulnerable, and this makes that regression loud.
 */
export async function userIdForToken(
  db: PrismaClient,
  raw: string | null | undefined,
): Promise<string | null> {
  if (!raw?.startsWith(PREFIX)) return null;

  const hash = hashToken(raw);
  const record = await db.api_token.findUnique({
    where: { token_hash: hash },
    select: { id: true, user_id: true, token_hash: true, revoked_at: true },
  });

  if (!record || record.revoked_at !== null) return null;

  const a = Buffer.from(record.token_hash, "utf8");
  const b = Buffer.from(hash, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  // Best-effort: a failed bookkeeping write must not fail an authorized
  // request, and "roughly when was this last used" does not need to be exact.
  void db.api_token
    .update({ where: { id: record.id }, data: { last_used_at: new Date() } })
    .catch(() => undefined);

  return record.user_id;
}

/** The bearer token in an Authorization header, or null. */
export function bearerFrom(headers: Headers): string | null {
  const header = headers.get("authorization");
  if (!header) return null;
  const [scheme, value] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && value ? value : null;
}
