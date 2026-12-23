"use client";

import { api } from "@/trpc/react";
import Spinner from "../spinner";
import { useMemo, useState } from "react";
import SearchBar from "./searchBar";
import { GoPlus } from "react-icons/go";
import Pagination from "./pagination";
import { pageOf } from "./pageOf";

interface CompanyProps {
  onClick: (id: number) => void;
  onSeeCompany: (id: number) => void;
  setCompanyId: (id: number | null) => void;
  openModal: () => void;
  companyId: number | null;
  editClient: (val: boolean) => void;
}

/** Sentinel for "no company filter" — the same value the dropdown's
 *  "Todas las empresas" option carries. */
const ALL_COMPANIES = "";

const ClientTable = ({
  onClick,
  onSeeCompany,
  companyId,
  setCompanyId,
  openModal,
  editClient,
}: CompanyProps) => {
  const { data: clients, isLoading: isLoading } =
    api.companyClient.get.useQuery(companyId);
  const { data: company, isLoading: isLoadingCompany } =
    api.company.getById.useQuery(companyId ?? -1);
  const { data: companies, isLoading: isLoadingCompanies } =
    api.company.getAll.useQuery();
  const [companyName, setCompanyName] = useState<string>(
    company?.name ?? ALL_COMPANIES,
  );
  const [companySelection, setCompanySelection] = useState<string>(companyName);
  const [searchTerm, setSearchTerm] = useState("");
  const [requestedPage, setCurrentPage] = useState(1);

  const logsPerPage = 8;

  const filteredClients = useMemo(() => {
    if (!clients) return [];
    const filteredClients = clients?.filter(
      (client) =>
        (companySelection === ALL_COMPANIES ||
          client.company?.name === companySelection) &&
        (searchTerm === "" ||
          Object.values(client).some(
            (value) =>
              typeof value === "string" &&
              value.toLowerCase().includes(searchTerm.toLowerCase()),
          )),
    );

    return filteredClients;
  }, [clients, searchTerm, companySelection]);

  const {
    rows: currentClients,
    currentPage,
    totalPages,
    firstIndex,
    lastIndex,
  } = pageOf(filteredClients, requestedPage, logsPerPage);

  const paginate = (pageNumber: number) => setCurrentPage(pageNumber);

  const resetFilters = () => {
    setCompanyId(null);
    setCompanyName(ALL_COMPANIES);
    setCompanySelection(ALL_COMPANIES);
    setSearchTerm("");
    setCurrentPage(1);
  };

  const openClientHandler = (id: number) => {
    onClick(id);
    editClient(false);
  };

  const editClientHandler = (id: number) => {
    onClick(id);
    editClient(true);
  };

  if (isLoading || isLoadingCompany || isLoadingCompanies) {
    return <Spinner />;
  }

  return (
    <div
      data-cy="client-table"
      data-testid="clients-card"
      className="h-screen w-full bg-bg px-4 pb-24 pt-4 md:px-20"
    >
      <div className="pb-5 text-xl font-semibold">
        {company?.name ? `Clientes de ${company?.name}` : "Clientes"}
      </div>

      <div className="mb-6 flex w-full flex-row flex-wrap gap-3 md:flex-nowrap">
        <SearchBar
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          setCurrentPage={setCurrentPage}
        />
        {companies ? (
          <select
            value={companySelection}
            onChange={(e) => {
              setCompanySelection(e.target.value);
              setCurrentPage(1);
            }}
            className="max-w-full rounded border px-2 py-1 md:max-w-none"
          >
            <option value={ALL_COMPANIES}>Todas las empresas</option>
            {companies.map((company) => (
              <option key={company.id} value={company.name}>
                {company.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="rounded border px-2 py-1">Aún no hay empresas</div>
        )}

        <button
          onClick={resetFilters}
          className="rounded border border-black bg-[#F9FBFF] px-2 hover:bg-gray-300"
        >
          Restablecer
        </button>
        <button
          id="new-client-btn"
          onClick={openModal}
          className="flex flex-row items-center gap-2 rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600"
        >
          <GoPlus className="text-xl" />
          <div data-testid="new-client-button">Nuevo Cliente</div>
        </button>
      </div>

      <div className="w-full overflow-x-auto rounded border border-black">
        <table
          data-cy="client-table-element"
          className="w-full border-collapse text-sm"
        >
          <thead>
            <tr className="border-b bg-gray-100">
              <th className="p-3 text-left">Cliente</th>
              <th className="p-3 text-left">Correo</th>
              <th className="p-3 text-left">Empresa</th>
              <th className="p-3 text-left">Acción</th>
            </tr>
          </thead>
          <tbody>
            {currentClients.map((client, index) => (
              <tr
                data-cy={`client-${index}`}
                key={index}
                onClick={(e) => {
                  e.stopPropagation();
                  openClientHandler(client.id);
                }}
                className="border-b transition-colors hover:bg-gray-50"
              >
                <td className="p-3">
                  {client.firstname} {client.lastname}{" "}
                </td>
                <td className="p-3">{client.email}</td>
                <td className="p-3">
                  <span className="rounded-full bg-purple-100 px-2 py-1 text-purple-800">
                    {client.company?.name}
                  </span>
                </td>
                <td className="flex flex-row gap-2 p-3">
                  <button
                    onClick={(e) => {
                      // The row's own click opens the client panel, which
                      // used to replace the company this just opened.
                      e.stopPropagation();
                      if (client.company_id) onSeeCompany(client.company_id);
                    }}
                    disabled={!client.company_id}
                    className="rounded bg-bg-dark px-3 py-1 text-text transition-colors hover:bg-bg-extradark disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Ver Empresa
                  </button>
                  <button
                    id={`edit-client-${index}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      editClientHandler(client.id);
                    }}
                    className="rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600"
                  >
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        length={filteredClients.length}
        firstIndex={firstIndex}
        lastIndex={lastIndex}
        paginate={paginate}
      />
    </div>
  );
};

export default ClientTable;
