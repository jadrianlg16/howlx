import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

import type { AppSettings, SettingChange } from "./aiProviderTypes";

interface Props {
  settings: AppSettings;
  onChange: SettingChange;
  /** For number inputs: `raw` is the input's value, `fallback` is used when it is empty. */
  onNumberChange: (
    field: keyof AppSettings,
    raw: string,
    fallback: number,
  ) => void;
}

/** Sampling and output limits, collapsed by default. */
export function AdvancedSettingsSection({
  settings,
  onChange,
  onNumberChange,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-8 rounded-xl border border-purple-200 bg-gradient-to-r from-purple-50 to-pink-50 p-6">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <h2 className="text-xl font-semibold text-gray-800">
          Configuración avanzada
        </h2>
        {open ? (
          <ChevronUp className="h-5 w-5" />
        ) : (
          <ChevronDown className="h-5 w-5" />
        )}
      </button>

      {open && (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label
              htmlFor="transcription-engine"
              className="mb-2 block text-sm font-medium text-gray-700"
            >
              Motor de transcripción
            </label>
            <select
              id="transcription-engine"
              value={settings.transcription_engine}
              onChange={(e) => onChange("transcription_engine", e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-purple-500"
            >
              <option value="ai_provider">Proveedor de IA</option>
              <option value="whisperx" disabled>
                WhisperX (no implementado)
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="temperature"
              className="mb-2 block text-sm font-medium text-gray-700"
            >
              Temperatura ({settings.temperature})
            </label>
            <input
              id="temperature"
              type="range"
              min="0"
              max="2"
              step="0.1"
              value={settings.temperature}
              onChange={(e) =>
                onChange("temperature", parseFloat(e.target.value))
              }
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
            <p className="mt-1 text-xs text-gray-500">
              Todos los prompts piden extracción estructurada, no prosa: por eso
              el valor por defecto es 0.1.
            </p>
          </div>

          <div>
            <label
              htmlFor="max-tokens"
              className="mb-2 block text-sm font-medium text-gray-700"
            >
              Tokens máximos
            </label>
            <input
              id="max-tokens"
              type="number"
              value={settings.max_tokens}
              onChange={(e) =>
                onNumberChange("max_tokens", e.target.value, 4000)
              }
              min="100"
              max="32000"
              className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-purple-500"
            />
            <p className="mt-1 text-xs text-gray-500">
              Tope de salida por respuesta. La transcripción tiene el suyo,
              mucho mayor.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
