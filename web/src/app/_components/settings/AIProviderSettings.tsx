import React from "react";
import { Settings, Save, TestTube, RefreshCw, Info } from "lucide-react";

import { AdvancedSettingsSection } from "./advancedSettingsSection";
import { ApiKeyField } from "./apiKeyField";
import { ModelField } from "./modelField";
import { StatusMessage } from "./statusMessage";
import { TranscriptionBackendSection } from "./transcriptionBackendSection";
import { useAISettings } from "./useAISettings";

/**
 * The administrator's AI configuration: which provider and model analyse
 * calls, an optional separate transcription backend, and sampling limits.
 * The state and the server calls live in `useAISettings`; this renders them.
 */
const AIProviderSettings: React.FC = () => {
  const ai = useAISettings();
  const { settings, currentProviderInfo } = ai;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === "s") {
      e.preventDefault();
      void ai.saveSettings();
    }
    if (e.ctrlKey && e.key === "t") {
      e.preventDefault();
      void ai.testProvider();
    }
  };

  return (
    <div className="min-h-screen p-5" onKeyDown={handleKeyDown}>
      <div className="mx-auto max-w-4xl rounded-2xl bg-white/95 p-8 shadow-2xl backdrop-blur-sm">
        <h1 className="mb-8 bg-gradient-to-r from-purple-600 to-purple-800 bg-clip-text text-center text-4xl font-light text-transparent">
          🤖 Configuración de IA
        </h1>

        {/* Provider */}
        <div className="mb-8 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-6">
          <div className="mb-4 flex items-center">
            <Settings className="mr-2 h-5 w-5 text-blue-600" />
            <h2 className="text-xl font-semibold text-gray-800">
              Proveedor de IA
            </h2>
          </div>

          <select
            value={settings.ai_provider}
            onChange={(e) => ai.changeProvider(e.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white p-3 shadow-sm transition-all focus:border-transparent focus:ring-2 focus:ring-blue-500"
          >
            {ai.providerChoices.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>

          {currentProviderInfo && (
            <div className="mt-4 rounded-lg bg-blue-100 p-4">
              <div className="flex items-start">
                <Info className="mr-2 mt-0.5 h-5 w-5 flex-shrink-0 text-blue-600" />
                <div>
                  <p className="text-sm text-blue-800">
                    {currentProviderInfo.info}
                  </p>
                  <div className="mt-2 text-xs text-blue-600">
                    {/* Two facts, not one: a backend can transcribe audio
                        without hearing who is speaking (Whisper attributes
                        turns from the text afterwards). */}
                    <span className="font-medium">Transcribe audio:</span>{" "}
                    {currentProviderInfo.supportsAudio ? "✅" : "❌"}
                    {currentProviderInfo.supportsAudio && (
                      <span className="ml-3">
                        <span className="font-medium">
                          Diarización desde el audio:
                        </span>{" "}
                        {currentProviderInfo.supportsDiarization
                          ? "✅"
                          : "❌ (los turnos se infieren del texto)"}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Model */}
        <div className="mb-8 rounded-xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-6">
          <h2 className="mb-4 text-xl font-semibold text-gray-800">
            Configuración del modelo
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* API key: required for some providers, optional for Custom and
                LM Studio, absent for Ollama. */}
            {currentProviderInfo?.acceptsApiKey && (
              <ApiKeyField
                id="api-key"
                value={settings.api_key}
                onChange={(value) => ai.setField("api_key", value)}
                required={currentProviderInfo.needsApiKey}
                savedKey={ai.currentKey}
                ringClass="focus:ring-green-500"
              />
            )}

            {currentProviderInfo?.needsBaseUrl && (
              <div>
                <label
                  htmlFor="base-url"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  URL base
                </label>
                <input
                  id="base-url"
                  type="text"
                  value={settings.base_url}
                  onChange={(e) => ai.setBaseUrl(e.target.value)}
                  placeholder={
                    currentProviderInfo.defaultBaseUrl ?? "http://host:puerto"
                  }
                  className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
                />
                {currentProviderInfo.baseUrlNote && (
                  <p className="mt-1 text-xs text-gray-500">
                    {currentProviderInfo.baseUrlNote}
                  </p>
                )}
              </div>
            )}

            <ModelField
              model={settings.llm_model}
              onChange={(id) => ai.setField("llm_model", id)}
              canDiscover={Boolean(currentProviderInfo?.supportsModelDiscovery)}
              isDiscovering={ai.isDiscovering}
              onDiscover={ai.discoverModels}
              options={ai.modelOptions}
              live={ai.liveModels}
              notInstalled={ai.modelNotInstalled}
              discoveryBaseUrl={ai.discovery?.baseUrl ?? null}
              discoveryError={
                ai.discovery?.provider === settings.ai_provider
                  ? ai.discovery.error
                  : null
              }
            />

            {/* Context window: local runtimes only. See RuntimeSettings.context_window. */}
            {currentProviderInfo?.acceptsContextWindow && (
              <div className="md:col-span-2">
                <label
                  htmlFor="context-window"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  Ventana de contexto (tokens)
                </label>
                <input
                  id="context-window"
                  type="number"
                  min={0}
                  step={1024}
                  value={settings.context_window}
                  onChange={(e) =>
                    ai.setNumberField("context_window", e.target.value, 0)
                  }
                  placeholder="0 = el valor por defecto del runtime"
                  className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Ollama recorta un prompt más largo{" "}
                  <strong>sin dar ningún error</strong>, así que con su ventana
                  de 4k una llamada de más de unos minutos se analiza solo por
                  su final y el reporte suena convincente aunque no lo sea. 0
                  deja el valor por defecto de Ollama; súbela al menos a la
                  longitud de tu transcripción más larga, dentro de lo que
                  soporte el modelo.
                </p>
              </div>
            )}
          </div>
        </div>

        <TranscriptionBackendSection
          settings={settings}
          providerInfo={ai.providerInfo}
          savedKey={ai.transcriptionKey}
          onChange={ai.setTranscriptionField}
        />

        <AdvancedSettingsSection
          settings={settings}
          onChange={ai.setField}
          onNumberChange={ai.setNumberField}
        />

        {ai.status && <StatusMessage status={ai.status} />}

        {/* Actions */}
        <div className="flex flex-col gap-4 sm:flex-row">
          <button
            type="button"
            onClick={ai.testProvider}
            disabled={ai.isTestLoading}
            className="flex flex-1 items-center justify-center rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 px-6 py-3 font-medium text-white transition-all duration-200 hover:from-blue-600 hover:to-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ai.isTestLoading ? (
              <RefreshCw className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <TestTube className="mr-2 h-5 w-5" />
            )}
            {ai.isTestLoading ? "Probando…" : "Probar conexión"}
          </button>

          <button
            type="button"
            onClick={ai.saveSettings}
            disabled={ai.isSaveLoading}
            className="flex flex-1 items-center justify-center rounded-lg bg-gradient-to-r from-green-500 to-green-600 px-6 py-3 font-medium text-white transition-all duration-200 hover:from-green-600 hover:to-green-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ai.isSaveLoading ? (
              <RefreshCw className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <Save className="mr-2 h-5 w-5" />
            )}
            {ai.isSaveLoading ? "Guardando…" : "Guardar configuración"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AIProviderSettings;
