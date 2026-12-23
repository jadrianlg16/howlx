import { expect, describe, it, jest, beforeEach } from "@jest/globals";

/**
 * Client Insight and the AI tools beside it, run through the real routers.
 *
 * Each case calls a procedure through a tRPC caller with an in-memory
 * database (see fakeDb.ts), as one of the users in `defaultOrg()`. next-auth,
 * Prisma and the model are replaced; the routers, the procedures and the
 * authorization helpers are not.
 */

// trpc.ts imports these for the HTTP context; a caller supplies its own.
jest.mock("@/server/auth", () => ({ auth: jest.fn() }));
jest.mock("@/server/db", () => ({ db: {} }));
// ESM-only, and only used to serialise HTTP responses, which a caller skips.
jest.mock("superjson", () => ({
  __esModule: true,
  default: {
    serialize: (value: unknown) => ({ json: value }),
    deserialize: (payload: { json: unknown }) => payload.json,
  },
}));

const generateClientInsight = jest.fn(async (calls: unknown[]) => ({
  clientName: "x",
  lastContact: new Date(),
  summary: "",
  keyEmotions: [],
  commonTopics: [],
  recommendation: "",
  reports: calls,
}));
jest.mock("@/app/smartRecom/services/clientInsightService", () => ({
  generateClientInsight: (calls: unknown[]) => generateClientInsight(calls),
}));

const chatClientController = jest.fn(
  async (_message: string, _clients: unknown[]) => "ok",
);
jest.mock("@/app/smartRecom/services/conversationalClientResolver", () => ({
  chatClientController: (message: string, clients: unknown[]) =>
    chatClientController(message, clients),
}));

const generateAISummaryFromMetrics = jest.fn(async () => "summary");
jest.mock("@/app/smartRecom/services/aiSummaryService", () => ({
  generateAISummaryFromMetrics: () => generateAISummaryFromMetrics(),
}));

// Imported after the mocks above are registered.
import { createCallerFactory, createTRPCRouter } from "@/server/api/trpc";
import { clientInsightRouter } from "@/app/smartRecom/routers/clientInsight";
import { clientResolverRouter } from "@/app/smartRecom/routers/clientResolver";
import { feedbackManagerRouter } from "@/app/smartRecom/routers/feedbackManager";
import { readableConsultantIds } from "@/server/api/authz";
import { codeOf, contextFor, fakeDb } from "./fakeDb";

const router = createTRPCRouter({
  clientInsight: clientInsightRouter,
  clientResolver: clientResolverRouter,
  feedbackManager: feedbackManagerRouter,
});
const createCaller = createCallerFactory(router);

function callerAs(userId: string) {
  const { db, createdCalls } = fakeDb();
  return { api: createCaller(contextFor(db, userId)), db, createdCalls };
}

/** Call ids that reached the model for a briefing. */
function briefedCallIds(): number[] {
  const calls = generateClientInsight.mock.calls[0]?.[0] as
    | { id: number }[]
    | undefined;
  return (calls ?? []).map((call) => call.id).sort();
}

beforeEach(() => {
  generateClientInsight.mockClear();
  chatClientController.mockClear();
  generateAISummaryFromMetrics.mockClear();
});

describe("readableConsultantIds", () => {
  it("is everyone for an administrator", async () => {
    const { db } = fakeDb();
    await expect(readableConsultantIds(db, "user-admin")).resolves.toBe("all");
  });

  it("is the supervisor and the people they supervise", async () => {
    const { db } = fakeDb();
    const ids = await readableConsultantIds(db, "user-sup");
    expect([...(ids as number[])].sort()).toEqual([2, 3]);
  });

  it("is only themself for a consultant", async () => {
    const { db } = fakeDb();
    await expect(readableConsultantIds(db, "user-agent")).resolves.toEqual([3]);
  });

  it("refuses an account with no consultant profile", async () => {
    const { db } = fakeDb();
    await expect(readableConsultantIds(db, "user-new")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("clientInsight.getClientInsight", () => {
  it("refuses an account with no consultant profile, before any model call", async () => {
    // The reviewer's proof of concept: a fresh signup asked for client 3's
    // briefing and received other consultants' summaries and transcripts.
    const { api } = callerAs("user-new");
    await expect(
      codeOf(api.clientInsight.getClientInsight({ id: 100 })),
    ).resolves.toBe("FORBIDDEN");
    expect(generateClientInsight).not.toHaveBeenCalled();
  });

  it("briefs a consultant from their own calls only", async () => {
    const { api } = callerAs("user-agent");
    await api.clientInsight.getClientInsight({ id: 100 });
    expect(briefedCallIds()).toEqual([1]);
  });

  it("briefs a supervisor from their own and their team's calls", async () => {
    const { api } = callerAs("user-sup");
    await api.clientInsight.getClientInsight({ id: 100 });
    expect(briefedCallIds()).toEqual([1, 2]);
  });

  it("briefs an administrator from every call", async () => {
    const { api } = callerAs("user-admin");
    await api.clientInsight.getClientInsight({ id: 100 });
    expect(briefedCallIds()).toEqual([1, 2, 3]);
  });

  it("asks for the newest calls first, since a long history is cut at the end", async () => {
    const { api, db } = callerAs("user-admin");
    const findUnique = jest.spyOn(db.client, "findUnique");
    await api.clientInsight.getClientInsight({ id: 100 });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          calls: expect.objectContaining({
            orderBy: [{ date: "desc" }, { id: "desc" }],
          }),
        },
      }),
    );
  });

  it("answers a client with only other people's calls as having none", async () => {
    // Beto has calls, but none the agent may read. "No calls" rather than
    // "forbidden", so the answer does not reveal that a colleague called.
    const { api } = callerAs("user-agent");
    await expect(
      api.clientInsight.getClientInsight({ id: 101 }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "No calls found for this client",
    });
    expect(generateClientInsight).not.toHaveBeenCalled();
  });
});

describe("clientResolver.conversationalResolve", () => {
  const namesSent = () =>
    (
      chatClientController.mock.calls[0]?.[1] as
        | { firstname: string }[]
        | undefined
    )?.map((c) => c.firstname);

  it("refuses an account with no consultant profile", async () => {
    const { api } = callerAs("user-new");
    await expect(
      codeOf(api.clientResolver.conversationalResolve({ message: "Ana" })),
    ).resolves.toBe("FORBIDDEN");
    expect(chatClientController).not.toHaveBeenCalled();
  });

  it("puts only clients with a readable call into the prompt", async () => {
    const { api } = callerAs("user-agent");
    await api.clientResolver.conversationalResolve({ message: "Ana" });
    expect(namesSent()).toEqual(["Ana"]);
  });

  it("sends no contact details at all", async () => {
    const { api } = callerAs("user-admin");
    await api.clientResolver.conversationalResolve({ message: "Ana" });
    const sent = chatClientController.mock.calls[0]?.[1] as object[];
    expect(sent).toHaveLength(3);
    for (const client of sent) expect(client).not.toHaveProperty("email");
  });
});

describe("feedbackManager.generateAISummary", () => {
  it("refuses an account with no consultant profile", async () => {
    const { api } = callerAs("user-new");
    await expect(
      codeOf(
        api.feedbackManager.generateAISummary({ metrics: {}, interval: "dia" }),
      ),
    ).resolves.toBe("FORBIDDEN");
    expect(generateAISummaryFromMetrics).not.toHaveBeenCalled();
  });
});
