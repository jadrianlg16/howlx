import type {
  AppSettings,
  AvailableKey,
  ProviderInfo,
  SettingChange,
} from "./aiProviderTypes";
import { ApiKeyField } from "./apiKeyField";

interface Props {
  settings: AppSettings;
  providerInfo: Record<string, ProviderInfo>;
  /** The key the API holds for the selected transcription backend, if any. */
  savedKey?: AvailableKey;
  onChange: SettingChange;
}

/**
 * The optional separate backend for turning audio into text.
 *
 * Transcription and analysis are different jobs that suit different models,
 * so they can run on different providers: local Whisper for the audio and
 * Gemini for the report, for instance. Left empty, the analysis provider does
 * both.
 */
export function TranscriptionBackendSection({
  settings,
  providerInfo,
  savedKey,
  onChange,
}: Props) {
  return (
    <div className="mb-8 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-cyan-50 p-6">
      <h2 className="mb-1 text-xl font-semibold text-gray-800">
        Backend de transcripción
      </h2>
      <p className="mb-4 text-sm text-gray-600">
        Opcional. Déjalo en “El mismo que el de análisis” para que un solo
        proveedor haga todo.
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label
            htmlFor="transcription-provider"
            className="mb-2 block text-sm font-medium text-gray-700"
          >
            Proveedor
          </label>
          <select
            id="transcription-provider"
            value={settings.transcription_provider}
            onChange={(e) => onChange("transcription_provider", e.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
          >
            <option value="">El mismo que el de análisis</option>
            {Object.entries(providerInfo)
              .filter(([, info]) => info.supportsAudio)
              .map(([id]) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
          </select>
        </div>

        {settings.transcription_provider && (
          <>
            <div>
              <label
                htmlFor="transcription-model"
                className="mb-2 block text-sm font-medium text-gray-700"
              >
                Modelo
              </label>
              <input
                id="transcription-model"
                type="text"
                value={settings.transcription_model}
                onChange={(e) =>
                  onChange("transcription_model", e.target.value)
                }
                placeholder="whisper-1 · Systran/faster-whisper-small"
                className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="transcription-base-url"
                className="mb-2 block text-sm font-medium text-gray-700"
              >
                URL base
              </label>
              <input
                id="transcription-base-url"
                type="text"
                value={settings.transcription_base_url}
                onChange={(e) =>
                  onChange("transcription_base_url", e.target.value)
                }
                placeholder="http://whisper:8000/v1"
                className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
              />
              <p className="mt-1 text-xs text-gray-500">
                Cualquier servicio compatible con la API de audio de OpenAI,
                incluido uno propio.
              </p>
            </div>

            <ApiKeyField
              id="transcription-api-key"
              value={settings.transcription_api_key}
              onChange={(value) => onChange("transcription_api_key", value)}
              required={
                providerInfo[settings.transcription_provider]?.needsApiKey ??
                false
              }
              savedKey={savedKey}
              ringClass="focus:ring-sky-500"
            />

            <div className="rounded-lg border border-sky-100 bg-white/70 p-3 text-sm text-gray-600 md:col-span-2">
              {providerInfo[settings.transcription_provider]
                ?.supportsDiarization
                ? "Este backend separa a los hablantes desde el audio."
                : "Este backend no oye a los hablantes: los turnos se infieren del texto con el modelo de análisis, que es más débil en llamadas con varias voces."}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
