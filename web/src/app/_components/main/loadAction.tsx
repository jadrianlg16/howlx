import type { IconType } from "react-icons/lib";

interface loadActionProps {
  title: string;
  label: string;
  buttonLabel: string;
  onClick: () => void;
  icon: IconType;
}

const LoadAction = ({
  title,
  label,
  buttonLabel,
  onClick,
  icon: Icon,
}: loadActionProps) => {
  return (
    <div className="mb-6 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 p-12">
      <div className="mb-4 rounded-full bg-purple-100 p-4">
        {/* <Upload className="w-8 h-8 text-purple-500" /> */}
        <Icon className="text-primary" />
        {/* icon added */}
      </div>
      <h3 className="mb-2 text-xl font-medium text-purple-600">{title}</h3>
      <p className="mb-4 text-gray-500">{label}</p>

      <button
        onClick={onClick}
        className="rounded-md bg-purple-500 px-4 py-2 text-white transition hover:bg-purple-600"
      >
        {buttonLabel}
      </button>
    </div>
  );
};

export default LoadAction;
