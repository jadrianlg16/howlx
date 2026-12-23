import {
  errorDetail,
  type AppSettings,
  type AvailableKey,
  type DiscoveredModel,
  type ProviderDetails,
  type ProviderInfo,
  type StatusKind,
  type TestProviderResponse,
} from "./aiProviderTypes";

/**
 * The AI settings page's calls to `/api/admin/*`, and the decisions around
 * them that need no React: what a save sends, what makes a request pointless,
 * and what to say about a model list. `useAISettings` holds the state.
 */

/** The message of an Error, or a generic one. */
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Error desconocido";

/** Throw the API's explanation of a failed response, or *fallback*. */
async function failWith(response: Response, fallback: string): Promise<never> {
  const detail = await response
    .json()
    .then(errorDetail)
    .catch(() => null);
  throw new Error(detail ?? fallback);
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) await failWith(response, `HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** The API's provider catalogue, or null when it could not be read. */
export async function fetchProviderCatalogue(): Promise<
  ProviderDetails[] | null
> {
  const response = await fetch("/api/admin/providers");
  if (!response.ok) return null;
  const payload = (await response.json()) as { details?: ProviderDetails[] };
  return payload.details?.length ? payload.details : null;
}

/**
 * The saved configuration, ready for controlled inputs, and the backends the
 * API holds a key for.
 */
export async function fetchSettings(): Promise<{
  settings: Partial<AppSettings>;
  availableKeys: AvailableKey[];
}> {
  const response = await fetch("/api/admin/settings");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  // `available_keys` describes the stored keys; it is not a setting, and
  // posting it back would be rejected.
  const { available_keys, ...loaded } =
    (await response.json()) as Partial<AppSettings> & {
      available_keys?: AvailableKey[];
    };
  return {
    availableKeys: available_keys ?? [],
    settings: {
      ...loaded,
      // The API sends null for "unset"; the inputs are controlled and React
      // warns (then drops to uncontrolled) the moment one receives null.
      base_url: loaded.base_url ?? "",
      context_window: loaded.context_window ?? 0,
      transcription_provider: loaded.transcription_provider ?? "",
      transcription_model: loaded.transcription_model ?? "",
      transcription_base_url: loaded.transcription_base_url ?? "",
    },
  };
}

export interface DiscoveryResult {
  provider: string;
  models: DiscoveredModel[];
  source: "live" | "catalogue";
  error: string | null;
  base_url: string | null;
}

/** Ask the backend the form points at which models it has. */
export function discoverModels(settings: AppSettings) {
  return postJson<DiscoveryResult>("providers/models", {
    provider: settings.ai_provider,
    base_url: settings.base_url || null,
    api_key: settings.api_key || null,
  });
}

/**
 * What to tell the administrator about a model list, and which model to
 * select: one only when the field is empty or holds something this host does
 * not have, so a deliberate choice is never overwritten.
 */
export function describeDiscovery(
  result: DiscoveryResult,
  currentModel: string,
): { message: string; kind: StatusKind; select: string | null } {
  if (result.source !== "live") {
    return {
      message: `No se pudo leer la lista de modelos de ${result.base_url ?? "esa dirección"}: ${
        result.error ?? "sin motivo indicado"
      }`,
      kind: "error",
      select: null,
    };
  }

  const usable = result.models.filter((m) => !m.embedding_only);
  const first = usable[0];
  if (!first) {
    return {
      message:
        "El backend respondió, pero no tiene cargado ningún modelo de chat.",
      kind: "warning",
      select: null,
    };
  }

  const where = result.base_url ?? "ese host";
  return {
    message:
      usable.length === 1
        ? `Se encontró 1 modelo en ${where}.`
        : `Se encontraron ${usable.length} modelos en ${where}.`,
    kind: "success",
    select: result.models.some((m) => m.id === currentModel) ? null : first.id,
  };
}

/** The context window to send: only local runtimes take one. */
export const contextWindowFor = (
  settings: AppSettings,
  info: ProviderInfo | null,
) => (info?.acceptsContextWindow ? settings.context_window || 0 : 0);

/** Shared by Test and Save: the things that make a request pointless. */
export function missingRequirement(
  settings: AppSettings,
  info: ProviderInfo | null,
  hasSavedKey: boolean,
): string | null {
  if (!settings.ai_provider) return "Elige un proveedor.";
  if (!settings.llm_model.trim()) {
    return info?.supportsModelDiscovery
      ? "Elige un modelo: «Actualizar lista de modelos» muestra los que tiene este backend."
      : "Escribe el nombre del modelo.";
  }
  if (info?.needsApiKey && !settings.api_key && !hasSavedKey) {
    return "Este proveedor necesita una API key.";
  }
  return null;
}

/** Try the configuration in the form without saving it. */
export function testProvider(settings: AppSettings, info: ProviderInfo | null) {
  return postJson<TestProviderResponse>("test_provider", {
    provider: settings.ai_provider,
    api_key: settings.api_key,
    model: settings.llm_model.trim(),
    base_url: settings.base_url.trim() || null,
    // Probe the configuration that will actually run, context window
    // included: a window the loaded model cannot serve is exactly the kind of
    // thing this button exists to catch before an upload does.
    context_window: contextWindowFor(settings, info),
    // The answer shares that window, so the pair is what has to fit.
    max_tokens: settings.max_tokens,
  });
}

/**
 * What a save sends.
 *
 * `api_key` is sent as typed, never replaced with a placeholder for a
 * provider that needs no key, so switching to Ollama and back does not
 * overwrite a saved Gemini key.
 */
export function settingsPayload(
  settings: AppSettings,
  info: ProviderInfo | null,
): Record<string, unknown> {
  return {
    ...settings,
    base_url: settings.base_url.trim() || null,
    llm_model: settings.llm_model.trim(),
    context_window: contextWindowFor(settings, info),
    transcription_provider: settings.transcription_provider || null,
    transcription_model: settings.transcription_model || null,
    transcription_base_url: settings.transcription_base_url || null,
  };
}

export interface SavedSettings {
  persisted?: boolean;
  api_key?: string;
  transcription_api_key?: string;
  available_keys?: AvailableKey[];
}

export function saveSettings(settings: AppSettings, info: ProviderInfo | null) {
  return postJson<SavedSettings>("settings", settingsPayload(settings, info));
}
