import { KeyRound } from "lucide-react";

import type { AvailableKey } from "./aiProviderTypes";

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
  // A masked key is a placeholder for the saved one, never something to edit:
  // typing after it would send "********1234abc", which the API rejects as
  // the mask of a key it does not have. Focus selects it, so typing replaces
  // it; text typed after it anyway is taken on its own, and deleting into it
  // clears it.
  const masked = value.startsWith("*");
  const handleChange = (next: string) => {
    if (!masked) return onChange(next);
    if (next.startsWith(value)) return onChange(next.slice(value.length));
    onChange(next.length < value.length ? "" : next);
  };

  const placeholder = savedKey
    ? "Saved. Leave blank to keep it"
    : required
      ? "Enter your API key"
      : "Only if the endpoint needs one";

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-sm font-medium text-gray-700">
          {required ? "API Key *" : "API Key (optional)"}
        </label>
        {savedKey && (
          <span
            data-testid={`${id}-saved`}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
          >
            <KeyRound className="h-3 w-3" />
            {savedKey.source === "environment"
              ? "Key from the server environment"
              : "Key saved"}
          </span>
        )}
      </div>
      <input
        id={id}
        type="password"
        value={value}
        onChange={(e) => handleChange(e.target.value)}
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
