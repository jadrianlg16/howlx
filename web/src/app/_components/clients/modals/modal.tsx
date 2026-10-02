import { X } from "lucide-react";

interface ModalProps {
  children: React.ReactNode;
  isOpen: boolean;
  onClose: () => void;
}

const Modal = ({ children, isOpen, onClose, ...props }: ModalProps) => {
  if (!isOpen) return null;

  return (
    <div
      {...props}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
    >
      <div className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <button
          onClick={onClose}
          className="absolute right-2 top-2 text-gray-400 hover:text-gray-500"
        >
          <X className="m-2 h-5 w-5" />
        </button>
        {children}
      </div>
    </div>
  );
};

export default Modal;
