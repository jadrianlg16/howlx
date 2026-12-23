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
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * Filing a call from its report: it goes to the client that was picked, once,
 * and the report says what it does not know instead of inventing it.
 */

const mockMutate = jest.fn();
const mockQuery = (data: unknown) => ({ useQuery: () => ({ data }) });

jest.mock("@/trpc/react", () => ({
  api: {
    companyClient: {
      getAll: mockQuery([
        {
          id: 100,
          firstname: "Ana",
          lastname: "Ruiz",
          company: { id: 10, name: "Alphatech" },
        },
        {
          id: 101,
          firstname: "Ana",
          lastname: "Ruiz",
          company: { id: 11, name: "Betasoft" },
        },
      ]),
    },
    company: {
      getAll: mockQuery([
        { id: 10, name: "Alphatech" },
        { id: 11, name: "Betasoft" },
      ]),
    },
    user: { getConsultantId: mockQuery(3) },
    notes: { listForCall: mockQuery([]) },
    calls: {
      createCall: {
        useMutation: () => ({ mutate: mockMutate, isPending: false }),
      },
    },
  },
}));
jest.mock("@/app/_components/main/notesPanel", () => ({
  NotesPanel: () => null,
}));
jest.mock("@/app/_components/main/panels/reportExport", () => ({}));

import { ReportDisplay } from "@/app/_components/main/panels/reportDisplay";
import type { FileData } from "@/app/utils/types/main";

const file = (overrides: Partial<FileData> = {}): FileData => ({
  id: "abc",
  name: "call.mp3",
  date: "2026-01-02",
  type: "Soporte",
  duration: "00:01:00",
  report: {
    feedback: "",
    keyTopics: [],
    emotions: [],
    sentiment: "Neutral",
    output: "",
    riskWords: [],
    summary: "",
    rating: 4,
    satisfaction: 8,
  },
  transcript: [],
  ...overrides,
});

const show = (data: FileData) =>
  render(
    <ReportDisplay
      file={data}
      report={data.report}
      transcript={[]}
      title={data.name}
      type={data.type}
      onTitleChange={jest.fn()}
      onSaved={jest.fn()}
    />,
  );

beforeEach(() => {
  mockMutate.mockClear();
});
afterEach(cleanup);

describe("the report of a call", () => {
  it("files it under the picked client when two share a name", () => {
    show(file());
    const [company, client] = screen.getAllByRole("combobox");
    fireEvent.change(company!, { target: { value: "11" } });
    fireEvent.change(client!, { target: { value: "101" } });
    fireEvent.click(screen.getByText("Guardar Llamada"));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: 101 }),
    );
  });

  it("drops the client when the company changes", () => {
    show(file());
    const [company, client] = screen.getAllByRole("combobox");
    fireEvent.change(company!, { target: { value: "11" } });
    fireEvent.change(client!, { target: { value: "101" } });
    fireEvent.change(company!, { target: { value: "10" } });
    fireEvent.click(screen.getByText("Guardar Llamada"));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(
      screen.getByText("Por favor selecciona una empresa y un cliente"),
    ).toBeTruthy();
  });

  it("does not offer to file a call twice", () => {
    show(file({ savedCallId: 7 }));
    expect(screen.queryByText("Guardar Llamada")).toBeNull();
    expect(screen.getByText("Guardada en el historial")).toBeTruthy();
  });

  it("shows a dash, not 0/5, for a saved call's agent rating", () => {
    const saved = file({ id: "saved-7" });
    show({ ...saved, report: { ...saved.report, rating: null } });
    expect(screen.queryByText(/\/5$/)).toBeNull();
    expect(screen.getByText("8/10")).toBeTruthy();
  });

  it("does not paint a negative call green", () => {
    const call = file();
    show({ ...call, report: { ...call.report, sentiment: "Negative" } });
    const [badge] = screen.getAllByText("Negativo");
    expect(badge!.className).toContain("red");
    expect(badge!.className).not.toContain("green");
  });

  it("says when the call was read in parts", () => {
    show(file({ analysis_parts: 3 }));
    expect(screen.getByText(/se leyó en 3 partes/)).toBeTruthy();
    cleanup();
    show(file());
    expect(screen.queryByText(/partes/)).toBeNull();
    cleanup();
    show(file({ analysis_parts: 1, scored_from_notes: true }));
    expect(screen.getByText(/se calificó con notas/)).toBeTruthy();
  });
});
