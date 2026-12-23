/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";

/**
 * The company and client edit panels.
 *
 * The panel stays mounted while the administrator goes from one record to the
 * next, so these cases move between records and in and out of editing inside
 * one render, the way the page does.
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

import ClientColumn from "@/app/_components/clients/clientColumn";
import CompanyColumn from "@/app/_components/clients/companyColumn";
import { fakeApi } from "../fakeApi";

const company = (id: number, name: string, city: string) => ({
  id,
  name,
  client_since: new Date("2024-03-01T00:00:00Z"),
  satisfaction: null,
  address: { id, country: "México", state: "NL", city, street: "Calle 1" },
  _count: { client: 0 },
});

const client = (id: number, firstname: string, company_id: number) => ({
  id,
  firstname,
  lastname: "Test",
  email: `${firstname.toLowerCase()}@example.com`,
  company_id,
});

const editCompany = jest.fn((input: { id: number }) => input);
const editClient = jest.fn((input: { id: number }) => input);

function setup(Column: typeof CompanyColumn) {
  const { Wrapper, queryClient } = fakeApi({
    // A fresh object per answer, as a refetch over the network gives.
    "company.getById": (id: number) =>
      id === 1 ? company(1, "ACME", "Monterrey") : company(2, "Globex", "León"),
    "company.getAll": () => [
      company(1, "ACME", "Monterrey"),
      company(2, "Globex", "León"),
    ],
    "company.editCompany": editCompany,
    "companyClient.getById": (id: number) =>
      id === 1 ? client(1, "Ana", 1) : client(2, "Beto", 2),
    "companyClient.editClient": editClient,
  });

  const Page = () => {
    const [id, setId] = useState(1);
    const [editing, setEditing] = useState(true);
    const open = (next: number, edit: boolean) => () => {
      setId(next);
      setEditing(edit);
    };
    return (
      <>
        <button onClick={open(1, true)}>edit 1</button>
        <button onClick={open(2, true)}>edit 2</button>
        <button onClick={open(1, false)}>view 1</button>
        <Column id={id} editing={editing} setEditing={setEditing} />
      </>
    );
  };
  render(<Page />, { wrapper: Wrapper });
  return queryClient;
}

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[data-cy="${name}"]`);
const type = (name: string, value: string) =>
  fireEvent.change(field(name)!, { target: { value } });
const click = (label: string) => fireEvent.click(screen.getByText(label));
const showing = (name: string, value: string) =>
  waitFor(() => expect(field(name)?.value).toBe(value));

beforeEach(() => {
  jest.clearAllMocks();
});

describe("CompanyColumn", () => {
  it("shows the record being edited, not the one edited before it", async () => {
    setup(CompanyColumn);
    await showing("company-name", "ACME");

    click("edit 2");
    await showing("company-name", "Globex");
    expect(field("company-city")?.value).toBe("León");

    // Already in the cache this time, so nothing unmounts in between.
    click("edit 1");
    await showing("company-name", "ACME");
    expect(field("company-city")?.value).toBe("Monterrey");
  });

  it("saves the second record's own values under its own id", async () => {
    setup(CompanyColumn);
    await showing("company-name", "ACME");
    type("company-city", "Saltillo");

    click("edit 2");
    await showing("company-name", "Globex");
    type("company-street", "Calle 2");
    click("Guardar");

    await waitFor(() => expect(editCompany).toHaveBeenCalledTimes(1));
    expect(editCompany.mock.calls[0]?.[0]).toMatchObject({
      id: 2,
      name: "Globex",
      address: { city: "León", street: "Calle 2" },
    });
  });

  it("discards the edits on Cancelar", async () => {
    setup(CompanyColumn);
    await showing("company-name", "ACME");
    type("company-name", "ACME 2");
    type("company-city", "Saltillo");
    await showing("company-name", "ACME 2");

    click("Cancelar");
    expect(await screen.findByText("Monterrey")).toBeTruthy();
    expect(screen.queryByText("Saltillo")).toBeNull();

    click("Editar");
    await showing("company-name", "ACME");
    expect(field("company-city")?.value).toBe("Monterrey");
  });

  it("discards them too when the record is reopened just to read it", async () => {
    setup(CompanyColumn);
    await showing("company-name", "ACME");
    type("company-city", "Saltillo");

    click("view 1");
    expect(await screen.findByText("Monterrey")).toBeTruthy();
    click("edit 1");
    await showing("company-city", "Monterrey");
  });

  it("keeps what is being typed through a background refetch", async () => {
    const queryClient = setup(CompanyColumn);
    await showing("company-name", "ACME");
    type("company-name", "ACME 2");

    await act(() => queryClient.invalidateQueries());
    expect(field("company-name")?.value).toBe("ACME 2");

    // And saves it: the field and what is sent are the same value.
    type("company-city", "Saltillo");
    click("Guardar");
    await waitFor(() => expect(editCompany).toHaveBeenCalledTimes(1));
    expect(editCompany.mock.calls[0]?.[0]).toMatchObject({
      name: "ACME 2",
      address: { city: "Saltillo" },
    });
  });
});

describe("ClientColumn", () => {
  const picker = () => field("client-company");

  it("shows each client's own values, company included", async () => {
    setup(ClientColumn);
    await showing("client-firstname", "Ana");
    expect(picker()?.value).toBe("1");

    click("edit 2");
    await showing("client-firstname", "Beto");
    expect(field("client-email")?.value).toBe("beto@example.com");
    expect(picker()?.value).toBe("2");
  });

  it("discards the edits on Cancelar, company included", async () => {
    setup(ClientColumn);
    await showing("client-firstname", "Ana");
    type("client-firstname", "Anabel");
    fireEvent.change(picker()!, { target: { value: "2" } });
    expect(picker()?.value).toBe("2");

    click("Cancelar");
    click("Editar");
    await showing("client-firstname", "Ana");
    expect(picker()?.value).toBe("1");
  });

  it("saves the company chosen", async () => {
    setup(ClientColumn);
    await showing("client-firstname", "Ana");
    fireEvent.change(picker()!, { target: { value: "2" } });
    click("Guardar");

    await waitFor(() => expect(editClient).toHaveBeenCalledTimes(1));
    expect(editClient.mock.calls[0]?.[0]).toEqual({
      id: 1,
      firstname: "Ana",
      lastname: "Test",
      email: "ana@example.com",
      company_id: 2,
    });
  });
});
