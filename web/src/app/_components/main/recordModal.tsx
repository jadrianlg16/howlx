import React, { useState } from 'react';
import { X } from 'lucide-react';
import Recording from './recording';
import { AnalysisProgress } from './analysisProgress';

interface Props {
  onClose: () => void;
  onUpload: (file: File) => void; // The parent will handle the actual POST request
  /** Stage reported by the running analysis, or null when nothing is running. */
  stage?: string | null;
}

export const RecordModal: React.FC<Props> = ({ onClose, onUpload, stage = null }) => {
  const [uploading, setUploading] = useState(false);

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 bg-black bg-opacity-50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 relative">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-xl font-medium text-gray-900">Nueva grabación</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-500">
            <X className="w-5 h-5" />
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

