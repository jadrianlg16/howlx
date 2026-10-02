import { AlertCircle, AlertTriangle, RefreshCw, Search } from "lucide-react";

import type { DiscoveredModel } from "./aiProviderTypes";
import { ModelList } from "./modelList";

interface Props {
  model: string;
  onChange: (id: string) => void;
  /** Whether the backend can be asked which models it has. */
  canDiscover: boolean;
  isDiscovering: boolean;
  onDiscover: () => void;
  options: DiscoveredModel[];
  /** The options came from the backend, not from the catalogue. */
  live: boolean;
  /** A live list exists and the typed model is not on it. */
  notInstalled: boolean;
  discoveryBaseUrl: string | null;
  discoveryError: string | null;
}

/**
 * The analysis model: a free-text field with suggestions, the "refresh"
 * button that asks the backend what it has, and the list it returned.
 */
export function ModelField({
  model,
  onChange,
  canDiscover,
  isDiscovering,
  onDiscover,
  options,
  live,
  notInstalled,
  discoveryBaseUrl,
  discoveryError,
}: Props) {
  return (
    <div className="md:col-span-2">
      <div className="mb-2 flex items-center justify-between">
        <label
          htmlFor="llm-model"
          className="block text-sm font-medium text-gray-700"
        >
          Modelo *
        </label>
        {canDiscover && (
          <button
            type="button"
            onClick={onDiscover}
            disabled={isDiscovering}
            className="inline-flex items-center text-xs font-medium text-green-700 hover:text-green-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isDiscovering ? (
              <RefreshCw className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-1 h-4 w-4" />
            )}
            {isDiscovering ? "Leyendo…" : "Actualizar lista de modelos"}
          </button>
        )}
      </div>

      {/*
        A free-text input with a datalist rather than a <select>: a local host
        can have any model pulled, and Ollama ids carry a tag (`gemma3:27b`)
        that no fixed list can predict.
      */}
      <input
        id="llm-model"
        type="text"
        list="llm-model-options"
        value={model}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          canDiscover
            ? "Escribe el id del modelo o actualiza la lista"
            : "Nombre del modelo"
        }
        autoComplete="off"
        spellCheck={false}
        className="w-full rounded-lg border border-gray-300 p-3 font-mono text-sm transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
      />
      <datalist id="llm-model-options">
        {options
          .filter((option) => !option.embedding_only)
          .map((option) => (
            <option key={option.id} value={option.id} />
          ))}
      </datalist>

      {notInstalled && (
        <p className="mt-2 flex items-start text-xs text-amber-700">
          <AlertTriangle className="mr-1 h-4 w-4 flex-shrink-0" />
          <span>
            <span className="font-mono">{model}</span> no está en la lista que
            devolvió este backend. En Ollama casi siempre falta la etiqueta:
            descárgalo con{" "}
            <span className="font-mono">ollama pull {model}</span>, o elige uno
            de abajo.
          </span>
        </p>
      )}

      {options.length > 0 && (
        <ModelList
          models={options}
          selectedId={model}
          live={live}
          baseUrl={discoveryBaseUrl}
          onSelect={onChange}
        />
      )}

      {discoveryError && (
        <p className="mt-2 flex items-start text-xs text-red-700">
          <AlertCircle className="mr-1 h-4 w-4 flex-shrink-0" />
          <span>{discoveryError}</span>
        </p>
      )}
    </div>
  );
}
