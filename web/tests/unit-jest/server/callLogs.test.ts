import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import { fakeDb } from "./fakeDb";

/**
 * `GET /api/callLogs`, the main call listing, scoped by the same rule as the
 * rest of the product (`readableConsultantIds`), as each user in
 * `defaultOrg()`. The SQL itself is replaced: what is checked is which
 * consultants' calls it was asked for.
 */

let mockUserId = "user-agent";
const mockDb = fakeDb().db;
const mockQuery = jest.fn(async (_sql: string, _params?: unknown[]) => [
  {
    id: 1,
    callDate: "2026-01-01T00:00:00Z",
    clientCompany: null,
    time: "60",
  },
]);

jest.mock("@/server/auth", () => ({
  auth: async () => ({ user: { id: mockUserId } }),
}));
jest.mock("@/server/db", () => ({
  get db() {
    return mockDb;
  },
}));
jest.mock("@/lib/database", () => ({
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
}));

import { GET } from "@/app/api/callLogs/route";

async function logsAs(userId: string, filter?: number) {
  mockUserId = userId;
  const url = new URL("http://localhost/api/callLogs");
  if (filter !== undefined)
    url.searchParams.set("consultant_id", String(filter));
  return GET(new Request(url));
}

/** The consultant ids the query was limited to; null means everyone. */
function askedFor(): number[] | null {
  const params = mockQuery.mock.calls[0]?.[1] as [number[] | null];
  return params[0] === null ? null : [...params[0]].sort();
}

beforeEach(() => {
  mockQuery.mockClear();
});

describe("GET /api/callLogs", () => {
  it("lists every consultant's calls for an administrator", async () => {
    expect((await logsAs("user-admin")).status).toBe(200);
    expect(askedFor()).toBeNull();
  });

  it("lists a supervisor's own calls and their team's", async () => {
    expect((await logsAs("user-sup")).status).toBe(200);
    expect(askedFor()).toEqual([2, 3]);
  });

  it("lists only a consultant's own calls", async () => {
    expect((await logsAs("user-agent")).status).toBe(200);
    expect(askedFor()).toEqual([3]);
  });

  it("answers 404 for an account with no consultant profile, without querying", async () => {
    expect((await logsAs("user-new")).status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("narrows to one consultant the caller may read", async () => {
    expect((await logsAs("user-sup", 3)).status).toBe(200);
    expect(askedFor()).toEqual([3]);

    mockQuery.mockClear();
    expect((await logsAs("user-admin", 4)).status).toBe(200);
    expect(askedFor()).toEqual([4]);
  });

  it("refuses to narrow to a consultant the caller may not read", async () => {
    expect((await logsAs("user-sup", 4)).status).toBe(403);
    expect((await logsAs("user-agent", 2)).status).toBe(403);
    expect((await logsAs("user-agent", Number.NaN)).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns durations as seconds and dates as days", async () => {
    const rows = (await (await logsAs("user-agent")).json()) as {
      callDate: string;
      time: number;
      clientCompany: string;
    }[];
    expect(rows[0]).toMatchObject({
      callDate: "2026-01-01",
      time: 60,
      clientCompany: "Sin empresa",
    });
  });
});
