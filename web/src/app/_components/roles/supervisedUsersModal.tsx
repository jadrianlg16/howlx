"use client";
import type { UserTableData } from "@/app/utils/types/roleManagementType";
import React, { useState } from "react";

/** Whether the supervisor's current team is known yet. */
export type TeamStatus = "loading" | "ready" | "error";

interface SupervisedUsersModalProps {
  supervisor: UserTableData;
  availableConsultants: UserTableData[];
  selectedConsultants: number[];
  /** Nothing can be ticked or saved until this is "ready". */
  teamStatus: TeamStatus;
  onRetry: () => void;
  onSelect: (consultantId: number, isSelected: boolean) => void;
  onClose: () => void;
  onSave: () => void;
  isSaving: boolean;
}

const SupervisedUsersModal: React.FC<SupervisedUsersModalProps> = ({
  supervisor,
  availableConsultants,
  selectedConsultants,
  teamStatus,
  onRetry,
  onSelect,
  onClose,
  onSave,
  isSaving,
}) => {
  const [searchTerm, setSearchTerm] = useState<string>("");
  const ready = teamStatus === "ready";

  // Filter the available consultants by the search term
  const filteredConsultants = availableConsultants.filter(
    (consultant) =>
      consultant.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      consultant.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      consultant.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      `${consultant.firstName} ${consultant.lastName}`
        .toLowerCase()
        .includes(searchTerm.toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
      data-testid="supervised-users-modal"
    >
      <div
        className="w-full max-w-3xl rounded-lg bg-white p-6 shadow-lg"
        data-testid="modal-content"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold" data-testid="modal-title">
            Gestionar Consultores Supervisados
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600"
            data-testid="modal-close-btn"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="mb-4">
          <p className="mb-2 text-gray-700" data-testid="supervisor-info">
            Asignar consultores que serán supervisados por:
            <span className="ml-1 font-semibold" data-testid="supervisor-name">
              {supervisor.firstName} {supervisor.lastName}
            </span>
          </p>

          {teamStatus === "loading" && (
            <p
              className="mb-4 rounded-md bg-gray-50 p-3 text-sm text-gray-600"
              role="status"
              data-testid="team-loading"
            >
              Cargando el equipo actual…
            </p>
          )}
          {teamStatus === "error" && (
            <div
              className="mb-4 flex items-center justify-between gap-3 rounded-md bg-red-50 p-3 text-sm text-red-700"
              role="alert"
              data-testid="team-error"
            >
              <span>
                No se pudo cargar el equipo actual, así que no se puede guardar:
                se perdería la asignación existente.
              </span>
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 rounded border border-red-300 px-3 py-1 font-medium hover:bg-red-100"
                data-testid="team-retry-btn"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Search bar */}
          <div className="relative mb-4">
            <input
              type="text"
              placeholder="Buscar consultores..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-md border px-4 py-2"
              data-testid="consultant-search-input"
            />
            <span className="absolute right-3 top-2.5 text-gray-400">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </span>
          </div>

          {/* Available consultants */}
          <div
            className="max-h-96 overflow-y-auto rounded-md border"
            data-testid="consultants-container"
          >
            {filteredConsultants.length === 0 ? (
              <p
                className="p-4 text-center text-gray-500"
                data-testid="no-consultants-message"
              >
                No hay consultores disponibles
              </p>
            ) : (
              <table className="min-w-full" data-testid="consultants-table">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="border-b px-4 py-2 text-left">
                      Seleccionar
                    </th>
                    <th className="border-b px-4 py-2 text-left">Nombre</th>
                    <th className="border-b px-4 py-2 text-left">Email</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredConsultants.map((consultant) => (
                    <tr
                      key={consultant.consultantId}
                      className="hover:bg-gray-50"
                      data-testid={`consultant-row-${consultant.consultantId}`}
                    >
                      <td className="border-b px-4 py-2">
                        <input
                          type="checkbox"
                          checked={selectedConsultants.includes(
                            consultant.consultantId as number,
                          )}
                          onChange={(e) =>
                            onSelect(
                              consultant.consultantId as number,
                              e.target.checked,
                            )
                          }
                          // A tick made before the team arrives would be
                          // overwritten by it.
                          disabled={!ready}
                          className="h-5 w-5"
                          data-testid={`consultant-checkbox-${consultant.consultantId}`}
                        />
                      </td>
                      <td
                        className="border-b px-4 py-2"
                        data-testid={`consultant-name-${consultant.consultantId}`}
                      >
                        {consultant.firstName} {consultant.lastName}
                      </td>
                      <td
                        className="border-b px-4 py-2"
                        data-testid={`consultant-email-${consultant.consultantId}`}
                      >
                        {consultant.email}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="flex justify-end space-x-2">
          <button
            onClick={onClose}
            className="rounded-md border px-4 py-2 hover:bg-gray-100"
            disabled={isSaving}
            data-testid="modal-cancel-btn"
          >
            Cancelar
          </button>
          <button
            onClick={onSave}
            className="rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || !ready}
            data-testid="modal-save-btn"
          >
            {isSaving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SupervisedUsersModal;
