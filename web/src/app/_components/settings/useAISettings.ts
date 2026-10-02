import { useCallback, useEffect, useMemo, useState } from "react";

import {
  FALLBACK_PROVIDERS,
  catalogueFromDetails,
  keyFor,
  type AppSettings,
  type AvailableKey,
  type DiscoveredModel,
  type Discovery,
  type ProviderInfo,
  type Status,
  type StatusKind,
} from "./aiProviderTypes";
import * as requests from "./aiSettingsRequests";

const INITIAL_SETTINGS: AppSettings = {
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
};

/**
 * The provider catalogue the API serves. The picker and the capabilities
 * shown for each provider come from the same response, so they cannot
 * disagree; until it arrives, or if it cannot, the page works against a
 * fallback and the administrator can type a model name.
 */
function useProviderCatalogue() {
  const [providerInfo, setProviderInfo] =
    useState<Record<string, ProviderInfo>>(FALLBACK_PROVIDERS);
  const [providerOrder, setProviderOrder] = useState<
    Array<{ id: string; label: string }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    requests
      .fetchProviderCatalogue()
      .then((details) => {
        if (cancelled || !details) return;
        setProviderInfo(catalogueFromDetails(details));
        setProviderOrder(details.map((p) => ({ id: p.id, label: p.label })));
      })
      .catch((error: unknown) =>
        console.warn("Could not load the provider catalogue:", error),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  const providerChoices =
    providerOrder.length > 0
      ? providerOrder
      : Object.keys(providerInfo).map((id) => ({ id, label: id }));

  return { providerInfo, providerChoices };
}

/**
 * State behind the AI settings page. The requests themselves, and the
 * decisions that need no React, are in `aiSettingsRequests.ts`.
 */
export function useAISettings() {
  const { providerInfo, providerChoices } = useProviderCatalogue();
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | "discover" | null>(null);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  /** The backends the API holds a key for (`available_keys`). */
  const [availableKeys, setAvailableKeys] = useState<AvailableKey[]>([]);

  const showStatus = useCallback((message: string, type: StatusKind) => {
    setStatus({ message, type });
    if (type === "success") setTimeout(() => setStatus(null), 6000);
  }, []);

  useEffect(() => {
    requests
      .fetchSettings()
      .then((loaded) => {
        setAvailableKeys(loaded.availableKeys);
        setSettings((prev) => ({ ...prev, ...loaded.settings }));
        showStatus("Configuración cargada.", "success");
      })
      .catch((error: unknown) => {
        console.error("Error loading settings:", requests.messageOf(error));
        showStatus("No se pudo cargar la configuración actual.", "error");
      });
  }, [showStatus]);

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

  /* ---------- Switching provider ----------
   *
   * Handled in the change handler, deliberately not in an effect. The
   * catalogue and the saved configuration both arrive after the first paint,
   * and an effect keyed on them could not tell an administrator switching
   * provider from the page loading a saved one; it would wipe the saved
   * model. The change handler is the one place that knows a person chose.
   */
  const changeProvider = (provider: string) => {
    const info = providerInfo[provider];

    // Discovered models belong to the backend they were discovered from.
    setDiscovery(null);

    setSettings((prev) => ({
      ...prev,
      ai_provider: provider,
      // Pre-filled with the address the backend resolves for where it runs:
      // inside a container that is host.docker.internal, not localhost.
      base_url: info?.needsBaseUrl ? (info.defaultBaseUrl ?? "") : "",
      // Cleared: the field held the previous provider's (masked) key, which
      // the API refuses for any other backend. Empty means "the key saved for
      // the backend now selected", if there is one.
      api_key: "",
      // Cleared, never carried across: a Gemini model id sent to OpenAI is a
      // 404 at the next upload, and Ollama has no name worth guessing.
      llm_model: info?.defaultModel ?? "",
      context_window: info?.acceptsContextWindow ? prev.context_window : 0,
    }));
  };

  /** Run one request with its busy flag, reporting any failure. */
  const run = async (
    kind: "test" | "save" | "discover",
    failure: string,
    work: () => Promise<void>,
  ) => {
    setBusy(kind);
    try {
      await work();
    } catch (error: unknown) {
      console.error(`${kind} failed:`, requests.messageOf(error));
      showStatus(`${failure}: ${requests.messageOf(error)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const discoverModels = async () => {
    if (!currentProviderInfo?.supportsModelDiscovery) return;
    showStatus("Consultando qué modelos tiene el backend…", "info");
    await run("discover", "No se pudieron listar los modelos", async () => {
      const result = await requests.discoverModels(settings);
      setDiscovery({
        provider: result.provider,
        models: result.models ?? [],
        source: result.source,
        error: result.error,
        baseUrl: result.base_url,
      });
      const outcome = requests.describeDiscovery(result, settings.llm_model);
      if (outcome.select) {
        const select = outcome.select;
        setSettings((prev) => ({ ...prev, llm_model: select }));
      }
      showStatus(outcome.message, outcome.kind);
    });
  };

  /** Refuse a request that cannot succeed, saying why. */
  const blocked = () => {
    const missing = requests.missingRequirement(
      settings,
      currentProviderInfo,
      Boolean(currentKey),
    );
    if (missing) showStatus(missing, "error");
    return missing !== null;
  };

  const testProvider = async () => {
    if (blocked()) return;
    showStatus("Probando la conexión…", "info");
    await run("test", "La prueba falló", async () => {
      const result = await requests.testProvider(settings, currentProviderInfo);
      if (result.success) {
        showStatus(
          `Conexión correcta. Transcribe audio: ${result.supports_audio ? "sí" : "no"}.`,
          "success",
        );
      } else {
        showStatus(`La conexión falló: ${result.error}`, "error");
      }
    });
  };

  const saveSettings = async () => {
    if (blocked()) return;
    showStatus("Guardando la configuración…", "info");
    await run("save", "No se pudo guardar la configuración", async () => {
      const saved = await requests.saveSettings(settings, currentProviderInfo);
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
          "La configuración ya está activa, pero no se pudo guardar en la " +
            "base de datos, así que se perderá al reiniciar. Revisa los logs de la API.",
          "warning",
        );
      } else {
        showStatus(
          "Configuración guardada. Se conserva al reiniciar.",
          "success",
        );
      }
    });
  };

  const setField = (field: keyof AppSettings, value: string | number) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  /**
   * A masked key stands for the key saved for one backend, so it cannot
   * survive a change of backend: the provider handler clears it, and so do
   * these on an address change. A key the administrator has just typed is
   * kept, since it was typed for this form.
   */
  const setBaseUrl = (value: string) => {
    setSettings((prev) => ({
      ...prev,
      base_url: value,
      api_key: prev.api_key.startsWith("*") ? "" : prev.api_key,
    }));
  };

  const setTranscriptionField = (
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
  const setNumberField = (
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

  return {
    settings,
    status,
    providerInfo,
    providerChoices,
    currentProviderInfo,
    currentKey,
    transcriptionKey,
    discovery,
    modelOptions,
    liveModels,
    modelNotInstalled,
    isDiscovering: busy === "discover",
    isTestLoading: busy === "test",
    isSaveLoading: busy === "save",
    changeProvider,
    discoverModels,
    testProvider,
    saveSettings,
    setField,
    setBaseUrl,
    setTranscriptionField,
    setNumberField,
  };
}
