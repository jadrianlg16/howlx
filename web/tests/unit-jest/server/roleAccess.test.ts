import { expect, describe, it, jest, beforeEach } from "@jest/globals";

/**
 * `PUT /api/roleManagement/access` changes a user's role in several
 * statements. They must be one transaction on one connection: BEGIN, every
 * statement, then COMMIT, or ROLLBACK if anything fails. The route used to
 * send each statement, BEGIN and COMMIT included, through a fresh pooled
 * connection, so nothing was ever rolled back.
 *
 * `pg` is replaced by a pool whose connections record what they were sent and
 * answer from a small table of canned rows.
 */

interface Recorded {
  connection: number;
  sql: string;
}

const mockLog: Recorded[] = [];
const mockReleases: { connection: number; error: unknown }[] = [];
let mockConnections = 0;
/** Rows for `SELECT COUNT(*) ... FROM calls`: whether the user owns calls. */
let mockOwnedCalls = 0;
let mockFailOn: RegExp | null = null;

function mockAnswer(sql: string): Record<string, unknown>[] {
  if (mockFailOn?.test(sql)) throw new Error("connection lost");
  if (/FROM consultant WHERE user_id/.test(sql)) return [{ id: 7 }];
  if (/FROM administration WHERE administrator_id = \$1 LIMIT 1/.test(sql))
    return [];
  if (/FROM "User"/.test(sql))
    return [{ id: "user-7", email: "ana@example.com", name: "Ana Ruiz" }];
  if (/FROM calls/.test(sql)) return [{ n: mockOwnedCalls }];
  return [];
}

jest.mock("pg", () => {
  class Pool {
    async connect() {
      const connection = ++mockConnections;
      return {
        query: async (sql: string) => {
          mockLog.push({ connection, sql });
          return { rows: mockAnswer(sql) };
        },
        release: (error?: unknown) => {
          mockReleases.push({ connection, error });
        },
      };
    }
  }
  return { __esModule: true, default: { Pool }, Pool };
});

jest.mock("@/server/auth", () => ({
  auth: async () => ({ user: { id: "admin-user" } }),
}));
jest.mock("@/app/api/roles/utils", () => ({
  getUserRoleFromDb: async () => ({
    userId: "admin-user",
    consultantId: "1",
    role: "administrator",
  }),
}));

import { PUT } from "@/app/api/roleManagement/access/route";

function put(body: Record<string, unknown>) {
  return PUT(
    new Request("http://localhost/api/roleManagement/access", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  mockLog.length = 0;
  mockReleases.length = 0;
  mockConnections = 0;
  mockOwnedCalls = 0;
  mockFailOn = null;
});

describe("PUT /api/roleManagement/access", () => {
  it("runs every statement on one connection between BEGIN and COMMIT", async () => {
    const response = await put({ userId: "user-7", accessLevel: "supervisor" });

    expect(response.status).toBe(200);
    expect(new Set(mockLog.map((entry) => entry.connection)).size).toBe(1);
    expect(mockLog[0]?.sql).toBe("BEGIN");
    expect(mockLog.at(-1)?.sql).toBe("COMMIT");
    expect(
      mockLog.some((entry) => /INSERT INTO supervision/.test(entry.sql)),
    ).toBe(true);
    expect(mockReleases).toEqual([{ connection: 1, error: undefined }]);
  });

  it("rolls everything back when a statement fails halfway", async () => {
    // The old roles are deleted, then the new one fails to insert.
    mockFailOn = /INSERT INTO supervision/;

    const response = await put({ userId: "user-7", accessLevel: "supervisor" });

    expect(response.status).toBe(500);
    const sql = mockLog.map((entry) => entry.sql);
    expect(sql).toContain(
      "DELETE FROM administration WHERE administrator_id = $1",
    );
    expect(sql.at(-1)).toBe("ROLLBACK");
    expect(sql).not.toContain("COMMIT");
    expect(new Set(mockLog.map((entry) => entry.connection)).size).toBe(1);
    expect(mockReleases).toHaveLength(1);
  });

  it("rolls back a refusal and answers it as a conflict", async () => {
    mockOwnedCalls = 3;

    const response = await put({ userId: "user-7", accessLevel: "unassigned" });

    expect(response.status).toBe(409);
    const sql = mockLog.map((entry) => entry.sql);
    expect(sql.at(-1)).toBe("ROLLBACK");
    expect(sql.some((s) => s.startsWith("DELETE FROM consultant"))).toBe(false);
  });

  it("throws away a connection whose ROLLBACK also failed", async () => {
    mockFailOn = /INSERT INTO supervision|ROLLBACK/;

    await put({ userId: "user-7", accessLevel: "supervisor" });

    expect(mockReleases).toHaveLength(1);
    expect(mockReleases[0]?.error).toBeInstanceOf(Error);
  });
});
