import {
  expect,
  describe,
  it,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { fakeDb } from "./fakeDb";

/**
 * `/api/admin/*` is the one caller of the API's configuration endpoints. When
 * `HOWLX_ADMIN_TOKEN` is set the API refuses them without it, so the proxy
 * must send it, and only for an administrator.
 */

let mockUserId = "user-admin";
const mockDb = fakeDb().db;

jest.mock("@/server/auth", () => ({
  auth: async () => ({ user: { id: mockUserId } }),
}));
jest.mock("howl/server/db", () => ({
  get db() {
    return mockDb;
  },
}));

const mockFetch = jest.fn(
  async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify({ ok: true }), { status: 200 }),
);
global.fetch = mockFetch as unknown as typeof fetch;

import { POST } from "@/app/api/admin/[...path]/route";

function save() {
  return POST(
    new Request("http://localhost/api/admin/settings", {
      method: "POST",
      body: JSON.stringify({ ai_provider: "google" }),
    }),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
}

/** The Authorization header the proxy sent upstream, if any. */
function sentAuthorization(): string | null {
  const init = mockFetch.mock.calls[0]?.[1];
  return new Headers(init?.headers).get("authorization");
}

beforeEach(() => {
  mockUserId = "user-admin";
  mockFetch.mockClear();
});

afterEach(() => {
  delete process.env.HOWLX_ADMIN_TOKEN;
});

describe("the admin proxy", () => {
  it("sends the admin token as a bearer token when one is set", async () => {
    process.env.HOWLX_ADMIN_TOKEN = "s3cret-admin-token";
    expect((await save()).status).toBe(200);
    expect(sentAuthorization()).toBe("Bearer s3cret-admin-token");
  });

  it("sends no Authorization header when none is set", async () => {
    expect((await save()).status).toBe(200);
    expect(sentAuthorization()).toBeNull();
  });

  it("forwards nothing, token or not, for anyone but an administrator", async () => {
    process.env.HOWLX_ADMIN_TOKEN = "s3cret-admin-token";
    for (const user of ["user-agent", "user-sup", "user-new"]) {
      mockUserId = user;
      expect((await save()).status).toBe(403);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
