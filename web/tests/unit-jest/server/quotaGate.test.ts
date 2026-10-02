import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import { NextRequest } from "next/server";

/**
 * Model calls cost the organisation money, so every endpoint that makes one
 * needs a consultant profile: a fresh sign-up waits for an administrator to
 * give it a role before it can spend anything. Checked here for the two
 * routes the tRPC tests do not reach: the middleware in front of the
 * assistants, and the upload route.
 */

let mockProfiles = new Set<string>();
let mockUserId: string | null = "user-new";

jest.mock("next-auth/jwt", () => ({
  getToken: async () =>
    mockUserId ? { id: mockUserId, sub: mockUserId } : null,
}));
jest.mock("howl/lib/database", () => ({
  query: async (_sql: string, params: string[]) =>
    mockProfiles.has(params[0]!) ? [{ "?column?": 1 }] : [],
}));
jest.mock("@/server/auth", () => ({
  auth: async () => (mockUserId ? { user: { id: mockUserId } } : null),
}));
jest.mock("@/server/db", () => ({
  db: {
    consultant: {
      findFirst: async ({ where }: { where: { user_id: string } }) =>
        mockProfiles.has(where.user_id) ? { id: 3 } : null,
    },
  },
}));

const mockFetch = jest.fn(
  async () =>
    new Response(JSON.stringify({ request_id: "x" }), { status: 200 }),
);
global.fetch = mockFetch as unknown as typeof fetch;

import { middleware } from "@/middleware";
import { POST as startAnalysis } from "@/app/api/analyze/start/route";

beforeEach(() => {
  mockProfiles = new Set(["user-agent"]);
  mockUserId = "user-new";
  mockFetch.mockClear();
});

const backend = (path: string) =>
  middleware(
    new NextRequest(`http://localhost/backend/${path}`, { method: "POST" }),
  );

/** NextResponse.next() marks the request to continue with this header. */
const passedThrough = (response: Response) =>
  response.headers.get("x-middleware-next") === "1";

describe("the /backend gate", () => {
  it("refuses the assistants to an account with no consultant profile", async () => {
    for (const path of ["chat", "help/ask"]) {
      const response = await backend(path);
      expect(response.status).toBe(403);
      expect(await response.json()).toHaveProperty("detail");
    }
  });

  it("lets a consultant reach them", async () => {
    mockUserId = "user-agent";
    expect(passedThrough(await backend("chat"))).toBe(true);
    expect(passedThrough(await backend("help/ask"))).toBe(true);
  });

  it("keeps the static paths open to any signed-in account", async () => {
    expect(passedThrough(await backend("providers"))).toBe(true);
    expect(passedThrough(await backend("help/topics"))).toBe(true);
  });

  it("still answers 401 without a session", async () => {
    mockUserId = null;
    expect((await backend("chat")).status).toBe(401);
  });
});

describe("POST /api/analyze/start", () => {
  const upload = () =>
    startAnalysis(
      new Request("http://localhost/api/analyze/start", {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body: "--x--",
      }),
    );

  it("refuses an account with no consultant profile before forwarding anything", async () => {
    const response = await upload();
    expect(response.status).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("forwards a consultant's upload", async () => {
    mockUserId = "user-agent";
    const response = await upload();
    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
