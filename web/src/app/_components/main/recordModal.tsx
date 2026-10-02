import React, { useState } from "react";
import { X } from "lucide-react";
import Recording from "./recording";
import { AnalysisProgress } from "./analysisProgress";

interface Props {
  onClose: () => void;
  onUpload: (file: File) => void; // The parent will handle the actual POST request
  /** Stage reported by the running analysis, or null when nothing is running. */
  stage?: string | null;
}

export const RecordModal: React.FC<Props> = ({
  onClose,
  onUpload,
  stage = null,
}) => {
  const [uploading, setUploading] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-xl font-medium text-gray-900">Nueva grabación</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!uploading ? (
          <>
            <Recording onUpload={onUpload} setUploading={setUploading} />
          </>
        ) : (
          <AnalysisProgress stage={stage} />
        )}
      </div>
    </div>
  );
};
