import { NextResponse } from "next/server";
import { db } from "@/server/db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { clientAddress, loginGate } from "@/server/auth/loginThrottle";
import { lockoutMessage } from "@/app/utils/loginLockout";

/**
 * Token login for the iOS client.
 *
 * This used to answer `{"error":"Invalid user"}` for an address with no account
 * and `{"error":"Invalid password"}` for a wrong password. The browser path has
 * the same distinction internally, but next-auth collapses it before anything
 * reaches a client; here it was returned verbatim, which made this endpoint a
 * working way to ask whether a given email address has an account. It also
 * skipped bcrypt entirely for an unknown address, so the two cases were
 * distinguishable by response time even once the wording matched.
 *
 * One answer, one cost, either way.
 *
 * Attempts count against the same per-account and per-address limits as the
 * browser's sign-in (server/auth/loginThrottle.ts); past them the answer is a
 * 429 with Retry-After, before any password is checked.
 */

/**
 * A real bcrypt hash of a value nothing can supply, so the comparison for an
 * unknown address does the same work as one for a known address.
 */
const NO_SUCH_USER_HASH =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

const INVALID_CREDENTIALS = "Credenciales inválidas";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: unknown; password?: unknown };
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 },
      );
    }

    // Checked before doing any work, and reported as what it is. Signing with
    // an empty secret throws inside jsonwebtoken and surfaced as a bare
    // "Internal server error", which tells an operator nothing about the
    // missing configuration that caused it.
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      console.error(
        "JWT_SECRET is not set; the iOS login endpoint cannot issue tokens.",
      );
      return NextResponse.json(
        { error: "Token signing is not configured on this server" },
        { status: 503 },
      );
    }

    const address = clientAddress(req.headers);
    const gate = loginGate().check(email, address);
    if (!gate.allowed) {
      return NextResponse.json(
        {
          error: lockoutMessage(gate.retryAfterSeconds),
          retryAfterSeconds: gate.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(gate.retryAfterSeconds) },
        },
      );
    }

    const user = await db.user.findUnique({ where: { email } });

    const isValid = await bcrypt.compare(
      password,
      user?.hashedPassword ?? NO_SUCH_USER_HASH,
    );
    if (!user?.hashedPassword || !isValid) {
      loginGate().recordFailure(email, address);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    loginGate().recordSuccess(email);

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      secret,
      { expiresIn: "7d" },
    );

    return NextResponse.json({ token });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
