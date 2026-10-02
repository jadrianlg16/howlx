"use client";

import React from "react";
import type { FileData } from "@/app/utils/types/main";
import { api } from "@/trpc/react";
import { formatCallDate } from "@/app/utils/dates";

interface Props {
  files: FileData[];
  selectedFileIndex: number | null;
  onSelectFile: (index: number) => void;
  onAddNewFile: () => void;
  /** Load a call that is already saved in the database into the workspace. */
  onOpenSavedCall: (callId: number) => void;
  /** Id of the saved call currently open, if any. */
  openSavedCallId: number | null;
  loadingSavedCallId: number | null;
}

/**
 * The workspace's call list.
 *
 * It used to show only what this browser tab had analysed since it opened:
 * fed from sessionStorage, capped at ten, wiped when the tab closed, and blind
 * to the database. A fresh login showed an empty state beside a Logs page
 * listing real calls, and the diarized transcripts stored against those calls
 * were unreachable from the one screen built to display them. Saved calls now
 * appear in their own section and open in the workspace.
 */
export const CallSideBar: React.FC<Props> = ({
  files,
  selectedFileIndex,
  onSelectFile,
  onAddNewFile,
  onOpenSavedCall,
  openSavedCallId,
  loadingSavedCallId,
}) => {
  const { data: savedCalls, isLoading } =
    api.calls.getRecentForWorkspace.useQuery();

  const hasNothing = files.length === 0 && (savedCalls?.length ?? 0) === 0;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-t border-gray-200 px-4 py-3">
        <h2 className="text-md font-medium text-gray-800">
          Historial de llamadas
        </h2>
      </div>

      <div className="px-4 py-3">
        <button
          onClick={onAddNewFile}
          className="mx-auto flex w-full max-w-xs items-center justify-center rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
        >
          <span className="mr-1 text-sm">+</span> Agregar nueva llamada
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {files.length > 0 && (
          <>
            <div className="px-4 py-2 text-xs text-gray-500">Esta sesión</div>
            {files.map((file, index) => (
              <div
                key={file.id}
                onClick={() => onSelectFile(index)}
                className={`cursor-pointer border-b border-gray-100 px-4 py-3 hover:bg-purple-50 ${
                  selectedFileIndex === index && openSavedCallId === null
                    ? "bg-purple-100"
                    : ""
                }`}
              >
                <div className="text-sm font-medium">{file.name}</div>
                <div className="text-xs text-gray-500">
                  {file.type || "Sin categoría"}
                </div>
              </div>
            ))}
          </>
        )}

        {(savedCalls?.length ?? 0) > 0 && (
          <>
            <div className="px-4 py-2 text-xs text-gray-500">Guardadas</div>
            {savedCalls?.map((call) => (
              <div
                key={call.id}
                onClick={() => onOpenSavedCall(call.id)}
                className={`cursor-pointer border-b border-gray-100 px-4 py-3 hover:bg-purple-50 ${
                  openSavedCallId === call.id ? "bg-purple-100" : ""
                }`}
              >
                <div className="text-sm font-medium">
                  {call.name ?? "Llamada guardada"}
                  {loadingSavedCallId === call.id && (
                    <span className="ml-2 text-xs text-gray-400">
                      abriendo…
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500">
                  {formatCallDate(call.date)} · {call.type || "Sin categoría"}
                </div>
              </div>
            ))}
          </>
        )}

        {hasNothing && !isLoading && (
          <div className="px-4 py-6 text-center text-xs text-gray-500">
            Todavía no has analizado ni guardado ninguna llamada.
          </div>
        )}
      </div>

      {files.length > 0 && (
        <div className="mt-auto px-4 py-3 text-center text-xs text-gray-500">
          Guarda cada llamada desde su reporte, eligiendo empresa y cliente.
        </div>
      )}
    </div>
  );
};
