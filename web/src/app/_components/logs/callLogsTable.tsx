"use client";
import React, { useState, useEffect, useMemo } from "react";
import type {
  CallLogEntry,
  SortDirection,
  TimeSort,
} from "@/app/utils/types/callLogTypes";
import type { UserRoleData } from "@/app/utils/services/userService";
import { getUserRole } from "@/app/utils/services/userService";
import {
  getCallLogs,
  getSupervisedConsultants,
} from "@/app/utils/services/callLogsService";
import { LoadingAnimation } from "@/app/_components/loadingAnimation";
import {
  generateFilterOptions,
  filterAndSortLogs,
} from "@/app/utils/filterUtils";
import LogsTable from "./logsTable";
import FilterBar from "./filterBar";
import Pagination from "./pagination";
import { Sparkles } from "lucide-react"; // Import Sparkles

const LOGS_PER_PAGE = 10;

const CallLogsTable: React.FC = () => {
  // Data
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);
  const [, setSupervisedConsultants] = useState<number[]>([]);

  // Filters and search
  const [sortBy, setSortBy] = useState<SortDirection>("newest");
  const [timeSort, setTimeSort] = useState<TimeSort>("none");
  const [selectedCompany, setSelectedCompany] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedRating, setSelectedRating] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);

  // The caller's role
  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        setLoading(true); // Start loading when fetching user role

        const data = await getUserRole();
        setUserRole(data);

        if (data.role === "supervisor") {
          const consultants = await getSupervisedConsultants();
          setSupervisedConsultants(consultants);
        }
      } catch (err) {
        console.error("Error obteniendo rol de usuario:", err);
        setError(
          err instanceof Error
            ? err.message
            : "Error obteniendo rol de usuario",
        );
        setLoading(false); // Stop loading on error
      }
    };

    void fetchUserRole();
  }, []);

  // Load the call logs
  useEffect(() => {
    const fetchCallLogs = async () => {
      try {
        // Only fetch data when we have user role information
        if (!userRole) return;

        // If we are already loading for userRole, this will continue the loading state
        // If userRole was loaded in a previous render, this will start loading for logs
        setLoading(true);

        const data = await getCallLogs();
        setCallLogs(data);
      } catch (err) {
        console.error("Error obteniendo logs de llamadas:", err);
        setError(
          err instanceof Error
            ? err.message
            : "Error obteniendo logs de llamadas",
        );
      } finally {
        setLoading(false); // Stop loading after logs are fetched or on error
      }
    };

    // Only get call logs if user role info is available
    if (userRole) {
      void fetchCallLogs();
    }
  }, [userRole]); // Re-fetch logs if userRole changes (e.g., if it was null and now has a value)

  // Distinct values for each filter
  const filterOptions = useMemo(
    () => generateFilterOptions(callLogs),
    [callLogs],
  );

  // Filter, then sort
  const filteredLogs = useMemo(
    () =>
      filterAndSortLogs(
        callLogs,
        selectedCompany,
        selectedCategory,
        selectedRating,
        searchTerm,
        sortBy,
        timeSort,
      ),
    [
      callLogs,
      selectedCompany,
      selectedCategory,
      selectedRating,
      searchTerm,
      sortBy,
      timeSort,
    ],
  );

  // The rows on the current page
  const indexOfLastLog = currentPage * LOGS_PER_PAGE;
  const indexOfFirstLog = indexOfLastLog - LOGS_PER_PAGE;
  const currentLogs = filteredLogs.slice(indexOfFirstLog, indexOfLastLog);
  const totalPages = Math.ceil(filteredLogs.length / LOGS_PER_PAGE);

  // Change page
  const handlePageChange = (pageNumber: number) => setCurrentPage(pageNumber);

  // Reset the filters
  const resetFilters = () => {
    setSelectedCompany("");
    setSelectedCategory("");
    setSelectedRating("");
    setSearchTerm("");
    setSortBy("newest");
    setCurrentPage(1);
    setTimeSort("none");
  };

  // --- LOADING STATES WITH GIF ---
  // If loading and userRole is NOT yet set (first fetch)
  if (loading && !userRole) {
    return (
      <div className="flex min-h-[500px] flex-col items-center justify-center p-12">
        <div className="mb-6">
          <LoadingAnimation alt="Cargando rol de usuario" />
        </div>
        <h3 className="mb-3 text-xl font-semibold text-gray-900">
          Cargando perfil de usuario...
        </h3>
        <p className="mb-4 text-gray-500">
          Obteniendo tu nivel de acceso y permisos.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-[#B351FF]">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>Un momento por favor</span>
        </div>
      </div>
    );
  }

  // If loading and userRole IS set (fetching call logs now)
  if (loading) {
    return (
      <div className="flex min-h-[500px] flex-col items-center justify-center p-12">
        <div className="mb-6">
          <LoadingAnimation alt="Cargando registros de llamadas" />
        </div>
        <h3 className="mb-3 text-xl font-semibold text-gray-900">
          Cargando registros de llamadas...
        </h3>
        <p className="mb-4 text-gray-500">
          Obteniendo datos de todas las interacciones.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-[#B351FF]">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>Preparando el dashboard</span>
        </div>
      </div>
    );
  }

  if (error) {
    // A missing role is not a failure, it is an unprovisioned account: the
    // user signed up, no administrator has given them a consultant row yet,
    // and a red "Error:" prefix told them nothing they could act on.
    if (/no se pudo determinar el rol/i.test(error)) {
      return (
        <div className="w-full py-12 text-center md:p-20">
          <p className="mb-1 font-medium text-gray-800">
            Tu cuenta todavía no está activada
          </p>
          <p className="mx-auto max-w-md text-sm text-gray-500">
            Un administrador tiene que asignarte un rol de consultor antes de
            que puedas ver o registrar llamadas.
          </p>
        </div>
      );
    }
    return (
      <div className="w-full py-12 text-center text-red-500 md:p-20">
        Error: {error}
      </div>
    );
  }

  return (
    // The page already pads its sides on a phone; 80px more leaves the rows
    // half the screen.
    <div className="w-full space-y-4 pb-10 md:p-20">
      {/* Role badge */}
      {userRole && (
        <div className="mb-4 rounded-md bg-blue-50 p-3">
          <span className="font-semibold">Rol actual:</span>{" "}
          {userRole.role === "administrator"
            ? "Administrador"
            : userRole.role === "supervisor"
              ? "Supervisor"
              : "Consultor"}
          {userRole.role !== "administrator" && (
            <span className="ml-2 text-gray-500">
              (Mostrando datos según tu nivel de acceso)
            </span>
          )}
        </div>
      )}

      {/* Filter bar */}
      <FilterBar
        filterOptions={filterOptions}
        sortBy={sortBy}
        timeSort={timeSort}
        selectedCompany={selectedCompany}
        selectedCategory={selectedCategory}
        selectedRating={selectedRating}
        searchTerm={searchTerm}
        onSortChange={(sort) => {
          setSortBy(sort);
          setCurrentPage(1);
        }}
        onCompanyChange={(company) => {
          setSelectedCompany(company);
          setCurrentPage(1);
        }}
        onCategoryChange={(category) => {
          setSelectedCategory(category);
          setCurrentPage(1);
        }}
        onRatingChange={(rating) => {
          setSelectedRating(rating);
          setCurrentPage(1);
        }}
        onTimeSortChange={(sort) => {
          setTimeSort(sort);
          setCurrentPage(1);
        }}
        onSearchChange={(search) => {
          setSearchTerm(search);
          setCurrentPage(1);
        }}
        onResetFilters={resetFilters}
      />

      {/* Logs table */}
      <LogsTable logs={currentLogs} />

      {/* Empty result */}
      {filteredLogs.length === 0 && (
        <div className="py-4 text-center text-gray-500">
          No se encontraron registros que coincidan con tus filtros
        </div>
      )}

      {/* Paginación */}
      {filteredLogs.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          itemsCount={filteredLogs.length}
          itemsPerPage={LOGS_PER_PAGE}
          onPageChange={handlePageChange}
        />
      )}
    </div>
  );
};

export default CallLogsTable;
