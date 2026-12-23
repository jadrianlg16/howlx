/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

import ScoringRubric from "@/app/_components/settings/ScoringRubric";

/**
 * The two ways the rubric page can have nothing good to say: it could not be
 * loaded, and a version did not pass. Both have to stay readable on the page.
 */

const RUBRIC = {
  active_body: "Rúbrica incluida",
  default_body: "Rúbrica incluida",
  max_chars: 1000,
  versions: [
    {
      id: 4,
      body: "Otra",
      note: "",
      created_at: "2026-08-13T00:00:00Z",
      validated_at: null,
      is_active: false,
      validation_sample: null,
    },
  ],
};

const answer = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

const fetchMock = jest.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe("ScoringRubric", () => {
  it("says why it could not load, and loads on a retry", async () => {
    fetchMock.mockResolvedValueOnce(
      answer(502, { detail: "The analysis service is unreachable" }),
    );
    render(<ScoringRubric />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The analysis service is unreachable");
    expect(screen.queryByText("Cargando rúbrica…")).toBeNull();

    fetchMock.mockResolvedValueOnce(answer(200, RUBRIC));
    fireEvent.click(screen.getByText("Reintentar"));
    await screen.findByText("Rúbrica de evaluación");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the reason a version failed under that version", async () => {
    const reason = "the report parsed but listed no key topics";
    let verdict: object = { ok: false, reason };
    fetchMock.mockImplementation(async (url) =>
      answer(200, url.endsWith("/validate") ? verdict : RUBRIC),
    );
    render(<ScoringRubric />);

    fireEvent.click(await screen.findByText("Validar"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(reason);

    // Trying again clears the old verdict.
    verdict = { ok: true, reason: null };
    fireEvent.click(await screen.findByText("Validar"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
