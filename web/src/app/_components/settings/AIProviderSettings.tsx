import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Settings,
  Save,
  TestTube,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Info
} from 'lucide-react';

/* ---------- Tipos ---------- */
interface ProviderInfo {
  info: string;
  models: string[];
  supportsAudio: boolean;
  supportsDiarization: boolean;
  needsApiKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
}

interface AppSettings {
  ai_provider: string;
  api_key: string;
  base_url: string;
  llm_model: string;
  transcription_engine: string;
  temperature: number;
  max_tokens: number;
  /** Empty means "transcribe with the analysis provider", which is the default. */
  transcription_provider: string;
  transcription_model: string;
  transcription_api_key: string;
  transcription_base_url: string;
}

interface TestProviderResponse {
  success: boolean;
  supports_audio?: boolean;
  error?: string;
}

/** Placeholder entries the catalogue uses where a provider has no fixed list. */
const FREEFORM_MODELS = [
  'Custom models from LM Studio',
  'Depends on your custom API',
];

/**
 * Keep the current model when the newly selected provider actually offers it,
 * otherwise fall back to that provider's first real model. Sending a Gemini
 * model name to OpenAI is a 404 at the next upload.
 */
function pickModel(models: string[] | undefined, current: string): string {
  const catalogue = (models ?? []).filter((m) => !FREEFORM_MODELS.includes(m));
  if (catalogue.length === 0) return current;
  if (catalogue.includes(current)) return current;
  return catalogue[0] ?? current;
}

/* ---------- Componente ---------- */
const AIProviderSettings: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>({
    ai_provider: 'google',
    api_key: '',
    base_url: '',
    llm_model: 'gemini-2.5-flash',
    transcription_engine: 'ai_provider',
    temperature: 0.1,
    max_tokens: 4000,
    transcription_provider: '',
    transcription_model: '',
    transcription_api_key: '',
    transcription_base_url: ''
  });

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<
    { message: string; type: 'success' | 'error' | 'info' } | null
  >(null);
  const [isTestLoading, setIsTestLoading] = useState(false);
  const [isSaveLoading, setIsSaveLoading] = useState(false);

  /* ---------- Provider catalogue, served by the API ----------
   *
   * This used to be a hardcoded object listing gemini-1.5-flash,
   * gemini-1.0-pro and claude-3-opus-20240229. It went stale: Google has
   * since retired those Gemini models, so the page offered options that 404.
   *
   * GET /backend/providers describes each provider from the registry, with
   * capabilities read off the implementation classes — so the page cannot
   * advertise a feature or a model the backend does not actually support.
   * The static map below is only a fallback for when that request fails.
   */
  const FALLBACK_PROVIDERS: Record<string, ProviderInfo> = useMemo(() => ({
    google: {
      info: 'Google Gemini. Get a free key from Google AI Studio.',
      models: ['gemini-2.5-flash'],
      supportsAudio: true,
      supportsDiarization: true,
      needsApiKey: true,
      needsBaseUrl: false
    }
  }), []);

  const [providerInfo, setProviderInfo] =
    useState<Record<string, ProviderInfo>>(FALLBACK_PROVIDERS);

  useEffect(() => {
    let cancelled = false;

    const loadProviders = async () => {
      try {
        const response = await fetch('/api/admin/providers');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const payload = (await response.json()) as {
          details?: Array<{
            id: string;
            description: string;
            default_model: string;
            models: string[];
            requires_api_key: boolean;
            accepts_base_url: boolean;
            supports_audio: boolean;
            supports_diarization?: boolean;
          }>;
        };

        if (cancelled || !payload.details?.length) return;

        const catalogue: Record<string, ProviderInfo> = {};
        for (const provider of payload.details) {
          catalogue[provider.id] = {
            info: provider.description,
            // An empty list means the backend cannot enumerate them (LM Studio,
            // custom endpoints); fall back to whatever default it suggests.
            models: provider.models.length
              ? provider.models
              : [provider.default_model].filter(Boolean),
            supportsAudio: provider.supports_audio,
            supportsDiarization: provider.supports_diarization ?? false,
            needsApiKey: provider.requires_api_key,
            needsBaseUrl: provider.accepts_base_url
          };
        }
        setProviderInfo(catalogue);
      } catch (error) {
        // Non-fatal: the page still works against the fallback, and the user
        // can type a model name.
        console.warn('Could not load the provider catalogue:', error);
      }
    };

    void loadProviders();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- Funciones memoizadas ---------- */
  const loadCurrentSettings = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/settings`);
      if (!response.ok) throw new Error('Failed to load settings');

      const loaded = (await response.json()) as Partial<AppSettings>;
      setSettings(prev => ({ ...prev, ...loaded }));
      showStatus('Settings loaded successfully', 'success');
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Unknown error loading settings';
      console.error('Error loading settings:', message);
      showStatus('Failed to load current settings', 'error');
    }
  }, []);

  const updateFormFields = useCallback(() => {
    const info = providerInfo[settings.ai_provider];
    if (!info) return;

    setSettings(prev => ({
      ...prev,
      api_key: !info.needsApiKey ? 'not-needed' : prev.api_key,
      base_url: info.needsBaseUrl && !prev.base_url ? info.defaultBaseUrl ?? '' : prev.base_url,
      llm_model: pickModel(info.models, prev.llm_model)
    }));
  }, [settings.ai_provider, providerInfo]);

  /* ---------- Efectos ---------- */
  useEffect(() => {
    loadCurrentSettings();
  }, [loadCurrentSettings]);

  useEffect(() => {
    updateFormFields();
  }, [updateFormFields]);

  /* ---------- Funciones ---------- */
  const showStatus = (
    message: string,
    type: 'success' | 'error' | 'info'
  ) => {
    setStatus({ message, type });
    if (type === 'success') {
      setTimeout(() => setStatus(null), 5000);
    }
  };

  const testProvider = async () => {
    if (!settings.ai_provider || !settings.llm_model) {
      showStatus('Please fill in provider and model name', 'error');
      return;
    }
    if (providerInfo[settings.ai_provider]?.needsApiKey && !settings.api_key) {
      showStatus('API key is required for this provider', 'error');
      return;
    }

    try {
      setIsTestLoading(true);
      showStatus('Testing connection...', 'info');

      const response = await fetch(`/api/admin/test_provider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: settings.ai_provider,
          api_key: settings.api_key,
          model: settings.llm_model,
          base_url: settings.base_url || null
        })
      });
      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: string }) => body?.detail)
          .catch(() => null);
        throw new Error(detail ?? `Test request failed (HTTP ${response.status})`);
      }

      const result: TestProviderResponse = await response.json();

      if (result.success) {
        showStatus(
          `✅ Connection successful! Audio support: ${result.supports_audio ? 'Yes' : 'No'}`,
          'success'
        );
      } else {
        showStatus(`❌ Connection failed: ${result.error}`, 'error');
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('Test error:', message);
      showStatus(`❌ Test failed: ${message}`, 'error');
    } finally {
      setIsTestLoading(false);
    }
  };

  const saveSettings = async () => {
    if (!settings.ai_provider || !settings.llm_model) {
      showStatus('Please fill in all required fields', 'error');
      return;
    }
    if (providerInfo[settings.ai_provider]?.needsApiKey && !settings.api_key) {
      showStatus('API key is required for this provider', 'error');
      return;
    }

    try {
      setIsSaveLoading(true);
      showStatus('Saving settings...', 'info');

      const response = await fetch(`/api/admin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: string }) => body?.detail)
          .catch(() => null);
        throw new Error(detail ?? `Failed to save settings (HTTP ${response.status})`);
      }

      showStatus('✅ Settings saved successfully!', 'success');
      setTimeout(() => {
        showStatus('Settings saved. You can now test the connection.', 'info');
      }, 2000);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('Save error:', message);
      showStatus(`❌ Failed to save settings: ${message}`, 'error');
    } finally {
      setIsSaveLoading(false);
    }
  };

  const handleInputChange = (field: keyof AppSettings, value: string | number) => {
    setSettings(prev => ({ ...prev, [field]: value }));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === 's') {
      e.preventDefault();
      saveSettings();
    }
    if (e.ctrlKey && e.key === 't') {
      e.preventDefault();
      testProvider();
    }
  };

  const currentProviderInfo: ProviderInfo | null = providerInfo[settings.ai_provider] || null;

  /* ---------- JSX ---------- */
  return (
    <div className="min-h-screen p-5" onKeyDown={handleKeyDown}>
      <div className="max-w-4xl mx-auto bg-white/95 backdrop-blur-sm rounded-2xl p-8 shadow-2xl">
        <h1 className="text-center text-4xl font-light mb-8 bg-gradient-to-r from-purple-600 to-purple-800 bg-clip-text text-transparent">
          🤖 AI Provider Settings
        </h1>

        {/* Selección del Proveedor */}
        <div className="mb-8 p-6 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200">
          <div className="flex items-center mb-4">
            <Settings className="w-5 h-5 text-blue-600 mr-2" />
            <h2 className="text-xl font-semibold text-gray-800">AI Provider</h2>
          </div>
          
          <select
            value={settings.ai_provider}
            onChange={(e) => handleInputChange('ai_provider', e.target.value)}
            className="w-full p-3 border border-gray-300 rounded-lg bg-white shadow-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
          >
            <option value="google">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="claude">Anthropic Claude</option>
            <option value="ollama">Ollama (Local)</option>
            <option value="lm_studio">LM Studio</option>
            <option value="custom">Custom API</option>
          </select>

          {currentProviderInfo && (
            <div className="mt-4 p-4 bg-blue-100 rounded-lg">
              <div className="flex items-start">
                <Info className="w-5 h-5 text-blue-600 mr-2 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-blue-800 text-sm">{currentProviderInfo?.info}</p>
                  <div className="mt-2 text-xs text-blue-600">
                    {/* Two facts, not one. Presenting only "Audio Support"
                        made Whisper look like the equal of the Gemini path;
                        it transcribes, but it hears no speakers and attributes
                        turns from the text afterwards. */}
                    <span className="font-medium">Audio Support:</span> {currentProviderInfo?.supportsAudio ? '✅' : '❌'}
                    {currentProviderInfo?.supportsAudio && (
                      <span className="ml-3">
                        <span className="font-medium">Diarización desde el audio:</span>{' '}
                        {currentProviderInfo?.supportsDiarization
                          ? '✅'
                          : '❌ (los turnos se infieren del texto)'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Configuración del Modelo */}
        <div className="mb-8 p-6 bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl border border-green-200">
          <h2 className="text-xl font-semibold mb-4 text-gray-800">Model Configuration</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* API Key */}
            {currentProviderInfo?.needsApiKey && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  API Key *
                </label>
                <input
                  type="password"
                  value={settings.api_key}
                  onChange={(e) => handleInputChange('api_key', e.target.value)}
                  placeholder="Enter your API key"
                  className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
                />
              </div>
            )}

            {/* Base URL */}
            {currentProviderInfo?.needsBaseUrl && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Base URL *
                </label>
                <input
                  type="url"
                  value={settings.base_url}
                  onChange={(e) => handleInputChange('base_url', e.target.value)}
                  placeholder={currentProviderInfo?.defaultBaseUrl || "Enter base URL"}
                  className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
                />
              </div>
            )}

            {/* Model */}
            <div className={currentProviderInfo?.needsBaseUrl && currentProviderInfo?.needsApiKey ? 'md:col-span-2' : ''}>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Model *
              </label>
              {currentProviderInfo && 
               currentProviderInfo.models.length > 1 && 
               currentProviderInfo.models[0] &&
               !currentProviderInfo.models[0].startsWith('Custom') && 
               !currentProviderInfo.models[0].startsWith('Depends') ? (
                <select
                  value={settings.llm_model}
                  onChange={(e) => handleInputChange('llm_model', e.target.value)}
                  className="w-full p-3 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
                >
                  {currentProviderInfo?.models.map((model) => (
                    <option key={model} value={model}>{model}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={settings.llm_model}
                  onChange={(e) => handleInputChange('llm_model', e.target.value)}
                  placeholder="Enter model name"
                  className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
                />
              )}
            </div>
          </div>
        </div>

        {/*
          Transcription backend.

          Turning audio into text and reasoning over that text are different
          jobs wanting different models, and they used to be welded to one
          provider — so "local Whisper for the audio, Gemini for the report"
          was inexpressible. Left empty, one provider does both, exactly as
          before.
        */}
        <div className="mb-8 p-6 bg-gradient-to-r from-sky-50 to-cyan-50 rounded-xl border border-sky-200">
          <h2 className="text-xl font-semibold text-gray-800 mb-1">Transcription backend</h2>
          <p className="text-sm text-gray-600 mb-4">
            Opcional. Déjalo en “Same as the analysis provider” para que un solo
            proveedor haga todo.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Provider
              </label>
              <select
                value={settings.transcription_provider}
                onChange={(e) => handleInputChange('transcription_provider', e.target.value)}
                className="w-full p-3 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
              >
                <option value="">Same as the analysis provider</option>
                {Object.entries(providerInfo)
                  .filter(([, info]) => info.supportsAudio)
                  .map(([id, info]) => (
                    <option key={id} value={id}>{id}</option>
                  ))}
              </select>
            </div>

            {settings.transcription_provider && (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Model
                  </label>
                  <input
                    type="text"
                    value={settings.transcription_model}
                    onChange={(e) => handleInputChange('transcription_model', e.target.value)}
                    placeholder="whisper-1 · Systran/faster-whisper-small"
                    className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Base URL
                  </label>
                  <input
                    type="text"
                    value={settings.transcription_base_url}
                    onChange={(e) => handleInputChange('transcription_base_url', e.target.value)}
                    placeholder="http://whisper:8000/v1"
                    className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Cualquier servicio compatible con la API de audio de OpenAI,
                    incluido uno propio.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    API Key
                  </label>
                  <input
                    type="password"
                    value={settings.transcription_api_key}
                    onChange={(e) => handleInputChange('transcription_api_key', e.target.value)}
                    placeholder="Un servicio local acepta cualquier valor"
                    className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                  />
                </div>

                <div className="md:col-span-2 text-sm text-gray-600 bg-white/70 rounded-lg p-3 border border-sky-100">
                  {providerInfo[settings.transcription_provider]?.supportsDiarization
                    ? 'Este backend separa a los hablantes desde el audio.'
                    : 'Este backend no oye a los hablantes: los turnos se infieren del texto con el modelo de análisis, que es más débil en llamadas con varias voces.'}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Configuración Avanzada */}
        <div className="mb-8 p-6 bg-gradient-to-r from-purple-50 to-pink-50 rounded-xl border border-purple-200">
          <div 
            className="flex items-center justify-between cursor-pointer"
            onClick={() => setShowAdvanced(!showAdvanced)}
          >
            <h2 className="text-xl font-semibold text-gray-800">Advanced Settings</h2>
            {showAdvanced ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>

          {showAdvanced && (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Transcription Engine
                </label>
                <select
                  value={settings.transcription_engine}
                  onChange={(e) => handleInputChange('transcription_engine', e.target.value)}
                  className="w-full p-3 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all"
                >
                  <option value="ai_provider">AI Provider</option>
                  <option value="whisperx" disabled>
                    WhisperX (no implementado)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Temperature ({settings.temperature})
                </label>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={settings.temperature}
                  onChange={(e) => handleInputChange('temperature', parseFloat(e.target.value))}
                  className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Max Tokens
                </label>
                <input
                  type="number"
                  value={settings.max_tokens}
                  onChange={(e) => handleInputChange('max_tokens', parseInt(e.target.value))}
                  min="100"
                  max="32000"
                  className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mensaje de Estado */}
        {status && (
          <div className={`mb-6 p-4 rounded-lg flex items-center ${
            status.type === 'success' ? 'bg-green-100 text-green-800' :
            status.type === 'error' ? 'bg-red-100 text-red-800' :
            'bg-blue-100 text-blue-800'
          }`}>
            {status.type === 'success' && <CheckCircle className="w-5 h-5 mr-2" />}
            {status.type === 'error' && <AlertCircle className="w-5 h-5 mr-2" />}
            {status.type === 'info' && <Info className="w-5 h-5 mr-2" />}
            <span>{status.message}</span>
          </div>
        )}

        {/* Botones de Acción */}
        <div className="flex flex-col sm:flex-row gap-4">
          <button
            type="button"
            onClick={testProvider}
            disabled={isTestLoading}
            className="flex-1 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white font-medium py-3 px-6 rounded-lg transition-all duration-200 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isTestLoading ? (
              <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
            ) : (
              <TestTube className="w-5 h-5 mr-2" />
            )}
            {isTestLoading ? 'Testing...' : 'Test Connection'}
          </button>

          <button
            type="button"
            onClick={saveSettings}
            disabled={isSaveLoading}
            className="flex-1 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white font-medium py-3 px-6 rounded-lg transition-all duration-200 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaveLoading ? (
              <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
            ) : (
              <Save className="w-5 h-5 mr-2" />
            )}
            {isSaveLoading ? 'Saving...' : 'Save Settings'}
          </button>
        </div>

        {/* Shortcuts Info */}
        {/* <div className="mt-6 p-4 bg-gray-50 rounded-lg">
          <p className="text-sm text-gray-600 text-center">
            💡 Keyboard shortcuts: <kbd className="px-2 py-1 bg-gray-200 rounded text-xs">Ctrl+S</kbd> to save, 
            <kbd className="px-2 py-1 bg-gray-200 rounded text-xs ml-2">Ctrl+T</kbd> to test
          </p>
        </div> */}
      </div>
    </div>
  );
};

export default AIProviderSettings;