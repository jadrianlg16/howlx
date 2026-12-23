import React from "react";
import Link from "next/link";
import {
  X,
  MessageSquare,
  ListChecks,
  SmilePlus,
  HeartPulse,
  ArrowRightLeft,
  AlertTriangle,
  FileText,
} from "lucide-react";
import type { CallLogEntry } from "@/app/utils/types/callLogTypes";
import { ReportSection } from "../main/reportSection";
import { formatCallDate, formatDurationFromSeconds } from "@/app/utils/dates";

interface CallDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  callLog: CallLogEntry;
}

const CallDetailsModal: React.FC<CallDetailsModalProps> = ({
  isOpen,
  onClose,
  callLog,
}) => {
  if (!isOpen) return null;

  // Close when the backdrop itself is clicked
  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4"
      onClick={handleBackdropClick}
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-lg bg-white shadow-xl">
        {/* Modal header */}
        <div className="flex items-center justify-between border-b border-gray-200 p-6">
          <div>
            <h2 className="text-2xl font-semibold text-gray-800">
              {callLog.tittle || "Detalles de la Llamada"}
            </h2>
            <div className="mt-2 flex items-center gap-4 text-sm text-gray-500">
              <span>Fecha: {formatCallDate(callLog.callDate)}</span>
              <span>Duración: {formatDurationFromSeconds(callLog.time)}</span>
              <span
                className={`rounded-full px-2 py-1 text-xs font-semibold ${
                  callLog.rating === "Positive"
                    ? "bg-green-100 text-green-800"
                    : callLog.rating === "Mid"
                      ? "bg-blue-100 text-blue-800"
                      : callLog.rating === "Mid2"
                        ? "bg-yellow-100 text-yellow-800"
                        : "bg-red-100 text-red-800"
                }`}
              >
                {callLog.rating}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-full p-2 transition-colors hover:bg-gray-100"
          >
            <X className="h-6 w-6 text-gray-500" />
          </button>
        </div>

        {/* Modal body */}
        <div className="max-h-[calc(90vh-120px)] overflow-y-auto p-6">
          {/* Client details */}
          <div className="mb-6 rounded-lg bg-gray-50 p-4">
            <h3 className="mb-2 font-medium text-gray-800">
              Información del Cliente
            </h3>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-gray-500">Cliente:</span>
                <span className="ml-2 font-medium">
                  {callLog.clientFirstName && callLog.clientLastName
                    ? `${callLog.clientFirstName} ${callLog.clientLastName}`
                    : callLog.client}
                </span>
              </div>
              <div>
                <span className="text-gray-500">Empresa:</span>
                <span className="ml-2 font-medium">
                  {callLog.clientCompany}
                </span>
              </div>
              <div>
                <span className="text-gray-500">Categoría:</span>
                <span className="ml-2 font-medium">{callLog.category}</span>
              </div>
            </div>
          </div>

          {/* Report sections */}
          <div className="space-y-4">
            {/* Retroalimentación */}
            {callLog.feedback && (
              <ReportSection
                title="Retroalimentación"
                icon={<MessageSquare className="h-5 w-5 text-primary" />}
                content={callLog.feedback}
              />
            )}

            {/* Temas Clave */}
            {callLog.keyTopics && callLog.keyTopics.length > 0 && (
              <ReportSection
                title="Temas Clave"
                icon={<ListChecks className="h-5 w-5 text-primary" />}
                listItems={callLog.keyTopics}
              />
            )}

            {/* Emociones — this block was always here and always empty:
                nothing wrote `call_emotions` and callLogs never selected it. */}
            {callLog.emotions && callLog.emotions.length > 0 && (
              <ReportSection
                title="Emociones"
                icon={<SmilePlus className="h-5 w-5 text-primary" />}
                listItems={callLog.emotions}
              />
            )}

            {/* Sentimiento */}
            {callLog.sentiment && (
              <ReportSection
                title="Sentimiento de la llamada"
                icon={<HeartPulse className="h-5 w-5 text-primary" />}
                content={callLog.sentiment}
              />
            )}

            {/* Resultado */}
            {callLog.output && (
              <ReportSection
                title="Resultado"
                icon={<ArrowRightLeft className="h-5 w-5 text-primary" />}
                content={callLog.output}
              />
            )}

            {/* Risk words */}
            {callLog.riskWords && callLog.riskWords.length > 0 && (
              <ReportSection
                title="Palabras de Riesgo"
                icon={<AlertTriangle className="h-5 w-5 text-primary" />}
                listItems={callLog.riskWords}
              />
            )}

            {/* Resumen */}
            {callLog.summary && (
              <ReportSection
                title="Resumen"
                icon={<FileText className="h-5 w-5 text-primary" />}
                content={callLog.summary}
              />
            )}
          </div>
        </div>

        {/* Modal footer */}
        <div className="border-t border-gray-200 bg-gray-50 p-4">
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-gray-600 transition-colors hover:text-gray-800"
            >
              Cerrar
            </button>
            <Link
              href={`/main?call=${callLog.id}`}
              className="rounded-md bg-primary px-4 py-2 text-white transition-colors hover:bg-purple-600"
            >
              Abrir llamada
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CallDetailsModal;
