import { KeyRound } from "lucide-react";

import { editMaskedKey, type AvailableKey } from "./aiProviderTypes";

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The provider cannot work without a key. */
  required: boolean;
  /** The key the API already holds for this backend, if any. */
  savedKey?: AvailableKey;
  /** Tailwind focus-ring class, to match the section the field sits in. */
  ringClass: string;
}

/**
 * An API key input that says whether the API already holds a key for the
 * selected backend.
 *
 * The API keeps keys per provider and address and never returns them, so the
 * field is either the masked key it sent back, a new key, or empty, and empty
 * means "use the key saved for this backend". The badge is what tells an
 * administrator that empty is fine.
 */
export function ApiKeyField({
  id,
  value,
  onChange,
  required,
  savedKey,
  ringClass,
}: Props) {
  // Focus selects a masked key, so typing replaces it (see editMaskedKey).
  const masked = value.startsWith("*");

  const placeholder = savedKey
    ? "Guardada. Déjala vacía para conservarla"
    : required
      ? "Escribe tu API key"
      : "Solo si el endpoint la pide";

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-sm font-medium text-gray-700">
          {required ? "API key *" : "API key (opcional)"}
        </label>
        {savedKey && (
          <span
            data-testid={`${id}-saved`}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
          >
            <KeyRound className="h-3 w-3" />
            {savedKey.source === "environment"
              ? "Key del entorno del servidor"
              : "Key guardada"}
          </span>
        )}
      </div>
      <input
        id={id}
        type="password"
        value={value}
        onChange={(e) => onChange(editMaskedKey(value, e.target.value))}
        onFocus={(e) => {
          if (masked) e.target.select();
        }}
        placeholder={placeholder}
        autoComplete="off"
        className={`w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 ${ringClass}`}
      />
    </div>
  );
}
