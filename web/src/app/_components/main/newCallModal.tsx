import React from "react";
import { X } from "lucide-react";
import { EmptyState } from "./emptyState";

interface Props {
  onClose: () => void;
  onUpload: () => void; // The parent will handle the actual POST request
  onRecord: () => void; // Function to start recording
}

export const NewCallModal: React.FC<Props> = ({
  onClose,
  onUpload,
  onRecord,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="relative w-2/3 rounded-lg bg-white p-6 shadow-xl">
        <button
          onClick={onClose}
          className="flex w-full flex-row justify-end text-gray-400 hover:text-gray-500"
        >
          <X className="h-5 w-5" />
        </button>
        <EmptyState onUpload={onUpload} onRecord={onRecord} close={onClose} />
      </div>
    </div>
  );
};

export default NewCallModal;
