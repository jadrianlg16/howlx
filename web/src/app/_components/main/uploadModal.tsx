import React, { useState } from "react";
import { Upload } from "lucide-react";
import { AnalysisProgress } from "./analysisProgress";
import { WorkspaceDialog } from "./workspaceDialog";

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
  const [dragging, setDragging] = useState(false);

  const take = (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    // Pass the file to parent. The parent will POST it to the backend.
    onUpload(file);
  };

  return (
    <WorkspaceDialog title="Cargar Archivo" onClose={onClose}>
      {!uploading ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            take(e.dataTransfer.files[0]);
          }}
          className={`mb-6 flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 ${
            dragging ? "border-purple-500 bg-purple-50" : "border-gray-300"
          }`}
        >
          <Upload className="mb-4 h-8 w-8 text-purple-500" />
          <p className="mb-1 text-center text-gray-500">
            Arrastra o selecciona una grabación de audio o video
          </p>
          <p className="mb-4 text-center text-xs text-gray-500">
            Sirve una grabación de Zoom, Teams o Meet: el servidor extrae la
            pista de audio.
          </p>
          {/*
            Audio only until now, which excluded the format most calls
            actually exist in — a Teams or Zoom export. Listing video also
            opens the camera roll on iOS, where video is where recordings
            live. Visually hidden rather than display:none, which would take
            it out of the keyboard's reach.
          */}
          <input
            type="file"
            accept="audio/*,video/*"
            onChange={(e) => take(e.target.files?.[0])}
            className="peer sr-only"
            id="fileInput"
          />
          <label
            htmlFor="fileInput"
            className="cursor-pointer rounded-md bg-purple-500 px-4 py-2 text-white hover:bg-purple-600 peer-focus-visible:ring-2 peer-focus-visible:ring-purple-500 peer-focus-visible:ring-offset-2"
          >
            Seleccionar Archivo
          </label>
        </div>
      ) : (
        // Was an indeterminate bar pinned at 100% under the word
        // "Procesando…" — the same picture whether the model was working,
        // rate-limited or dead. The API reports its stage now.
        <AnalysisProgress stage={stage} />
      )}
    </WorkspaceDialog>
  );
};
