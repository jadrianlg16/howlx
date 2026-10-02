interface FieldProps {
  label: string;
  value: string | number | undefined | null;
  onChange?: (e: string) => void;
  isEditing?: boolean;
  required?: boolean;
  strong?: boolean;
}

// one page Plan
// reporte de pruebas

// por sprint
// one page plan
// pruebas que implementamos(mapeado)
// Ejecucion de las pruebas
// Unit testing
// Prioridad e impacto
//

const Field = ({
  label,
  value,
  isEditing,
  strong,
  required,
  onChange,
  ...props
}: FieldProps) => {
  const handleInputChange = (e: string) => {
    if (onChange) {
      onChange(e);
    }
  };

  return (
    <div className="flex flex-col">
      <div className={`${strong ? "pb-1 font-semibold" : "font-normal"}`}>
        {label}
      </div>
      {isEditing ? (
        <input
          type="text"
          required={required}
          defaultValue={value ?? ""}
          {...props}
          onChange={(e) => {
            handleInputChange(e.target.value);
          }}
          className="rounded border border-gray-300 bg-bg-dark px-3 py-0 text-text-light focus:outline-none focus:ring-2 focus:ring-purple-500"
        />
      ) : (
        <div className="text-text-light">{value}</div>
      )}
    </div>
  );
};

export default Field;
