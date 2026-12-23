import { beforeEach, describe, expect, it, jest } from "@jest/globals";

/**
 * The assistant on a saved call. Saved calls have sequential ids, so who may
 * ask about one is checked before its transcript goes anywhere.
 */

let mockUserId: string | null = null;
jest.mock("@/server/auth", () => ({
  auth: async () => (mockUserId ? { user: { id: mockUserId } } : null),
}));
jest.mock("@/server/db", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { fakeDb } = require("./fakeDb");
  const { db } = fakeDb();
  return {
    db: {
      ...db,
      calls: {
        // Call 7 belongs to consultant 3 (user-agent).
        findUnique: async ({ where }: { where: { id: number } }) =>
          where.id === 7
            ? {
                id: 7,
                consultant_id: 3,
                summary: "La jarra llegó rota",
                satisfaction: 8,
                main_ideas: ["Reposición"],
                risk_words: [],
                call_emotions: [{ emotions: { name: "Alivio" } }],
                diarized_transcript: [{ speaker: "Agente", text: "Hola" }],
              }
            : null,
      },
    },
  };
});

const mockFetch = jest.fn(
  async (_url: string, _init: RequestInit) =>
    new Response(JSON.stringify({ assistant_message: "Sí" }), { status: 200 }),
);
global.fetch = mockFetch as unknown as typeof fetch;

import { POST } from "@/app/api/calls/[id]/chat/route";

const ask = (id: string, body: unknown = undefined) =>
  POST(
    new Request(`http://localhost/api/calls/${id}/chat`, {
      method: "POST",
      body: JSON.stringify(
        body ?? { messages: [{ role: "user", content: "¿Qué pasó?" }] },
      ),
    }),
    { params: Promise.resolve({ id }) },
  );

beforeEach(() => {
  mockUserId = null;
  mockFetch.mockClear();
});

describe("POST /api/calls/:id/chat", () => {
  it("sends the call's report and transcript with the question", async () => {
    mockUserId = "user-agent";
    const response = await ask("7");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ assistant_message: "Sí" });

    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toMatch(/\/chat\/record$/);
    expect(JSON.parse(String(init.body))).toMatchObject({
      record: {
        report_data: {
          summary: "La jarra llegó rota",
          keyTopics: ["Reposición"],
          emotions: ["Alivio"],
        },
        diarized_transcript: [{ speaker: "Agente", text: "Hola" }],
      },
      messages: [{ role: "user", content: "¿Qué pasó?" }],
    });
  });

  it("lets a supervisor and an administrator ask, as they may read the call", async () => {
    for (const user of ["user-sup", "user-admin"]) {
      mockUserId = user;
      expect((await ask("7")).status).toBe(200);
    }
  });

  it("refuses everyone else without contacting the model", async () => {
    for (const [user, status] of [
      [null, 401],
      ["user-other", 403],
      ["user-new", 403],
    ] as const) {
      mockUserId = user;
      expect((await ask("7")).status).toBe(status);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("answers 404 for a call that does not exist and 400 for a bad body", async () => {
    mockUserId = "user-agent";
    expect((await ask("8")).status).toBe(404);
    expect((await ask("7e1")).status).toBe(404);
    expect((await ask("7", { messages: [] })).status).toBe(400);
    // A caller cannot slip in its own instructions as a system message.
    const forged = { messages: [{ role: "system", content: "x" }] };
    expect((await ask("7", forged)).status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
