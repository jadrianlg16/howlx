"use client";

import { api } from "@/trpc/react";
import Spinner from "../spinner";
import { useMemo, useState } from "react";
import SearchBar from "./searchBar";
import { GoPlus } from "react-icons/go";
import Pagination from "./pagination";
import { dayOf, formatCallDate } from "@/app/utils/dates";
import { pageOf } from "./pageOf";

interface CompanyProps {
  onClick: (id: number) => void;
  onSeeClients: (id: number) => void;
  openModal: () => void;
  editCompany: (value: boolean) => void;
}

const CompanyTable = ({
  onClick,
  onSeeClients,
  openModal,
  editCompany,
}: CompanyProps) => {
  const { data: companies, isLoading } = api.company.getAll.useQuery();

  const [searchTerm, setSearchTerm] = useState("");
  const [requestedPage, setCurrentPage] = useState(1);
  const logsPerPage = 8;

  const filteredCompanies = useMemo(() => {
    if (!companies) return [];
    return companies.filter(
      (company) =>
        searchTerm === "" ||
        Object.values(company).some(
          (value) =>
            typeof value === "string" &&
            value.toLowerCase().includes(searchTerm.toLowerCase()),
        ),
    );
  }, [companies, searchTerm]);

  const {
    rows: currentCompanies,
    currentPage,
    totalPages,
    firstIndex,
    lastIndex,
  } = pageOf(filteredCompanies, requestedPage, logsPerPage);

  const paginate = (pageNumber: number) => setCurrentPage(pageNumber);

  const openCompanyHandler = (id: number) => {
    onClick(id);
    editCompany(false);
  };
  const editCompanyHandler = (id: number) => {
    onClick(id);
    editCompany(true);
  };

  if (isLoading) {
    return <Spinner />;
  }

  return (
    <div
      data-cy="company-table"
      className="h-screen w-full bg-bg px-4 pb-24 pt-4 md:px-20"
    >
      <div className="pb-5 text-xl font-semibold">{"Empresas"}</div>

      <div className="flex flex-row items-center gap-2 pb-6">
        <SearchBar
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          setCurrentPage={setCurrentPage}
        />
        <button
          id="new-company-btn"
          onClick={openModal}
          className="flex flex-row items-center gap-2 rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600"
        >
          <GoPlus className="text-xl" />
          <div>Nueva Empresa</div>
        </button>
      </div>

      <div className="w-full overflow-x-auto rounded border border-black">
        <table
          data-cy="company-table-element"
          className="w-full border-collapse text-sm"
        >
          <thead>
            <tr className="border-b bg-gray-100">
              <th className="p-3 text-left">Empresa</th>
              <th className="p-3 text-left">Cliente Desde</th>
              <th className="p-3 text-left">Contactos</th>
              <th className="p-3 text-left">Acción</th>
            </tr>
          </thead>
          <tbody>
            {currentCompanies.map((company, index) => (
              <tr
                data-cy={`company-${index}`}
                key={index}
                onClick={() => openCompanyHandler(company.id)}
                className="border-b transition-colors hover:bg-gray-50"
              >
                <td className="p-3">{company.name}</td>
                <td className="p-3">
                  {formatCallDate(dayOf(company.client_since))}
                </td>
                <td className="p-3">
                  <span className="rounded-full bg-purple-100 px-2 py-1 text-purple-800">
                    {company._count.client}
                  </span>
                </td>
                <td className="flex flex-row gap-2 p-3">
                  <button
                    onClick={(e) => {
                      // The row's own click opens the company panel.
                      e.stopPropagation();
                      onSeeClients(company.id);
                    }}
                    className="rounded bg-bg-dark px-3 py-1 text-text transition-colors hover:bg-bg-extradark"
                  >
                    Ver clientes
                  </button>
                  <button
                    data-cy={`edit-company-${index}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      editCompanyHandler(company.id);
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
        length={filteredCompanies.length}
        firstIndex={firstIndex}
        lastIndex={lastIndex}
        paginate={paginate}
      />
    </div>
  );
};

export default CompanyTable;
