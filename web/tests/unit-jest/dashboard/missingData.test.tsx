/**
 * @jest-environment jsdom
 */
import {
  expect,
  describe,
  it,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * What the dashboards show when there is no number to show: neither a zero nor
 * a loading animation that never ends.
 */

// ESM-only, and only used to serialise HTTP, which the fake API skips.
jest.mock("superjson", () => ({
  __esModule: true,
  default: { serialize: jest.fn(), deserialize: jest.fn() },
}));

// ESM-only too, and no summary is written in these cases.
jest.mock("@/app/_components/markdown", () => ({ Markdown: () => null }));

import FormsResults from "@/app/_components/dashboard/forms_results/formsResults";
import FeedbackManagerPanel from "@/app/_components/SCD/feedbackManagerPanel";
import { fakeApi } from "../fakeApi";

// jsdom has none, and the charts drawn while loading measure themselves.
global.ResizeObserver = class {
  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = jest.fn();
};

describe("Survey comments", () => {
  const feedback = (id: number, rating: number | null) => ({
    consultant: {
      id,
      firstname: `C${id}`,
      lastname: "Test",
      email: `c${id}@example.com`,
      rating,
      user_id: null,
    },
    client: null,
    consultant_feedback: "Bien",
    timestamp: new Date("2026-08-13T10:00:00Z"),
  });

  it("does not turn an unrated consultant into a zero", async () => {
    const { Wrapper } = fakeApi({
      "consultant.getAll": () => [],
      "feedback.getAll": () => [feedback(1, null), feedback(2, 4.5)],
    });
    render(<FormsResults />, { wrapper: Wrapper });
    expect(await screen.findByText(/Sin calificación/)).toBeTruthy();
    expect(screen.getByText(/4\.5 \/ 5\.0/)).toBeTruthy();
    expect(screen.queryByText(/⭐ 0/)).toBeNull();
  });
});

describe("Feedback Manager", () => {
  const LOADING = [/Cargando métricas/, /Generando análisis/];

  // recharts warns that jsdom gives its charts no size.
  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows a failed load with a retry, and no zeros beside it", async () => {
    const getMetrics = jest.fn(() => {
      throw new Error("No se pudo leer la base de datos");
    });
    const { Wrapper } = fakeApi({
      "user.getConsultantId": () => 3,
      "feedbackManager.getFeedbackMetrics": getMetrics,
    });
    render(<FeedbackManagerPanel />, { wrapper: Wrapper });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("No se pudo leer la base de datos");
    for (const text of LOADING) expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByText(/Satisfacción/)).toBeNull();

    fireEvent.click(screen.getByText("Reintentar"));
    await waitFor(() => expect(getMetrics).toHaveBeenCalledTimes(2));
  });

  it("retries the request that failed when it was the caller's own id", async () => {
    const getConsultantId = jest.fn(() => {
      throw new Error("Sin conexión");
    });
    const { Wrapper } = fakeApi({ "user.getConsultantId": getConsultantId });
    render(<FeedbackManagerPanel />, { wrapper: Wrapper });

    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Reintentar"));
    await waitFor(() => expect(getConsultantId).toHaveBeenCalledTimes(2));
  });

  it("tells an account with no consultant row what it is waiting for", async () => {
    const { Wrapper } = fakeApi({ "user.getConsultantId": () => -1 });
    render(<FeedbackManagerPanel />, { wrapper: Wrapper });
    await screen.findByText("Tu cuenta todavía no está activada");
    for (const text of LOADING) expect(screen.queryByText(text)).toBeNull();
  });
});
