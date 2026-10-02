"use client";
import React, { useState } from "react";
import type { CallLogEntry } from "@/app/utils/types/callLogTypes";
import CallDetailsModal from "./callDetailsModal";
import { formatCallDate, formatDurationFromSeconds } from "@/app/utils/dates";

interface LogsTableProps {
  logs: CallLogEntry[];
}

const LogsTable: React.FC<LogsTableProps> = ({ logs }) => {
  const [selectedCall, setSelectedCall] = useState<CallLogEntry | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleViewDetails = (log: CallLogEntry) => {
    setSelectedCall(log);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedCall(null);
  };

  return (
    <>
      {/*
        Card list on phones. Eight columns cannot be read on a 375px screen,
        and letting the table scroll sideways inside the page is how you end up
        with the whole body scrolling horizontally. Same rows, same click
        target, one column.
      */}
      <div className="space-y-3 md:hidden">
        {logs.map((log) => (
          <button
            key={log.id}
            onClick={() => handleViewDetails(log)}
            className="w-full rounded-lg border border-gray-200 bg-white p-4 text-left active:bg-purple-50"
          >
            <div className="mb-1 flex items-start justify-between gap-3">
              <span className="font-medium text-gray-900">
                {log.tittle || "Sin título"}
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${
                  log.rating === "Positive"
                    ? "bg-green-100 text-green-800"
                    : "bg-red-100 text-red-800"
                }`}
              >
                {log.rating}
              </span>
            </div>
            <div className="text-sm text-gray-600">
              {log.clientFirstName && log.clientLastName
                ? `${log.clientFirstName} ${log.clientLastName}`
                : log.client}
              {log.clientCompany ? ` · ${log.clientCompany}` : ""}
            </div>
            <div className="mt-1 text-xs text-gray-500">
              {formatCallDate(log.callDate)} ·{" "}
              {formatDurationFromSeconds(log.time)} · {log.category}
            </div>
          </button>
        ))}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full border border-gray-200 bg-white">
          <thead className="bg-gray-100">
            <tr>
              <th className="border-b px-4 py-2 text-left">Fecha</th>
              <th className="border-b px-4 py-2 text-left">Titulo</th>
              <th className="border-b px-4 py-2 text-left">Cliente</th>
              <th className="border-b px-4 py-2 text-left">Empresa</th>
              <th className="border-b px-4 py-2 text-left">Categoría</th>
              <th className="border-b px-4 py-2 text-left">Calificación</th>
              <th className="border-b px-4 py-2 text-left">Duración</th>
              <th className="border-b px-4 py-2 text-left">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id} className="hover:bg-gray-50">
                <td className="border-b px-4 py-2">
                  {formatCallDate(log.callDate)}
                </td>
                <td className="border-b px-4 py-2">
                  {log.tittle || "Sin título"}
                </td>
                <td className="border-b px-4 py-2">
                  {log.clientFirstName && log.clientLastName
                    ? `${log.clientFirstName} ${log.clientLastName}`
                    : log.client}
                </td>
                <td className="border-b px-4 py-2">{log.clientCompany}</td>
                <td className="border-b px-4 py-2">{log.category}</td>
                <td className="border-b px-4 py-2">
                  <span
                    className={`rounded-full px-2 py-1 text-xs font-semibold ${
                      log.rating === "Positive"
                        ? "bg-green-100 text-green-800"
                        : log.rating === "Mid"
                          ? "bg-blue-100 text-blue-800"
                          : log.rating === "Mid2"
                            ? "bg-yellow-100 text-yellow-800"
                            : "bg-red-100 text-red-800"
                    }`}
                  >
                    {log.rating}
                  </span>
                </td>
                <td className="border-b px-4 py-2">
                  {formatDurationFromSeconds(log.time)}
                </td>
                <td className="border-b px-4 py-2">
                  <button
                    onClick={() => handleViewDetails(log)}
                    className="rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600"
                  >
                    Ver detalles
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal */}
      {selectedCall && (
        <CallDetailsModal
          isOpen={isModalOpen}
          onClose={handleCloseModal}
          callLog={selectedCall}
        />
      )}
    </>
  );
};

export default LogsTable;
