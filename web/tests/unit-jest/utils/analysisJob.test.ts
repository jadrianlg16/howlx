import { afterEach, describe, expect, it, jest } from "@jest/globals";

import {
  AnalysisJobError,
  followAnalysis,
  MAX_SILENCE_MS,
  startAnalysis,
} from "@/app/utils/analysisJob";

/**
 * The analysis runs on the server; these pin down which answers end the wait
 * for it and which are only the browser losing sight of it for a moment.
 */

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const processing = (stage: string) =>
  json({ status: "processing", stage, result: null, error: null });
const completed = () =>
  json({ status: "completed", stage: null, result: { id: "r1" }, error: null });

/** Answers each poll in turn; a thrown entry is a dropped connection. */
function answers(...queue: (Response | Error)[]) {
  const fetchMock = jest.fn(async () => {
    const next = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (next instanceof Error) throw next;
    return next.clone();
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

/** Time that only passes while the poll loop sleeps. */
function fakeClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
  };
}

const failureOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AnalysisJobError) return error;
    throw error;
  }
  throw new Error("It resolved");
};

describe("followAnalysis", () => {
  it("reports each stage and returns the result", async () => {
    answers(
      processing("transcribing"),
      processing("generating_report"),
      completed(),
    );
    const stages: (string | null)[] = [];

    const result = await followAnalysis("a", {
      ...fakeClock(),
      onStage: (stage) => stages.push(stage),
    });

    expect(result).toEqual({ id: "r1" });
    expect(stages).toEqual(["transcribing", "generating_report"]);
  });

  it("survives a dropped connection and a gateway error", async () => {
    answers(
      processing("transcribing"),
      new TypeError("Failed to fetch"),
      json({ error: "The analysis service is unreachable" }, 502),
      completed(),
    );
    await expect(followAnalysis("a", fakeClock())).resolves.toEqual({
      id: "r1",
    });
  });

  it("keeps waiting for as long as the server says it is working", async () => {
    // An hour of polls: a long call on a local model.
    const polls = Array.from({ length: 2400 }, () =>
      processing("transcribing"),
    );
    answers(...polls, completed());
    await expect(followAnalysis("a", fakeClock())).resolves.toEqual({
      id: "r1",
    });
  });

  it("gives up after a long silence, and says the result may still come", async () => {
    answers(new TypeError("Failed to fetch"));
    const clock = fakeClock();
    const error = await failureOf(followAnalysis("a", clock));
    expect(error.kind).toBe("unreachable");
    expect(error.resumable).toBe(true);
    expect(clock.now()).toBeGreaterThan(MAX_SILENCE_MS);
  });

  it("treats an ended session as recoverable and an unknown id as lost", async () => {
    answers(json({ error: "Authentication required" }, 401));
    const signedOut = await failureOf(followAnalysis("a", fakeClock()));
    expect([signedOut.kind, signedOut.resumable]).toEqual(["signed_out", true]);

    answers(json({ detail: "Unknown or expired analysis id" }, 404));
    const lost = await failureOf(followAnalysis("a", fakeClock()));
    expect([lost.kind, lost.resumable]).toEqual(["lost", false]);
  });

  it("passes on the reason of a failed analysis", async () => {
    answers(
      json({ status: "failed", stage: null, result: null, error: "No quota" }),
    );
    const error = await failureOf(followAnalysis("a", fakeClock()));
    expect(error.message).toBe("No quota");
    expect(error.resumable).toBe(false);
  });

  it("stops quietly when aborted", async () => {
    const controller = new AbortController();
    const fetchMock = answers(processing("transcribing"));
    const result = await followAnalysis("a", {
      now: () => 0,
      signal: controller.signal,
      sleep: async () => controller.abort(),
    });
    expect(result).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("startAnalysis", () => {
  const file = new File(["x"], "call.mp3", { type: "audio/mpeg" });

  it("returns the id to follow", async () => {
    answers(json({ request_id: "abc" }));
    await expect(startAnalysis(file)).resolves.toBe("abc");
  });

  it("dates the call on the uploader's calendar", async () => {
    const fetchMock = answers(json({ request_id: "abc" }));
    // 9 pm local time: already the next day in UTC anywhere in the Americas.
    const lastModified = new Date(2026, 11, 22, 21, 0).getTime();
    await startAnalysis(new File(["x"], "call.mp3", { lastModified }));
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { body: FormData },
    ];
    expect(init.body.get("recorded_on")).toBe("2026-12-22");
  });

  it("explains a refusal in the interface's language", async () => {
    answers(json({ detail: "File is larger than 500MB." }, 413));
    const tooLarge = await failureOf(startAnalysis(file));
    expect(tooLarge.message).toMatch(/tamaño máximo de 500MB/);

    answers(json({ error: "x", detail: "fetch failed" }, 502));
    const down = await failureOf(startAnalysis(file));
    expect(down.message).toMatch(/no responde/);

    answers(json({ error: "Tu cuenta todavía no está activada" }, 403));
    const inactive = await failureOf(startAnalysis(file));
    expect(inactive.message).toBe("Tu cuenta todavía no está activada");
  });

  it("explains a connection that dropped during the upload", async () => {
    answers(new TypeError("Failed to fetch"));
    const error = await failureOf(startAnalysis(file));
    expect(error.message).toMatch(/se perdió la conexión/);
  });
});
