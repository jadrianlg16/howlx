import { expect, describe, it, jest, beforeAll } from "@jest/globals";
import jwt from "jsonwebtoken";
import { fakeDb } from "./fakeDb";

/**
 * The iOS app's client list (`GET /api/app/clients/getClients`) follows the
 * same rule as the web pickers: nothing for an account outside the
 * organisation chart, and client email addresses for administrators only.
 */

const mockDb = fakeDb().db;
jest.mock("@/server/db", () => ({
  get db() {
    return mockDb;
  },
}));

import { GET } from "@/app/api/app/clients/getClients/route";

const SECRET = "test-secret-for-ios-tokens";

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
});

function requestAs(userId: string): Request {
  const token = jwt.sign(
    { id: userId, email: `${userId}@example.com` },
    SECRET,
  );
  return new Request("http://localhost/api/app/clients/getClients", {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("GET /api/app/clients/getClients", () => {
  it("refuses a request with no token", async () => {
    const response = await GET(
      new Request("http://localhost/api/app/clients/getClients"),
    );
    expect(response.status).toBe(401);
  });

  it("refuses an account with no consultant profile", async () => {
    const response = await GET(requestAs("user-new"));
    expect(response.status).toBe(403);
  });

  it("gives a consultant names without email addresses", async () => {
    const response = await GET(requestAs("user-agent"));
    expect(response.status).toBe(200);
    const clients = (await response.json()) as { email: string }[];
    expect(clients).toHaveLength(3);
    // Kept as a key, emptied: the iOS decoder expects the field.
    expect(clients.every((client) => client.email === "")).toBe(true);
  });

  it("gives an administrator the email addresses", async () => {
    const response = await GET(requestAs("user-admin"));
    const clients = (await response.json()) as { email: string }[];
    expect(clients.map((client) => client.email)).toContain("ana@example.com");
  });
});
