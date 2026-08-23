import { AlertTriangle } from "lucide-react";

import { contextOverModel } from "./aiProviderTypes";

interface Props {
  /** The ceiling, in tokens. 0 = none. */
  value: number;
  onChange: (raw: string) => void;
  /** The selected model's name, for the warning. */
  model: string;
  /** What the selected model advertises, once discovery has run. */
  modelContextLength: number | null;
}

/**
 * The context-window ceiling for a local runtime.
 *
 * A ceiling, not the window itself: the API asks the runtime for the smallest
 * window that holds each request and never more than this, and a call that
 * does not fit under it is read in parts instead of being cut.
 */
export function ContextWindowField({
  value,
  onChange,
  model,
  modelContextLength,
}: Props) {
  const overModel = contextOverModel(value, modelContextLength);

  return (
    <div className="md:col-span-2">
      <label
        htmlFor="context-window"
        className="mb-2 block text-sm font-medium text-gray-700"
      >
        Ventana de contexto máxima (tokens)
      </label>
      <input
        id="context-window"
        type="number"
        min={0}
        step={1024}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0 = dimensionar cada petición, sin tope"
        className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
      />
      <p className="mt-1 text-xs text-gray-500">
        Un techo, no un objetivo. Cada petición pide la ventana más chica que la
        aguante, porque el KV cache se reserva por la ventana que{" "}
        <em>declaras</em>: medido en una tarjeta de 8&nbsp;GB, el mismo prompt
        corto dio 42.8&nbsp;tok/s con 4k y 22.9&nbsp;tok/s con 32k, porque a 32k
        un tercio del modelo se fue a la RAM del sistema.
      </p>
      <p className="mt-1 text-xs text-gray-500">
        Ponlo en lo más grande que aguante tu GPU. Una llamada que no cabe se
        lee <strong>por partes</strong> en vez de recortarse en silencio, y el
        reporte lo avisa. Con 0 las peticiones se siguen dimensionando una por
        una, pero nada se limita y nada se parte.
      </p>
      {overModel && (
        <p className="mt-2 flex items-start text-xs text-amber-700">
          <AlertTriangle className="mr-1 h-4 w-4 flex-shrink-0" />
          <span>
            Más alto de lo que anuncia{" "}
            <span className="font-mono">{model}</span> (
            {overModel.toLocaleString("es-MX")} tokens). El runtime lo
            recortará, así que el techo efectivo es menor.
          </span>
        </p>
      )}
    </div>
  );
}
