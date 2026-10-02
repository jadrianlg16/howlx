import React, { useState } from "react";
import { Upload, X } from "lucide-react";
import { AnalysisProgress } from "./analysisProgress";

interface Props {
  onClose: () => void;
  onUpload: (file: File) => void; // The parent will handle the actual POST request
  /** Stage reported by the running analysis, or null when nothing is running. */
  stage?: string | null;
}

export const UploadModal: React.FC<Props> = ({
  onClose,
  onUpload,
  stage = null,
}) => {
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    // Pass the file to parent. The parent will POST it to the backend.
    onUpload(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-xl font-medium text-gray-900">Cargar Archivo</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!uploading ? (
          <>
            <div className="mb-6 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 p-8">
              <Upload className="mb-4 h-8 w-8 text-purple-500" />
              <p className="mb-1 text-center text-gray-500">
                Selecciona una grabación de audio o video
              </p>
              <p className="mb-4 text-center text-xs text-gray-400">
                Sirve una grabación de Zoom, Teams o Meet: el servidor extrae la
                pista de audio.
              </p>
              {/*
                Audio only until now, which excluded the format most calls
                actually exist in — a Teams or Zoom export. Listing video also
                opens the camera roll on iOS, where video is where recordings
                live.
              */}
              <input
                type="file"
                accept="audio/*,video/*"
                onChange={handleFileChange}
                className="hidden"
                id="fileInput"
              />
              <label
                htmlFor="fileInput"
                className="cursor-pointer rounded-md bg-purple-500 px-4 py-2 text-white hover:bg-purple-600"
              >
                Seleccionar Archivo
              </label>
            </div>
          </>
        ) : (
          // Was an indeterminate bar pinned at 100% under the word
          // "Procesando…" — the same picture whether the model was working,
          // rate-limited or dead. The API reports its stage now.
          <AnalysisProgress stage={stage} />
        )}
      </div>
    </div>
  );
};
