import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { AnalysisProgress } from './analysisProgress';

interface Props {
  onClose: () => void;
  onUpload: (file: File) => void; // The parent will handle the actual POST request
  /** Stage reported by the running analysis, or null when nothing is running. */
  stage?: string | null;
}

export const UploadModal: React.FC<Props> = ({ onClose, onUpload, stage = null }) => {
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    // Pass the file to parent. The parent will POST it to the backend.
    onUpload(file);
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 bg-black bg-opacity-50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 relative">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-xl font-medium text-gray-900">Cargar Archivo</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!uploading ? (
          <>
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 flex flex-col items-center justify-center mb-6">
              <Upload className="w-8 h-8 text-purple-500 mb-4" />
              <p className="text-gray-500 text-center mb-1">
                Selecciona una grabación de audio o video
              </p>
              <p className="text-gray-400 text-xs text-center mb-4">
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
                className="py-2 px-4 bg-purple-500 text-white rounded-md hover:bg-purple-600 cursor-pointer"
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
