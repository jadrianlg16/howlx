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
 * The "Nueva Empresa" and "Nuevo Cliente" forms: one record per submission,
 * and a refusal the administrator can read next to what they typed.
 */

// ESM-only, and only used to serialise HTTP, which the fake API skips.
jest.mock("superjson", () => ({
  __esModule: true,
  default: { serialize: jest.fn(), deserialize: jest.fn() },
}));
jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

import NewClientModal from "@/app/_components/clients/modals/newClientModal";
import NewCompanyModal from "@/app/_components/clients/modals/newCompanyModal";
import { fakeApi, type Handlers } from "../fakeApi";

const onClose = jest.fn();
const modalProps = {
  isOpen: true,
  onClose,
  setColumnId: jest.fn(),
  setShow: jest.fn(),
};

const type = (name: string, value: string) =>
  fireEvent.change(document.querySelector(`[data-cy="${name}"]`)!, {
    target: { value },
  });
const save = (id: string) =>
  document.querySelector<HTMLButtonElement>(`#${id}`)!;

/** A create that answers when the test says so. */
function slowCreate(answer: unknown) {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const create = jest.fn(async (_input: never) => {
    await done;
    return answer;
  });
  return { create, finish: () => finish() };
}

async function renderClientModal(createClient: Handlers[string]) {
  const { Wrapper } = fakeApi({
    "company.getAll": () => [{ id: 1, name: "ACME" }],
    "companyClient.createClient": createClient,
  });
  render(<NewClientModal {...modalProps} />, { wrapper: Wrapper });
  await screen.findByText("ACME");
  type("client-firstname", "Ana");
  type("client-lastname", "Ruiz");
  type("client-email", "ana@example.com");
  type("client-company", "1");
}

beforeEach(() => {
  jest.clearAllMocks();
  // The forms log each failure these cases provoke.
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("NewCompanyModal", () => {
  it("creates one company from a double click", async () => {
    const { create, finish } = slowCreate({ id: 7, name: "ACME" });
    const { Wrapper } = fakeApi({ "company.createCompany": create });
    render(<NewCompanyModal {...modalProps} />, { wrapper: Wrapper });
    type("company-name", "ACME");

    fireEvent.click(save("save-company-btn"));
    await waitFor(() => expect(save("save-company-btn").disabled).toBe(true));
    fireEvent.click(save("save-company-btn"));
    // Enter in a field submits the form without touching the button.
    fireEvent.submit(document.querySelector("form")!);

    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("NewClientModal", () => {
  it("creates one client from a double click", async () => {
    const { create, finish } = slowCreate({
      id: 7,
      firstname: "Ana",
      lastname: "Ruiz",
    });
    await renderClientModal(create);

    fireEvent.click(save("save-client-btn"));
    await waitFor(() => expect(save("save-client-btn").disabled).toBe(true));
    fireEvent.click(save("save-client-btn"));
    fireEvent.submit(document.querySelector("form")!);

    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("lets the browser check the address", async () => {
    await renderClientModal(jest.fn());
    const email = document.querySelector<HTMLInputElement>(
      '[data-cy="client-email"]',
    );
    expect(email?.type).toBe("email");
  });

  it("says why the client was refused, and lets it be corrected", async () => {
    const create = jest.fn((_input: never): unknown => {
      throw new Error("Ya existe un cliente con ese correo");
    });
    await renderClientModal(create);

    fireEvent.click(save("save-client-btn"));
    await screen.findByText("Ya existe un cliente con ese correo");
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(save("save-client-btn").disabled).toBe(false));

    create.mockReturnValue({ id: 7, firstname: "Ana", lastname: "Ruiz" });
    type("client-email", "ana.ruiz@example.com");
    fireEvent.click(save("save-client-btn"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("creates nothing on Cancelar", async () => {
    const create = jest.fn();
    await renderClientModal(create);
    fireEvent.click(screen.getByText("Cancelar"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(create).not.toHaveBeenCalled();
  });
});
