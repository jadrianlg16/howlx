import {
  expect,
  describe,
  it,
  jest,
  beforeAll,
  beforeEach,
} from "@jest/globals";
import bcrypt from "bcryptjs";

/**
 * The iOS client's token login, `POST /api/app/auth/login`: one answer for
 * every wrong credential, and a 429 with Retry-After once the throttle in
 * server/auth/loginThrottle.ts has seen enough of them.
 */

const PASSWORD = "Correct!horse1";
let mockHash = "";

jest.mock("@/server/db", () => ({
  db: {
    user: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        where.email === "ana@example.com"
          ? {
              id: "user-ana",
              email: "ana@example.com",
              name: "Ana",
              hashedPassword: mockHash,
            }
          : null,
    },
  },
}));

import { POST } from "@/app/api/app/auth/login/route";
import { LoginGate } from "@/server/auth/loginThrottle";

beforeAll(async () => {
  process.env.JWT_SECRET = "test-secret-for-ios-tokens";
  mockHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(() => {
  // Each case starts with clean counts.
  globalThis._loginGate = new LoginGate();
});

function attempt(email: string, password: string, address = "203.0.113.5") {
  return POST(
    new Request("http://localhost/api/app/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": address,
      },
      body: JSON.stringify({ email, password }),
    }),
  );
}

describe("POST /api/app/auth/login", () => {
  it("issues a token for the right password", async () => {
    const response = await attempt("ana@example.com", PASSWORD);
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty("token");
  });

  it("answers an unknown address and a wrong password the same way", async () => {
    const unknown = await attempt("nobody@example.com", "whatever");
    const wrong = await attempt("ana@example.com", "whatever");
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await unknown.json()).toEqual(await wrong.json());
  });

  it("refuses the sixth attempt after five wrong passwords, even the right one", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await attempt("ana@example.com", `wrong-${i}`)).status).toBe(401);
    }

    const refused = await attempt("ana@example.com", PASSWORD);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("60");
    const body = (await refused.json()) as {
      error: string;
      retryAfterSeconds: number;
    };
    expect(body.retryAfterSeconds).toBe(60);
    expect(body.error).toMatch(/Demasiados intentos/);
  });

  it("throttles an unknown address exactly like a real one", async () => {
    // Otherwise the 429 itself would say which addresses have accounts.
    for (let i = 0; i < 5; i++) await attempt("nobody@example.com", "x");
    expect((await attempt("nobody@example.com", "x")).status).toBe(429);
  });

  it("refuses an address that has sprayed many accounts", async () => {
    for (let i = 0; i < 20; i++) {
      await attempt(`user${i}@example.com`, "x", "198.51.100.66");
    }
    const refused = await attempt("ana@example.com", PASSWORD, "198.51.100.66");
    expect(refused.status).toBe(429);
    // The same account from somewhere else is unaffected.
    expect((await attempt("ana@example.com", PASSWORD)).status).toBe(200);
  });

  it("forgets earlier failures once the right password goes through", async () => {
    for (let i = 0; i < 4; i++) await attempt("ana@example.com", "wrong");
    expect((await attempt("ana@example.com", PASSWORD)).status).toBe(200);
    for (let i = 0; i < 4; i++) await attempt("ana@example.com", "wrong");
    expect((await attempt("ana@example.com", PASSWORD)).status).toBe(200);
  });
});
