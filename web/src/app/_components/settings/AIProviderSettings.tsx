import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Settings,
  Save,
  TestTube,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Info,
  Search,
} from "lucide-react";

import { AdvancedSettingsSection } from "./advancedSettingsSection";
import {
  FALLBACK_PROVIDERS,
  catalogueFromDetails,
  keyFor,
  type AppSettings,
  type AvailableKey,
  type DiscoveredModel,
  type Discovery,
  type ProviderDetails,
  type ProviderInfo,
  type Status,
  type StatusKind,
  type TestProviderResponse,
} from "./aiProviderTypes";
import { ApiKeyField } from "./apiKeyField";
import { ModelList } from "./modelList";
import { StatusMessage } from "./statusMessage";
import { TranscriptionBackendSection } from "./transcriptionBackendSection";

/**
 * The administrator's AI configuration: which provider and model analyse
 * calls, an optional separate transcription backend, and sampling limits.
 *
 * Reads and writes go through `/api/admin/*`, which checks that the caller is
 * an administrator before forwarding to the API. What the page offers comes
 * from the API's own provider catalogue, not from a list kept here.
 */
const AIProviderSettings: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>({
    ai_provider: "google",
    api_key: "",
    base_url: "",
    llm_model: "gemini-2.5-flash",
    transcription_engine: "ai_provider",
    temperature: 0.1,
    max_tokens: 4000,
    context_window: 0,
    transcription_provider: "",
    transcription_model: "",
    transcription_api_key: "",
    transcription_base_url: "",
  });

  const [status, setStatus] = useState<Status | null>(null);
  const [isTestLoading, setIsTestLoading] = useState(false);
  const [isSaveLoading, setIsSaveLoading] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  /** The backends the API holds a key for (`available_keys`). */
  const [availableKeys, setAvailableKeys] = useState<AvailableKey[]>([]);

  /* ---------- Provider catalogue, served by the API ---------- */
  const [providerInfo, setProviderInfo] =
    useState<Record<string, ProviderInfo>>(FALLBACK_PROVIDERS);
  const [providerOrder, setProviderOrder] = useState<
    Array<{ id: string; label: string }>
  >([]);

  useEffect(() => {
    let cancelled = false;

    const loadProviders = async () => {
      try {
        const response = await fetch("/api/admin/providers");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const payload = (await response.json()) as {
          details?: ProviderDetails[];
        };

        if (cancelled || !payload.details?.length) return;

        // The provider picker and the capabilities shown for each provider
        // come from the same response, so they cannot disagree.
        setProviderInfo(catalogueFromDetails(payload.details));
        setProviderOrder(
          payload.details.map((p) => ({ id: p.id, label: p.label })),
        );
      } catch (error) {
        // Non-fatal: the page still works against the fallback, and the user
        // can type a model name.
        console.warn("Could not load the provider catalogue:", error);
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
      if (!response.ok) throw new Error("Failed to load settings");

      // `available_keys` describes the stored keys; it is not a setting, and
      // posting it back would be rejected.
      const { available_keys, ...loaded } =
        (await response.json()) as Partial<AppSettings> & {
          available_keys?: AvailableKey[];
        };
      setAvailableKeys(available_keys ?? []);
      setSettings((prev) => ({
        ...prev,
        ...loaded,
        // The API sends null for "unset"; the inputs are controlled and React
        // warns (then drops to uncontrolled) the moment one receives null.
        base_url: loaded.base_url ?? "",
        context_window: loaded.context_window ?? 0,
        transcription_provider: loaded.transcription_provider ?? "",
        transcription_model: loaded.transcription_model ?? "",
        transcription_base_url: loaded.transcription_base_url ?? "",
      }));
      showStatus("Settings loaded successfully", "success");
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown error loading settings";
      console.error("Error loading settings:", message);
      showStatus("Failed to load current settings", "error");
    }
  }, []);

  useEffect(() => {
    void loadCurrentSettings();
  }, [loadCurrentSettings]);

  /* ---------- Switching provider ----------
   *
   * Handled in the change handler, deliberately not in an effect. The
   * catalogue and the saved configuration both arrive after the first paint,
   * and an effect keyed on them could not tell an administrator switching
   * provider from the page loading a saved one; it would wipe the saved
   * model. The change handler is the one place that knows a person chose.
   */
  const handleProviderChange = (provider: string) => {
    const info = providerInfo[provider];

    // Discovered models belong to the backend they were discovered from.
    setDiscovery(null);

    setSettings((prev) => ({
      ...prev,
      ai_provider: provider,
      // Pre-filled so the field is answerable rather than an empty box.
      // The value comes from the backend, which resolves it for where it is
      // running — inside a container that is host.docker.internal, not
      // localhost.
      base_url: info?.needsBaseUrl ? (info.defaultBaseUrl ?? "") : "",
      // Cleared: the field held the previous provider's (masked) key, which
      // the API refuses for any other backend. Empty means "the key saved
      // for the backend now selected", if there is one.
      api_key: "",
      // Cleared, never carried across: a Gemini model id sent to OpenAI is a
      // 404 at the next upload, and Ollama has no name worth guessing.
      llm_model: info?.defaultModel ?? "",
      context_window: info?.acceptsContextWindow ? prev.context_window : 0,
    }));
  };

  /* ---------- Funciones ---------- */
  const showStatus = (message: string, type: StatusKind) => {
    setStatus({ message, type });
    if (type === "success") {
      setTimeout(() => setStatus(null), 6000);
    }
  };

  const currentProviderInfo: ProviderInfo | null =
    providerInfo[settings.ai_provider] ?? null;

  /** The key the API holds for the analysis backend now selected, if any. */
  const currentKey = keyFor(
    availableKeys,
    settings.ai_provider,
    settings.base_url,
    currentProviderInfo ?? undefined,
  );
  const transcriptionKey = keyFor(
    availableKeys,
    settings.transcription_provider,
    settings.transcription_base_url,
    providerInfo[settings.transcription_provider],
  );

  /** Models for the current provider: discovered if we have them, else suggestions. */
  const modelOptions: DiscoveredModel[] = useMemo(() => {
    if (discovery && discovery.provider === settings.ai_provider)
      return discovery.models;
    return (currentProviderInfo?.models ?? []).filter(Boolean).map((id) => ({
      id,
      label: id,
      size_bytes: null,
      parameter_size: null,
      quantization: null,
      family: null,
      context_length: null,
      capabilities: [],
      embedding_only: false,
    }));
  }, [discovery, settings.ai_provider, currentProviderInfo]);

  const liveModels =
    discovery?.provider === settings.ai_provider && discovery.source === "live";

  /**
   * True when we have a live list and the typed model is not on it.
   *
   * Worth saying out loud rather than leaving to the next upload: for Ollama
   * this is almost always a missing tag — the host has `llama3.1:8b` and the
   * field says `llama3.1`, which resolves to `:latest` and 404s.
   */
  const modelNotInstalled =
    liveModels &&
    settings.llm_model.trim() !== "" &&
    !modelOptions.some((m) => m.id === settings.llm_model.trim());

  const discoverModels = async () => {
    if (!currentProviderInfo?.supportsModelDiscovery) return;

    try {
      setIsDiscovering(true);
      showStatus("Asking the backend which models it has…", "info");

      const response = await fetch("/api/admin/providers/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: settings.ai_provider,
          base_url: settings.base_url || null,
          api_key: settings.api_key || null,
        }),
      });
      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: string }) => body?.detail)
          .catch(() => null);
        throw new Error(detail ?? `HTTP ${response.status}`);
      }

      const result = (await response.json()) as {
        provider: string;
        models: DiscoveredModel[];
        source: "live" | "catalogue";
        error: string | null;
        base_url: string | null;
      };

      setDiscovery({
        provider: result.provider,
        models: result.models ?? [],
        source: result.source,
        error: result.error,
        baseUrl: result.base_url,
      });

      if (result.source !== "live") {
        showStatus(
          `Could not read the model list from ${result.base_url ?? "that address"}: ${
            result.error ?? "no reason given"
          }`,
          "error",
        );
        return;
      }

      const usable = result.models.filter((m) => !m.embedding_only);
      const first = usable[0];
      if (!first) {
        showStatus(
          "That backend answered, but has no chat-capable model loaded.",
          "warning",
        );
        return;
      }

      // Pick one only when the field is empty or holds something this host
      // does not have. A deliberate choice is never overwritten.
      const stillValid = result.models.some((m) => m.id === settings.llm_model);
      if (!stillValid) {
        setSettings((prev) => ({ ...prev, llm_model: first.id }));
      }
      showStatus(
        `Found ${usable.length} model${usable.length === 1 ? "" : "s"} on ${
          result.base_url ?? "that host"
        }.`,
        "success",
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error("Model discovery error:", message);
      showStatus(`Could not list models: ${message}`, "error");
    } finally {
      setIsDiscovering(false);
    }
  };

  /**
   * What actually goes over the wire.
   *
   * `api_key` is sent as typed, never replaced with a placeholder for a
   * provider that needs no key, so switching to Ollama and back does not
   * overwrite a saved Gemini key.
   */
  const payloadFor = (): Record<string, unknown> => ({
    ...settings,
    base_url: settings.base_url.trim() || null,
    llm_model: settings.llm_model.trim(),
    context_window: currentProviderInfo?.acceptsContextWindow
      ? settings.context_window || 0
      : 0,
    transcription_provider: settings.transcription_provider || null,
    transcription_model: settings.transcription_model || null,
    transcription_base_url: settings.transcription_base_url || null,
  });

  /** Shared by Test and Save: the two things that make a request pointless. */
  const missingRequirement = (): string | null => {
    if (!settings.ai_provider) return "Choose a provider.";
    if (!settings.llm_model.trim()) {
      return currentProviderInfo?.supportsModelDiscovery
        ? "Choose a model — press Refresh to list what this backend has."
        : "Enter a model name.";
    }
    if (currentProviderInfo?.needsApiKey && !settings.api_key && !currentKey) {
      return "This provider needs an API key.";
    }
    return null;
  };

  const testProvider = async () => {
    const missing = missingRequirement();
    if (missing) {
      showStatus(missing, "error");
      return;
    }

    try {
      setIsTestLoading(true);
      showStatus("Testing connection…", "info");

      const response = await fetch(`/api/admin/test_provider`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: settings.ai_provider,
          api_key: settings.api_key,
          model: settings.llm_model.trim(),
          base_url: settings.base_url.trim() || null,
          // Probe the configuration that will actually run, context window
          // included — a window the loaded model cannot serve is exactly the
          // kind of thing this button exists to catch before an upload does.
          context_window: currentProviderInfo?.acceptsContextWindow
            ? settings.context_window || 0
            : 0,
        }),
      });
      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: string }) => body?.detail)
          .catch(() => null);
        throw new Error(
          detail ?? `Test request failed (HTTP ${response.status})`,
        );
      }

      const result: TestProviderResponse = await response.json();

      if (result.success) {
        showStatus(
          `✅ Connection successful. Audio support: ${result.supports_audio ? "yes" : "no"}.`,
          "success",
        );
      } else {
        showStatus(`❌ Connection failed: ${result.error}`, "error");
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error("Test error:", message);
      showStatus(`❌ Test failed: ${message}`, "error");
    } finally {
      setIsTestLoading(false);
    }
  };

  const saveSettings = async () => {
    const missing = missingRequirement();
    if (missing) {
      showStatus(missing, "error");
      return;
    }

    try {
      setIsSaveLoading(true);
      showStatus("Saving settings…", "info");

      const response = await fetch(`/api/admin/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadFor()),
      });
      if (!response.ok) {
        const detail = await response
          .json()
          .then((body: { detail?: string }) => body?.detail)
          .catch(() => null);
        throw new Error(
          detail ?? `Failed to save settings (HTTP ${response.status})`,
        );
      }

      const saved = (await response.json()) as {
        persisted?: boolean;
        api_key?: string;
        transcription_api_key?: string;
        available_keys?: AvailableKey[];
      };
      // The response carries the saved keys masked, and which backends now
      // have one, so the form shows what the API holds rather than what was
      // typed.
      if (saved.available_keys) setAvailableKeys(saved.available_keys);
      setSettings((prev) => ({
        ...prev,
        api_key: saved.api_key ?? prev.api_key,
        transcription_api_key:
          saved.transcription_api_key ?? prev.transcription_api_key,
      }));
      if (saved.persisted === false) {
        // Live but not durable: said out loud, because otherwise the loss
        // only shows after the next restart.
        showStatus(
          "⚠️ Settings are live, but could not be written to the database, so a " +
            "restart will discard them. Check the API logs.",
          "warning",
        );
      } else {
        showStatus(
          "✅ Settings saved. They will survive a restart.",
          "success",
        );
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error("Save error:", message);
      showStatus(`❌ Failed to save settings: ${message}`, "error");
    } finally {
      setIsSaveLoading(false);
    }
  };

  const handleInputChange = (
    field: keyof AppSettings,
    value: string | number,
  ) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  /**
   * A masked key stands for the key saved for one backend, so it cannot
   * survive a change of backend: the provider handler clears it, and so do
   * these on an address change. A key the administrator has just typed is
   * kept, since it was typed for this form.
   */
  const handleBaseUrlChange = (value: string) => {
    setSettings((prev) => ({
      ...prev,
      base_url: value,
      api_key: prev.api_key.startsWith("*") ? "" : prev.api_key,
    }));
  };

  const handleTranscriptionChange = (
    field: keyof AppSettings,
    value: string | number,
  ) => {
    setSettings((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "transcription_provider") {
        next.transcription_api_key = "";
      } else if (
        field === "transcription_base_url" &&
        prev.transcription_api_key.startsWith("*")
      ) {
        next.transcription_api_key = "";
      }
      return next;
    });
  };

  /** Number inputs hand back '' when cleared, and parseInt('') is NaN — which
   *  JSON.stringify writes as null and Pydantic rejects with a 422. */
  const handleNumberChange = (
    field: keyof AppSettings,
    raw: string,
    fallback: number,
  ) => {
    const parsed = parseInt(raw, 10);
    setSettings((prev) => ({
      ...prev,
      [field]: Number.isFinite(parsed) ? parsed : fallback,
    }));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === "s") {
      e.preventDefault();
      void saveSettings();
    }
    if (e.ctrlKey && e.key === "t") {
      e.preventDefault();
      void testProvider();
    }
  };

  const providerChoices =
    providerOrder.length > 0
      ? providerOrder
      : Object.keys(providerInfo).map((id) => ({ id, label: id }));

  /* ---------- JSX ---------- */
  return (
    <div className="min-h-screen p-5" onKeyDown={handleKeyDown}>
      <div className="mx-auto max-w-4xl rounded-2xl bg-white/95 p-8 shadow-2xl backdrop-blur-sm">
        <h1 className="mb-8 bg-gradient-to-r from-purple-600 to-purple-800 bg-clip-text text-center text-4xl font-light text-transparent">
          🤖 AI Provider Settings
        </h1>

        {/* Selección del Proveedor */}
        <div className="mb-8 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-6">
          <div className="mb-4 flex items-center">
            <Settings className="mr-2 h-5 w-5 text-blue-600" />
            <h2 className="text-xl font-semibold text-gray-800">AI Provider</h2>
          </div>

          <select
            value={settings.ai_provider}
            onChange={(e) => handleProviderChange(e.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white p-3 shadow-sm transition-all focus:border-transparent focus:ring-2 focus:ring-blue-500"
          >
            {providerChoices.map((provider) => (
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
                    <span className="font-medium">Audio Support:</span>{" "}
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

        {/* Configuración del Modelo */}
        <div className="mb-8 rounded-xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-6">
          <h2 className="mb-4 text-xl font-semibold text-gray-800">
            Model Configuration
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* API Key: required for some providers, optional for Custom and
                LM Studio, absent for Ollama. */}
            {currentProviderInfo?.acceptsApiKey && (
              <ApiKeyField
                id="api-key"
                value={settings.api_key}
                onChange={(value) => handleInputChange("api_key", value)}
                required={currentProviderInfo.needsApiKey}
                savedKey={currentKey}
                ringClass="focus:ring-green-500"
              />
            )}

            {/* Base URL */}
            {currentProviderInfo?.needsBaseUrl && (
              <div>
                <label
                  htmlFor="base-url"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  Base URL
                </label>
                <input
                  id="base-url"
                  type="text"
                  value={settings.base_url}
                  onChange={(e) => handleBaseUrlChange(e.target.value)}
                  placeholder={
                    currentProviderInfo.defaultBaseUrl ?? "http://host:port"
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

            {/* Model */}
            <div className="md:col-span-2">
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="llm-model"
                  className="block text-sm font-medium text-gray-700"
                >
                  Model *
                </label>
                {currentProviderInfo?.supportsModelDiscovery && (
                  <button
                    type="button"
                    onClick={discoverModels}
                    disabled={isDiscovering}
                    className="inline-flex items-center text-xs font-medium text-green-700 hover:text-green-900 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isDiscovering ? (
                      <RefreshCw className="mr-1 h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="mr-1 h-4 w-4" />
                    )}
                    {isDiscovering ? "Reading…" : "Refresh model list"}
                  </button>
                )}
              </div>

              {/*
                A free-text input with a datalist rather than a <select>: a
                local host can have any model pulled, and Ollama ids carry a
                tag (`gemma3:27b`) that no fixed list can predict.
              */}
              <input
                id="llm-model"
                type="text"
                list="llm-model-options"
                value={settings.llm_model}
                onChange={(e) => handleInputChange("llm_model", e.target.value)}
                placeholder={
                  currentProviderInfo?.supportsModelDiscovery
                    ? "Type a model id, or press Refresh to list them"
                    : "Enter model name"
                }
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-gray-300 p-3 font-mono text-sm transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
              />
              <datalist id="llm-model-options">
                {modelOptions
                  .filter((model) => !model.embedding_only)
                  .map((model) => (
                    <option key={model.id} value={model.id} />
                  ))}
              </datalist>

              {modelNotInstalled && (
                <p className="mt-2 flex items-start text-xs text-amber-700">
                  <AlertTriangle className="mr-1 h-4 w-4 flex-shrink-0" />
                  <span>
                    <span className="font-mono">{settings.llm_model}</span> is
                    not in the list this backend returned. For Ollama the usual
                    cause is a missing tag — pull it with{" "}
                    <span className="font-mono">
                      ollama pull {settings.llm_model}
                    </span>
                    , or pick one below.
                  </span>
                </p>
              )}

              {modelOptions.length > 0 && (
                <ModelList
                  models={modelOptions}
                  selectedId={settings.llm_model}
                  live={liveModels}
                  baseUrl={discovery?.baseUrl ?? null}
                  onSelect={(id) => handleInputChange("llm_model", id)}
                />
              )}

              {discovery?.provider === settings.ai_provider &&
                discovery.error && (
                  <p className="mt-2 flex items-start text-xs text-red-700">
                    <AlertCircle className="mr-1 h-4 w-4 flex-shrink-0" />
                    <span>{discovery.error}</span>
                  </p>
                )}
            </div>

            {/* Context window — local runtimes only. See RuntimeSettings.context_window. */}
            {currentProviderInfo?.acceptsContextWindow && (
              <div className="md:col-span-2">
                <label
                  htmlFor="context-window"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  Context window (tokens)
                </label>
                <input
                  id="context-window"
                  type="number"
                  min={0}
                  step={1024}
                  value={settings.context_window}
                  onChange={(e) =>
                    handleNumberChange("context_window", e.target.value, 0)
                  }
                  placeholder="0 = the runtime's own default"
                  className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Ollama truncates a longer prompt{" "}
                  <strong>without any error</strong>, so at its stock 4k window
                  a call of more than a few minutes is analysed from its tail
                  only and the report reads as confident nonsense. 0 keeps
                  Ollama&apos;s default; raise it to at least the length of your
                  longest transcript, within what the model above supports.
                </p>
              </div>
            )}
          </div>
        </div>

        <TranscriptionBackendSection
          settings={settings}
          providerInfo={providerInfo}
          savedKey={transcriptionKey}
          onChange={handleTranscriptionChange}
        />

        <AdvancedSettingsSection
          settings={settings}
          onChange={handleInputChange}
          onNumberChange={handleNumberChange}
        />

        {status && <StatusMessage status={status} />}

        {/* Botones de Acción */}
        <div className="flex flex-col gap-4 sm:flex-row">
          <button
            type="button"
            onClick={testProvider}
            disabled={isTestLoading}
            className="flex flex-1 items-center justify-center rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 px-6 py-3 font-medium text-white transition-all duration-200 hover:from-blue-600 hover:to-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isTestLoading ? (
              <RefreshCw className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <TestTube className="mr-2 h-5 w-5" />
            )}
            {isTestLoading ? "Testing..." : "Test Connection"}
          </button>

          <button
            type="button"
            onClick={saveSettings}
            disabled={isSaveLoading}
            className="flex flex-1 items-center justify-center rounded-lg bg-gradient-to-r from-green-500 to-green-600 px-6 py-3 font-medium text-white transition-all duration-200 hover:from-green-600 hover:to-green-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaveLoading ? (
              <RefreshCw className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <Save className="mr-2 h-5 w-5" />
            )}
            {isSaveLoading ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AIProviderSettings;
