import {
  humanContext,
  humanSize,
  type DiscoveredModel,
} from "./aiProviderTypes";

interface Props {
  models: DiscoveredModel[];
  selectedId: string;
  /** True when `models` is what the backend reported, not the suggestions. */
  live: boolean;
  baseUrl: string | null;
  onSelect: (id: string) => void;
}

/**
 * The models a backend offers, with the facts that tell them apart.
 *
 * A bare list of names cannot tell a 3B model from a 27B one, which on a local
 * machine is the whole decision, so each row shows the parameter count, size
 * on disk, quantisation and context length when the backend reports them.
 * Embedding-only models are listed but cannot be chosen: they cannot write a
 * report.
 */
export function ModelList({
  models,
  selectedId,
  live,
  baseUrl,
  onSelect,
}: Props) {
  return (
    <div className="mt-3">
      <p className="mb-1 text-xs text-gray-500">
        {live
          ? `${models.length} modelo${models.length === 1 ? "" : "s"} en ${
              baseUrl ?? "este backend"
            }`
          : "Sugerencias: actualiza la lista para ver la real"}
      </p>
      <div className="max-h-56 divide-y divide-green-100 overflow-y-auto rounded-lg border border-green-200 bg-white">
        {models.map((model) => {
          const selected = model.id === selectedId;
          return (
            <button
              key={model.id}
              type="button"
              onClick={() => onSelect(model.id)}
              disabled={model.embedding_only}
              title={
                model.embedding_only
                  ? "Un modelo de embeddings no puede escribir un reporte"
                  : undefined
              }
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                selected ? "bg-green-100" : "hover:bg-green-50"
              } ${model.embedding_only ? "cursor-not-allowed opacity-40" : ""}`}
            >
              <span className="truncate font-mono">{model.label}</span>
              <span className="flex items-center gap-2 whitespace-nowrap text-xs text-gray-500">
                {model.parameter_size && <span>{model.parameter_size}</span>}
                {humanSize(model.size_bytes) && (
                  <span>{humanSize(model.size_bytes)}</span>
                )}
                {model.quantization && <span>{model.quantization}</span>}
                {humanContext(model.context_length) && (
                  <span>{humanContext(model.context_length)}</span>
                )}
                {model.embedding_only && (
                  <span className="text-amber-600">solo embeddings</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
