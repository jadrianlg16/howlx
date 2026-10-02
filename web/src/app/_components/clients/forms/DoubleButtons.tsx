interface DoubleButtonsProps {
  labels: string[];
  onClick1?: () => void;
  onClick2?: () => void;
  types: ("button" | "submit")[];
}

const DoubleButtons = ({
  labels,
  onClick1,
  onClick2,
  types,
}: DoubleButtonsProps) => {
  return (
    <div>
      <div className="flex flex-row gap-3">
        <button
          id="first-btn"
          type={types[0]}
          onClick={onClick1}
          className="w-full flex-1 rounded bg-bg-dark px-3 py-1 text-text transition-colors hover:bg-bg-extradark"
        >
          {labels[0]}
        </button>
        <button
          id="second-btn"
          type={types[1]}
          onClick={onClick2}
          className="flex-1 rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600"
        >
          {labels[1]}
        </button>
      </div>
    </div>
  );
};

export default DoubleButtons;
