/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * The company and client tables: what each button opens, and which pages the
 * bar offers.
 */

// ESM-only, and only used to serialise HTTP, which the fake API skips.
jest.mock("superjson", () => ({
  __esModule: true,
  default: { serialize: jest.fn(), deserialize: jest.fn() },
}));

import ClientTable from "@/app/_components/clients/clientTable";
import CompanyTable from "@/app/_components/clients/companyTable";
import { pageOf } from "@/app/_components/clients/pageOf";
import { fakeApi } from "../fakeApi";

const company = (id: number) => ({
  id,
  name: `Empresa ${id}`,
  client_since: new Date("2024-03-01T00:00:00Z"),
  address: null,
  _count: { client: 1 },
});

const client = (id: number, company_id: number | null) => ({
  id,
  firstname: `Cliente ${id}`,
  lastname: "Test",
  email: `c${id}@example.com`,
  company_id,
  company: company_id === null ? null : company(company_id),
});

/** What the test's server holds; a case may shrink it and refetch. */
let companies = [company(1)];

function renderCompanies() {
  const { Wrapper, queryClient } = fakeApi({
    "company.getAll": () => companies,
  });
  const props = {
    onClick: jest.fn(),
    onSeeClients: jest.fn(),
    openModal: jest.fn(),
    editCompany: jest.fn(),
  };
  render(<CompanyTable {...props} />, { wrapper: Wrapper });
  return { ...props, queryClient };
}

beforeEach(() => {
  companies = [company(1)];
});

describe("pageOf", () => {
  const rows = Array.from({ length: 9 }, (_, i) => i + 1);

  it("counts the rows it is given", () => {
    expect(pageOf(rows, 1, 8)).toMatchObject({ totalPages: 2, currentPage: 1 });
    expect(pageOf(rows.slice(0, 8), 1, 8).totalPages).toBe(1);
  });

  it("falls back to the last page that exists", () => {
    expect(pageOf(rows, 5, 8)).toMatchObject({ rows: [9], currentPage: 2 });
    expect(pageOf(rows.slice(0, 8), 2, 8).rows).toHaveLength(8);
  });

  it("is page one of nothing when there are no rows", () => {
    expect(pageOf([], 3, 8)).toMatchObject({
      rows: [],
      currentPage: 1,
      totalPages: 0,
      firstIndex: 0,
    });
  });
});

describe("CompanyTable", () => {
  it("opens the clients and not the company from Ver clientes", async () => {
    const { onSeeClients, onClick } = renderCompanies();
    fireEvent.click(await screen.findByText("Ver clientes"));
    expect(onSeeClients).toHaveBeenCalledWith(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("offers only the pages the search leaves", async () => {
    companies = Array.from({ length: 12 }, (_, i) => company(i + 1));
    renderCompanies();
    await screen.findByText("Mostrando 1 - 8 de 12 registros");
    expect(screen.queryByRole("button", { name: "2" })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("Buscar..."), {
      target: { value: "Empresa 1" },
    });
    // 1, 10, 11 and 12.
    await screen.findByText("Mostrando 1 - 4 de 4 registros");
    expect(screen.queryByRole("button", { name: "2" })).toBeNull();
  });

  it("shows the last page left when the one open disappears", async () => {
    companies = Array.from({ length: 9 }, (_, i) => company(i + 1));
    const { queryClient } = renderCompanies();
    fireEvent.click(await screen.findByRole("button", { name: "2" }));
    await screen.findByText("Empresa 9");

    companies = companies.slice(0, 8);
    void queryClient.invalidateQueries();
    await screen.findByText("Mostrando 1 - 8 de 8 registros");
    expect(screen.getByText("Empresa 1")).toBeTruthy();
  });
});

describe("ClientTable", () => {
  function renderClients(rows: ReturnType<typeof client>[]) {
    const { Wrapper } = fakeApi({
      "companyClient.get": () => rows,
      "company.getById": () => null,
      "company.getAll": () => companies,
    });
    const props = {
      onClick: jest.fn(),
      onSeeCompany: jest.fn(),
      setCompanyId: jest.fn(),
      openModal: jest.fn(),
      companyId: null,
      editClient: jest.fn(),
    };
    render(<ClientTable {...props} />, { wrapper: Wrapper });
    return props;
  }

  it("opens the company and not the client from Ver Empresa", async () => {
    const { onSeeCompany, onClick } = renderClients([client(5, 1)]);
    fireEvent.click(await screen.findByText("Ver Empresa"));
    expect(onSeeCompany).toHaveBeenCalledWith(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("has no company to open for a client without one", async () => {
    renderClients([client(5, null)]);
    const button = await screen.findByText<HTMLButtonElement>("Ver Empresa");
    expect(button.disabled).toBe(true);
  });

  it("offers only the pages the company filter leaves", async () => {
    companies = [company(1), company(2)];
    renderClients([
      ...Array.from({ length: 9 }, (_, i) => client(i + 1, 1)),
      client(10, 2),
    ]);
    fireEvent.click(await screen.findByRole("button", { name: "2" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "Empresa 2" },
    });
    await waitFor(() =>
      expect(screen.queryByText("Mostrando 1 - 1 de 1 registros")).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: "2" })).toBeNull();
  });
});
