import { useState } from "react";
import { AlertTriangle } from "lucide-react";

import { contextOverModel, type ContextPreset } from "./aiProviderTypes";

interface Props {
  /** The ceiling, in tokens. 0 = none. */
  value: number;
  onChange: (raw: string) => void;
  /** The tiers the API offers. Empty falls back to a plain number field. */
  presets: ContextPreset[];
  /** The selected model's name, for the warning. */
  model: string;
  /** What the selected model advertises, once discovery has run. */
  modelContextLength: number | null;
}

const CUSTOM = "custom";

const CONTROL_CLASS =
  "w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500";

/**
 * The context-window ceiling for a local runtime.
 *
 * A ceiling, not the window itself: the API asks the runtime for the smallest
 * window that holds each request and never more than this, and a call that
 * does not fit under it is read in parts instead of being cut.
 *
 * It is picked from tiers named after VRAM rather than typed as a number. The
 * right value is (VRAM − model weights) ÷ KV-cache-per-token, and that last
 * term follows the model's attention design rather than its size: measured on
 * one 8 GB card, llama3.1:8b costs 143.6 KiB per token of context while
 * gemma3:27b costs 4.8, so the bigger model holds the larger window. Nobody
 * should have to work that out to fill in a form. The stored value is still
 * the same integer, so the picker needs no migration.
 */
export function ContextWindowField({
  value,
  onChange,
  presets,
  model,
  modelContextLength,
}: Props) {
  // Set when the administrator explicitly picks "Personalizado…". Kept apart
  // from the derivation below, so choosing it while the value happens to equal
  // a tier does not snap the picker straight back to that tier.
  const [customChosen, setCustomChosen] = useState(false);

  const overModel = contextOverModel(value, modelContextLength);
  const matching = presets.find((p) => p.tokens === value) ?? null;

  // Derived rather than stored, so a saved value that is not one of the tiers
  // (anything set before the picker existed, or by hand) opens on Personalizado
  // with its number intact instead of being rounded to whichever tier is first.
  const custom = presets.length === 0 || customChosen || !matching;

  return (
    <div className="md:col-span-2">
      <label
        htmlFor="context-window"
        className="mb-2 block text-sm font-medium text-gray-700"
      >
        Ventana de contexto máxima
      </label>

      {presets.length > 0 && (
        <select
          id="context-window"
          value={custom ? CUSTOM : String(value)}
          onChange={(e) => {
            if (e.target.value === CUSTOM) {
              setCustomChosen(true);
              return;
            }
            setCustomChosen(false);
            onChange(e.target.value);
          }}
          className={`${CONTROL_CLASS} bg-white`}
        >
          {presets.map((preset) => (
            <option key={preset.tokens} value={preset.tokens}>
              {preset.label}
              {preset.tokens > 0 &&
                ` — hasta ${preset.tokens.toLocaleString("es-MX")} tokens`}
            </option>
          ))}
          <option value={CUSTOM}>Personalizado…</option>
        </select>
      )}

      {custom && (
        <input
          id={presets.length > 0 ? undefined : "context-window"}
          aria-label="Ventana de contexto máxima, en tokens"
          type="number"
          min={0}
          step={1024}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Tokens. 0 = sin techo."
          className={`${CONTROL_CLASS} ${presets.length > 0 ? "mt-2" : ""}`}
        />
      )}

      {matching && !custom && (
        <p className="mt-2 text-xs text-gray-500">{matching.detail}</p>
      )}

      <p className="mt-2 text-xs text-gray-500">
        Un techo, no un objetivo: cada petición sigue pidiendo la ventana más
        chica que la aguante, porque el KV cache se reserva por la ventana que{" "}
        <em>declaras</em>. Elige la que corresponde a tu tarjeta: pasarte empuja
        el modelo a la RAM del sistema y encarece todas las peticiones; quedarte
        corto solo hace que una llamada larga se lea{" "}
        <strong>en más partes</strong>, que es más lento y da un reporte algo
        más débil. Una llamada que no cabe se lee por partes en vez de
        recortarse en silencio, y el reporte lo avisa.
        {modelContextLength
          ? ` ${model} anuncia ${modelContextLength.toLocaleString("es-MX")} tokens.`
          : " Pulsa «Actualizar lista de modelos» para ver qué ventana soporta el modelo elegido."}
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
