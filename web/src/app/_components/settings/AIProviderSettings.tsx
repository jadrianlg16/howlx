import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  ChevronDown,
  ChevronUp,
  Settings,
  Save,
  TestTube,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Info,
  Search,
} from "lucide-react";

/* ---------- Tipos ---------- */

/** One model a backend reported it can actually run. See `ModelInfo` in `providers/base.py`. */
interface DiscoveredModel {
  id: string;
  label: string;
  size_bytes: number | null;
  parameter_size: string | null;
  quantization: string | null;
  family: string | null;
  context_length: number | null;
  capabilities: string[];
  embedding_only: boolean;
}

interface ProviderInfo {
  info: string;
  /**
   * What to select when switching to this provider. Not `models[0]`: the
   * registry pins Gemini to gemini-2.5-flash on purpose — the first entry is
   * the moving `gemini-flash-latest` alias, whose free-tier quota is
   * exhausted after about six uploads. Empty where there is nothing worth
   * guessing (Ollama, LM Studio, custom).
   */
  defaultModel: string;
  /** Suggestions only — the backend's own list wins. See `models` in `registry.py`. */
  models: string[];
  supportsAudio: boolean;
  supportsDiarization: boolean;
  needsApiKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
  baseUrlNote?: string;
  supportsModelDiscovery: boolean;
  acceptsContextWindow: boolean;
}

interface AppSettings {
  ai_provider: string;
  api_key: string;
  base_url: string;
  llm_model: string;
  transcription_engine: string;
  temperature: number;
  max_tokens: number;
  /** Ollama only. 0 = the runtime's own default. */
  context_window: number;
  /** Empty means "transcribe with the analysis provider", which is the default. */
  transcription_provider: string;
  transcription_model: string;
  transcription_api_key: string;
  transcription_base_url: string;
}

interface TestProviderResponse {
  success: boolean;
  supports_audio?: boolean;
  test_response?: string;
  error?: string;
}

/** What `POST /providers/models` answered, for the provider it was asked about. */
interface Discovery {
  provider: string;
  models: DiscoveredModel[];
  /** `live` = the backend listed these. `catalogue` = we fell back to suggestions. */
  source: "live" | "catalogue";
  error: string | null;
  baseUrl: string | null;
}

type StatusKind = "success" | "error" | "info" | "warning";

const humanSize = (bytes: number | null): string =>
  bytes && bytes > 0 ? `${(bytes / 1e9).toFixed(1)} GB` : "";

const humanContext = (tokens: number | null): string => {
  if (!tokens || tokens <= 0) return "";
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k ctx` : `${tokens} ctx`;
};

/* ---------- Componente ---------- */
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

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<{
    message: string;
    type: StatusKind;
  } | null>(null);
  const [isTestLoading, setIsTestLoading] = useState(false);
  const [isSaveLoading, setIsSaveLoading] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);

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
  const FALLBACK_PROVIDERS: Record<string, ProviderInfo> = useMemo(
    () => ({
      google: {
        info: "Google Gemini. Get a free key from Google AI Studio.",
        defaultModel: "gemini-2.5-flash",
        models: ["gemini-2.5-flash"],
        supportsAudio: true,
        supportsDiarization: true,
        needsApiKey: true,
        needsBaseUrl: false,
        supportsModelDiscovery: false,
        acceptsContextWindow: false,
      },
    }),
    [],
  );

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
          details?: Array<{
            id: string;
            label: string;
            description: string;
            default_model: string;
            models: string[];
            requires_api_key: boolean;
            accepts_base_url: boolean;
            default_base_url?: string | null;
            base_url_note?: string;
            supports_model_discovery?: boolean;
            accepts_context_window?: boolean;
            supports_audio: boolean;
            supports_diarization?: boolean;
          }>;
        };

        if (cancelled || !payload.details?.length) return;

        const catalogue: Record<string, ProviderInfo> = {};
        for (const provider of payload.details) {
          catalogue[provider.id] = {
            info: provider.description,
            defaultModel: provider.default_model,
            // May legitimately be empty. For Ollama it now *is* empty, because
            // no name is right to suggest for a host we have not asked — see
            // the comment on `models` in registry.py.
            models: provider.models.length
              ? provider.models
              : [provider.default_model].filter(Boolean),
            supportsAudio: provider.supports_audio,
            supportsDiarization: provider.supports_diarization ?? false,
            needsApiKey: provider.requires_api_key,
            needsBaseUrl: provider.accepts_base_url,
            defaultBaseUrl: provider.default_base_url ?? undefined,
            baseUrlNote: provider.base_url_note ?? undefined,
            supportsModelDiscovery: provider.supports_model_discovery ?? false,
            acceptsContextWindow: provider.accepts_context_window ?? false,
          };
        }
        setProviderInfo(catalogue);
        // The picker used to hardcode its own six <option>s, so a provider
        // added to the registry was invisible here and a removed one still
        // selectable. Both lists now come from the same response.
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

      const loaded = (await response.json()) as Partial<AppSettings>;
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
   * Handled in the change handler, deliberately not in an effect.
   *
   * The previous version reset the form from an effect keyed on the provider
   * *and* the catalogue object, so it could not tell a user switching provider
   * from the page merely learning about one. Both routes ran the reset: the
   * catalogue arrives after the first paint, and the saved configuration
   * arrives separately, so loading a stored Ollama setup looked like a switch
   * and the model field was wiped before the operator saw it. The change
   * handler is the one place that knows a human chose this.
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
   * `api_key` is sent as-is or not at all. The page used to overwrite it with
   * the literal string `not-needed` whenever the selected provider needed no
   * key, and the backend stored that — so choosing Ollama destroyed the saved
   * Gemini key, and switching back failed authentication with no clue why.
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
    if (currentProviderInfo?.needsApiKey && !settings.api_key) {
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

      const saved = (await response.json()) as { persisted?: boolean };
      if (saved.persisted === false) {
        // Live but not durable. Silence here is how the previous behaviour —
        // in-memory settings, wiped by any restart — went unnoticed.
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
                    {/* Two facts, not one. Presenting only "Audio Support"
                        made Whisper look like the equal of the Gemini path;
                        it transcribes, but it hears no speakers and attributes
                        turns from the text afterwards. */}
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
            {/* API Key */}
            {currentProviderInfo?.needsApiKey && (
              <div>
                <label
                  htmlFor="api-key"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  API Key *
                </label>
                <input
                  id="api-key"
                  type="password"
                  value={settings.api_key}
                  onChange={(e) => handleInputChange("api_key", e.target.value)}
                  placeholder="Enter your API key"
                  className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-green-500"
                />
              </div>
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
                  onChange={(e) =>
                    handleInputChange("base_url", e.target.value)
                  }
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
                A free-text input with a datalist, never a bare <select>.

                The <select> it replaces was populated from four names written
                in the source, so on a host with eleven models pulled it
                offered nothing that existed there and gave no way to type what
                did — the model field was effectively read-only and wrong.
                Ollama ids also carry a tag (`gemma3:27b`), which no curated
                list can predict.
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

              {/* The discovered list, with the facts that distinguish one local
                  model from another. A bare list of names cannot tell a 3B from
                  a 27B, which on a local box is the whole decision. */}
              {modelOptions.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1 text-xs text-gray-500">
                    {liveModels
                      ? `${modelOptions.length} model${modelOptions.length === 1 ? "" : "s"} on ${
                          discovery?.baseUrl ?? "this backend"
                        }`
                      : "Suggestions — press Refresh to read the real list"}
                  </p>
                  <div className="max-h-56 divide-y divide-green-100 overflow-y-auto rounded-lg border border-green-200 bg-white">
                    {modelOptions.map((model) => {
                      const selected = model.id === settings.llm_model;
                      return (
                        <button
                          key={model.id}
                          type="button"
                          onClick={() =>
                            handleInputChange("llm_model", model.id)
                          }
                          disabled={model.embedding_only}
                          title={
                            model.embedding_only
                              ? "An embedding model cannot write a report"
                              : undefined
                          }
                          className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                            selected ? "bg-green-100" : "hover:bg-green-50"
                          } ${model.embedding_only ? "cursor-not-allowed opacity-40" : ""}`}
                        >
                          <span className="truncate font-mono">
                            {model.label}
                          </span>
                          <span className="flex items-center gap-2 whitespace-nowrap text-xs text-gray-500">
                            {model.parameter_size && (
                              <span>{model.parameter_size}</span>
                            )}
                            {humanSize(model.size_bytes) && (
                              <span>{humanSize(model.size_bytes)}</span>
                            )}
                            {model.quantization && (
                              <span>{model.quantization}</span>
                            )}
                            {humanContext(model.context_length) && (
                              <span>{humanContext(model.context_length)}</span>
                            )}
                            {model.embedding_only && (
                              <span className="text-amber-600">
                                embeddings only
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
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

        {/*
          Transcription backend.

          Turning audio into text and reasoning over that text are different
          jobs wanting different models, and they used to be welded to one
          provider — so "local Whisper for the audio, Gemini for the report"
          was inexpressible. Left empty, one provider does both, exactly as
          before.
        */}
        <div className="mb-8 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-cyan-50 p-6">
          <h2 className="mb-1 text-xl font-semibold text-gray-800">
            Transcription backend
          </h2>
          <p className="mb-4 text-sm text-gray-600">
            Opcional. Déjalo en “Same as the analysis provider” para que un solo
            proveedor haga todo.
          </p>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="transcription-provider"
                className="mb-2 block text-sm font-medium text-gray-700"
              >
                Provider
              </label>
              <select
                id="transcription-provider"
                value={settings.transcription_provider}
                onChange={(e) =>
                  handleInputChange("transcription_provider", e.target.value)
                }
                className="w-full rounded-lg border border-gray-300 bg-white p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
              >
                <option value="">Same as the analysis provider</option>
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
                    Model
                  </label>
                  <input
                    id="transcription-model"
                    type="text"
                    value={settings.transcription_model}
                    onChange={(e) =>
                      handleInputChange("transcription_model", e.target.value)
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
                    Base URL
                  </label>
                  <input
                    id="transcription-base-url"
                    type="text"
                    value={settings.transcription_base_url}
                    onChange={(e) =>
                      handleInputChange(
                        "transcription_base_url",
                        e.target.value,
                      )
                    }
                    placeholder="http://whisper:8000/v1"
                    className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    Cualquier servicio compatible con la API de audio de OpenAI,
                    incluido uno propio.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="transcription-api-key"
                    className="mb-2 block text-sm font-medium text-gray-700"
                  >
                    API Key
                  </label>
                  <input
                    id="transcription-api-key"
                    type="password"
                    value={settings.transcription_api_key}
                    onChange={(e) =>
                      handleInputChange("transcription_api_key", e.target.value)
                    }
                    placeholder="Un servicio local acepta cualquier valor"
                    className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-sky-500"
                  />
                </div>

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

        {/* Configuración Avanzada */}
        <div className="mb-8 rounded-xl border border-purple-200 bg-gradient-to-r from-purple-50 to-pink-50 p-6">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between"
            onClick={() => setShowAdvanced(!showAdvanced)}
            aria-expanded={showAdvanced}
          >
            <h2 className="text-xl font-semibold text-gray-800">
              Advanced Settings
            </h2>
            {showAdvanced ? (
              <ChevronUp className="h-5 w-5" />
            ) : (
              <ChevronDown className="h-5 w-5" />
            )}
          </button>

          {showAdvanced && (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label
                  htmlFor="transcription-engine"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  Transcription Engine
                </label>
                <select
                  id="transcription-engine"
                  value={settings.transcription_engine}
                  onChange={(e) =>
                    handleInputChange("transcription_engine", e.target.value)
                  }
                  className="w-full rounded-lg border border-gray-300 bg-white p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-purple-500"
                >
                  <option value="ai_provider">AI Provider</option>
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
                  Temperature ({settings.temperature})
                </label>
                <input
                  id="temperature"
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={settings.temperature}
                  onChange={(e) =>
                    handleInputChange("temperature", parseFloat(e.target.value))
                  }
                  className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Every prompt here asks for structured extraction, not prose.
                  0.1 is the default for a reason.
                </p>
              </div>

              <div>
                <label
                  htmlFor="max-tokens"
                  className="mb-2 block text-sm font-medium text-gray-700"
                >
                  Max Tokens
                </label>
                <input
                  id="max-tokens"
                  type="number"
                  value={settings.max_tokens}
                  onChange={(e) =>
                    handleNumberChange("max_tokens", e.target.value, 4000)
                  }
                  min="100"
                  max="32000"
                  className="w-full rounded-lg border border-gray-300 p-3 transition-all focus:border-transparent focus:ring-2 focus:ring-purple-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Output ceiling per completion. Transcription has its own, much
                  larger one.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Mensaje de Estado */}
        {status && (
          <div
            className={`mb-6 flex items-start rounded-lg p-4 ${
              status.type === "success"
                ? "bg-green-100 text-green-800"
                : status.type === "error"
                  ? "bg-red-100 text-red-800"
                  : status.type === "warning"
                    ? "bg-amber-100 text-amber-900"
                    : "bg-blue-100 text-blue-800"
            }`}
          >
            {status.type === "success" && (
              <CheckCircle className="mr-2 h-5 w-5 flex-shrink-0" />
            )}
            {status.type === "error" && (
              <AlertCircle className="mr-2 h-5 w-5 flex-shrink-0" />
            )}
            {status.type === "warning" && (
              <AlertTriangle className="mr-2 h-5 w-5 flex-shrink-0" />
            )}
            {status.type === "info" && (
              <Info className="mr-2 h-5 w-5 flex-shrink-0" />
            )}
            <span>{status.message}</span>
          </div>
        )}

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
