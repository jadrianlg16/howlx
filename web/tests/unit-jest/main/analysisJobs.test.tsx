/**
 * @jest-environment jsdom
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { AnalysisJobList } from "@/app/_components/main/analysisJobList";
import { getJobs, resetAnalyses } from "@/app/_components/main/analysisStore";
import { useAnalysisJobs } from "@/app/_components/main/useAnalysisJobs";
import type { FileData } from "@/app/utils/types/main";

/**
 * An analysis outlives the page that started it, and a recording made in the
 * browser exists nowhere else. These check that neither is lost.
 */

const PENDING_KEY = "howlx-pending-analyses";
const originalFetch = global.fetch;

type Answer = { status: number; body: unknown };
const respond = ({ status, body }: Answer) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

/** One scripted answer per endpoint; the last one repeats. */
function stubApi(start: Answer[], status: Answer[]) {
  const next = (queue: Answer[]) =>
    respond(queue.length > 1 ? queue.shift()! : queue[0]!);
  const fetchMock = jest.fn(async (input: unknown) =>
    next(String(input).endsWith("/start") ? start : status),
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

const accepted = { status: 200, body: { request_id: "req-1" } };
const running = {
  status: 200,
  body: { status: "processing", stage: "transcribing", result: null },
};
const done = {
  status: 200,
  body: { status: "completed", stage: null, result: { id: "r1", name: "c" } },
};
const failed = {
  status: 200,
  body: { status: "failed", stage: null, result: null, error: "Sin cuota" },
};

function Harness({ onCompleted }: { onCompleted: (r: FileData) => void }) {
  const { jobs, analyze, retry, dismiss } = useAnalysisJobs({ onCompleted });
  return (
    <>
      <button onClick={() => analyze(new File(["x"], "call.webm"))}>go</button>
      <AnalysisJobList jobs={jobs} onRetry={retry} onDismiss={dismiss} />
    </>
  );
}

const pending = () => JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "[]");

beforeEach(() => {
  sessionStorage.clear();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  resetAnalyses();
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe("analyses in the workspace", () => {
  it("picks up a running analysis after a reload", async () => {
    stubApi([accepted], [running]);
    const first = render(<Harness onCompleted={jest.fn()} />);
    fireEvent.click(screen.getByText("go"));
    await screen.findByText("Transcribiendo la llamada…");
    expect(pending()).toEqual([{ requestId: "req-1", name: "call.webm" }]);
    first.unmount();
    // A reload keeps sessionStorage and nothing else.
    const kept = sessionStorage.getItem(PENDING_KEY)!;
    resetAnalyses();
    sessionStorage.setItem(PENDING_KEY, kept);

    const fetchMock = stubApi([accepted], [done]);
    const onCompleted = jest.fn();
    render(<Harness onCompleted={onCompleted} />);

    await waitFor(() =>
      expect(onCompleted).toHaveBeenCalledWith(
        { id: "r1", name: "c" },
        expect.any(String),
      ),
    );
    // Followed, not uploaded again.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([]);
    expect(screen.queryByText("call.webm")).toBeNull();
  });

  it("keeps a failed recording, and can send it again", async () => {
    const fetchMock = stubApi([accepted], [failed, done]);
    const onCompleted = jest.fn();
    render(<Harness onCompleted={onCompleted} />);
    fireEvent.click(screen.getByText("go"));

    await screen.findByText("Sin cuota");
    expect(screen.getByText("Descargar grabación")).toBeTruthy();
    expect(pending()).toEqual([]);

    fireEvent.click(screen.getByText("Reintentar"));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    const uploads = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/start"),
    );
    expect(uploads).toHaveLength(2);
    expect(screen.queryByText("Sin cuota")).toBeNull();
  });

  it("asks for the same result again after the session ended", async () => {
    const fetchMock = stubApi([accepted], [{ status: 401, body: {} }, done]);
    const onCompleted = jest.fn();
    render(<Harness onCompleted={onCompleted} />);
    fireEvent.click(screen.getByText("go"));

    await screen.findByText(/Tu sesión terminó/);
    // Still remembered, so signing in again on this tab recovers it too.
    expect(pending()).toHaveLength(1);

    fireEvent.click(screen.getByText("Reintentar"));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    const uploads = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/start"),
    );
    expect(uploads).toHaveLength(1);
  });

  it("delivers a result that arrived while another screen was open", async () => {
    stubApi([accepted], [running, done]);
    const first = render(<Harness onCompleted={jest.fn()} />);
    fireEvent.click(screen.getByText("go"));
    await screen.findByText("Transcribiendo la llamada…");
    first.unmount();
    await waitFor(() => expect(getJobs().length).toBe(0), { timeout: 4000 });
    // Not handed over yet, so a reload now could still recover it.
    expect(pending()).toHaveLength(1);

    const onCompleted = jest.fn();
    render(<Harness onCompleted={onCompleted} />);
    expect(onCompleted).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([]);
  });

  it("keeps a failed recording while another screen is open", async () => {
    stubApi([accepted], [failed]);
    const first = render(<Harness onCompleted={jest.fn()} />);
    fireEvent.click(screen.getByText("go"));
    await screen.findByText("Sin cuota");
    first.unmount();

    render(<Harness onCompleted={jest.fn()} />);
    expect(screen.getByText("Descargar grabación")).toBeTruthy();
  });

  it("leaves nothing for the next person after signing out", async () => {
    stubApi([accepted], [running]);
    render(<Harness onCompleted={jest.fn()} />);
    fireEvent.click(screen.getByText("go"));
    await screen.findByText("Transcribiendo la llamada…");
    act(() => resetAnalyses());
    expect(screen.queryByText("call.webm")).toBeNull();
    expect(pending()).toEqual([]);
  });

  it("forgets a failed analysis once it is dismissed", async () => {
    stubApi([accepted], [{ status: 401, body: {} }]);
    render(<Harness onCompleted={jest.fn()} />);
    fireEvent.click(screen.getByText("go"));
    fireEvent.click(await screen.findByLabelText("Descartar call.webm"));
    expect(screen.queryByText(/Tu sesión terminó/)).toBeNull();
    expect(pending()).toEqual([]);
  });
});
