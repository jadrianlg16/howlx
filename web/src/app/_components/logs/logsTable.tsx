"use client"
import React, { useState } from 'react';
import type { CallLogEntry } from '@/app/utils/types/callLogTypes';
import CallDetailsModal from './callDetailsModal';
import { formatCallDate, formatDurationFromSeconds } from '@/app/utils/dates';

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
      <div className="md:hidden space-y-3">
        {logs.map((log) => (
          <button
            key={log.id}
            onClick={() => handleViewDetails(log)}
            className="w-full text-left bg-white border border-gray-200 rounded-lg p-4 active:bg-purple-50"
          >
            <div className="flex items-start justify-between gap-3 mb-1">
              <span className="font-medium text-gray-900">
                {log.tittle || 'Sin título'}
              </span>
              <span
                className={`shrink-0 px-2 py-1 rounded-full text-xs font-semibold ${
                  log.rating === 'Positive'
                    ? 'bg-green-100 text-green-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {log.rating}
              </span>
            </div>
            <div className="text-sm text-gray-600">
              {log.clientFirstName && log.clientLastName
                ? `${log.clientFirstName} ${log.clientLastName}`
                : log.client}
              {log.clientCompany ? ` · ${log.clientCompany}` : ''}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {formatCallDate(log.callDate)} · {formatDurationFromSeconds(log.time)} · {log.category}
            </div>
          </button>
        ))}
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="min-w-full bg-white border border-gray-200">
          <thead className="bg-gray-100">
            <tr>
              <th className="py-2 px-4 border-b text-left">Fecha</th>
              <th className="py-2 px-4 border-b text-left">Titulo</th>
              <th className="py-2 px-4 border-b text-left">Cliente</th>
              <th className="py-2 px-4 border-b text-left">Empresa</th>
              <th className="py-2 px-4 border-b text-left">Categoría</th>
              <th className="py-2 px-4 border-b text-left">Calificación</th>
              <th className="py-2 px-4 border-b text-left">Duración</th>
              <th className="py-2 px-4 border-b text-left">Acciones</th>

            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id} className="hover:bg-gray-50">
                <td className="py-2 px-4 border-b">
                  {formatCallDate(log.callDate)}
                </td>
                <td className="py-2 px-4 border-b">
                  {log.tittle || 'Sin título'}
                </td>
                <td className="py-2 px-4 border-b">
                  {log.clientFirstName && log.clientLastName
                    ? `${log.clientFirstName} ${log.clientLastName}`
                    : log.client}
                </td>
                <td className="py-2 px-4 border-b">{log.clientCompany}</td>
                <td className="py-2 px-4 border-b">{log.category}</td>
                <td className="py-2 px-4 border-b">
                  <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                    log.rating === 'Positive' ? 'bg-green-100 text-green-800' :
                    log.rating === 'Mid' ? 'bg-blue-100 text-blue-800' :
                    log.rating === 'Mid2' ? 'bg-yellow-100 text-yellow-800' :
                    'bg-red-100 text-red-800'
                  }`}>
                    {log.rating}
                  </span>
                </td>
                <td className="py-2 px-4 border-b">{formatDurationFromSeconds(log.time)}</td>
                <td className="py-2 px-4 border-b">
                  <button
                    onClick={() => handleViewDetails(log)}
                    className="bg-purple-500 text-white px-3 py-1 rounded hover:bg-purple-600 transition-colors"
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