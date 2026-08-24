/**
 * Types and pure helpers for the AI provider settings page.
 *
 * The shapes mirror what the API returns: `GET /providers` (the provider
 * catalogue), `GET`/`POST /settings` and `POST /providers/models`.
 */

/** One model a backend reported it can actually run. See `ModelInfo` in `providers/base.py`. */
export interface DiscoveredModel {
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

/** One selectable context ceiling. See `CONTEXT_PRESETS` in `registry.py`. */
export interface ContextPreset {
  /** Tokens. 0 = no ceiling. */
  tokens: number;
  label: string;
  detail: string;
}

export interface ProviderInfo {
  info: string;
  /**
   * What to select when switching to this provider. Not `models[0]`: the
   * registry pins Gemini to gemini-2.5-flash on purpose, while the first entry
   * is the moving `gemini-flash-latest` alias, whose free-tier quota runs out
   * after about six uploads. Empty where there is nothing worth guessing
   * (Ollama, LM Studio, custom).
   */
  defaultModel: string;
  /** Suggestions only; the backend's own list wins. See `models` in `registry.py`. */
  models: string[];
  supportsAudio: boolean;
  supportsDiarization: boolean;
  /** The provider cannot work without a key. */
  needsApiKey: boolean;
  /** The provider takes a key, required or not (Custom and LM Studio may). */
  acceptsApiKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
  baseUrlNote?: string;
  supportsModelDiscovery: boolean;
  acceptsContextWindow: boolean;
  /** Ceilings to offer in place of a number; empty where none are served. */
  contextPresets: ContextPreset[];
}

export interface AppSettings {
  ai_provider: string;
  api_key: string;
  base_url: string;
  llm_model: string;
  transcription_engine: string;
  temperature: number;
  max_tokens: number;
  /** Ollama only. A ceiling on the window asked for; 0 = no ceiling. */
  context_window: number;
  /** Empty means "transcribe with the analysis provider", which is the default. */
  transcription_provider: string;
  transcription_model: string;
  transcription_api_key: string;
  transcription_base_url: string;
}

export interface TestProviderResponse {
  success: boolean;
  supports_audio?: boolean;
  test_response?: string;
  error?: string;
}

/** What `POST /providers/models` answered, for the provider it was asked about. */
export interface Discovery {
  provider: string;
  models: DiscoveredModel[];
  /** `live` = the backend listed these. `catalogue` = we fell back to suggestions. */
  source: "live" | "catalogue";
  error: string | null;
  baseUrl: string | null;
}

/**
 * A backend the API holds a key for, from `available_keys` in
 * `GET /settings`. No key material: only where the key belongs and whether it
 * was saved from this page or comes from the server's environment.
 */
export interface AvailableKey {
  provider: string;
  /** Normalised; null for a provider that takes no base URL. */
  base_url: string | null;
  source: "saved" | "environment";
}

export type StatusKind = "success" | "error" | "info" | "warning";

export interface Status {
  message: string;
  type: StatusKind;
}

/** Updates one field of the settings form. */
export type SettingChange = (
  field: keyof AppSettings,
  value: string | number,
) => void;

/** One provider as `GET /providers` describes it, in its `details` list. */
export interface ProviderDetails {
  id: string;
  label: string;
  description: string;
  default_model: string;
  models: string[];
  requires_api_key: boolean;
  /** Takes a key, required or not; absent from older API builds. */
  uses_api_key?: boolean;
  accepts_base_url: boolean;
  default_base_url?: string | null;
  base_url_note?: string;
  supports_model_discovery?: boolean;
  accepts_context_window?: boolean;
  context_presets?: ContextPreset[];
  supports_audio: boolean;
  supports_diarization?: boolean;
}

/**
 * Used only when `GET /providers` fails, so the page can still save a Gemini
 * configuration. The real catalogue comes from the API's provider registry,
 * whose capabilities are read off the provider classes, so the page cannot
 * offer a model or a feature the backend does not have.
 */
export const FALLBACK_PROVIDERS: Record<string, ProviderInfo> = {
  google: {
    info: "Google Gemini. Consigue una key gratuita en Google AI Studio.",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash"],
    supportsAudio: true,
    supportsDiarization: true,
    needsApiKey: true,
    acceptsApiKey: true,
    needsBaseUrl: false,
    supportsModelDiscovery: false,
    acceptsContextWindow: false,
    contextPresets: [],
  },
};

/** The page's view of each provider in a `GET /providers` response. */
export function catalogueFromDetails(
  details: ProviderDetails[],
): Record<string, ProviderInfo> {
  const catalogue: Record<string, ProviderInfo> = {};
  for (const provider of details) {
    catalogue[provider.id] = {
      info: provider.description,
      defaultModel: provider.default_model,
      // May legitimately be empty: for Ollama no name is right to suggest for
      // a host nobody has asked yet (see `models` in registry.py).
      models: provider.models.length
        ? provider.models
        : [provider.default_model].filter(Boolean),
      supportsAudio: provider.supports_audio,
      supportsDiarization: provider.supports_diarization ?? false,
      needsApiKey: provider.requires_api_key,
      acceptsApiKey:
        provider.requires_api_key || provider.uses_api_key === true,
      needsBaseUrl: provider.accepts_base_url,
      defaultBaseUrl: provider.default_base_url ?? undefined,
      baseUrlNote: provider.base_url_note ?? undefined,
      supportsModelDiscovery: provider.supports_model_discovery ?? false,
      acceptsContextWindow: provider.accepts_context_window ?? false,
      contextPresets: provider.context_presets ?? [],
    };
  }
  return catalogue;
}

export const humanSize = (bytes: number | null): string =>
  bytes && bytes > 0 ? `${(bytes / 1e9).toFixed(1)} GB` : "";

export const humanContext = (tokens: number | null): string => {
  if (!tokens || tokens <= 0) return "";
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k ctx` : `${tokens} ctx`;
};

/** What the selected model says its own context window is, once discovery has run. */
export function advertisedContext(
  options: DiscoveredModel[],
  modelId: string,
): number | null {
  return options.find((m) => m.id === modelId.trim())?.context_length ?? null;
}

/**
 * The model's advertised context, when the chosen ceiling exceeds it.
 *
 * Worth saying, because the two numbers look interchangeable and are not: a
 * ceiling above what the model was trained for is clamped by the runtime
 * without a word, so the administrator believes they configured headroom they
 * do not have, and long calls are split at a threshold they did not choose.
 */
export function contextOverModel(
  ceiling: number,
  advertised: number | null,
): number | null {
  return ceiling > 0 && advertised && ceiling > advertised ? advertised : null;
}

/**
 * One spelling per endpoint, the way the API keys its saved keys: lower-case
 * scheme and host, no trailing slash, no fragment. Mirrors `normalise_url` in
 * `api/app/credentials.py`.
 */
export function normaliseUrl(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.protocol}//${parsed.host}${path}${parsed.search}`;
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

/**
 * The key the API holds for a provider at a base URL, if any.
 *
 * Keys are stored per backend: a provider, plus its address for providers that
 * take one, where a blank address means the provider's default. So a saved
 * Gemini key is never offered to a custom endpoint, and a key for one custom
 * endpoint is not offered to another.
 */
export function keyFor(
  keys: AvailableKey[],
  provider: string,
  baseUrl: string,
  info: ProviderInfo | undefined,
): AvailableKey | undefined {
  if (!provider) return undefined;
  const address = info?.needsBaseUrl
    ? normaliseUrl(baseUrl.trim() || info.defaultBaseUrl || "") || null
    : null;
  return keys.find(
    (key) => key.provider === provider && (key.base_url ?? null) === address,
  );
}

/**
 * The message in a FastAPI error body. `detail` is a string for errors the API
 * raises itself and a list of field errors when request validation fails (a
 * 422), which would otherwise surface as "[object Object]".
 */
export function errorDetail(body: unknown): string | null {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((item: { loc?: unknown[]; msg?: string }) => {
      const field = Array.isArray(item?.loc)
        ? item.loc[item.loc.length - 1]
        : null;
      return field
        ? `${String(field)}: ${item.msg ?? "invalid"}`
        : (item?.msg ?? "invalid");
    });
    return parts.length ? parts.join("; ") : null;
  }
  return null;
}

/**
 * The key field's new value after an edit, given what it held before.
 *
 * A masked key (`********1234`) stands for the key saved for the backend and
 * is never edited: typing after it would send `********1234abc`, which the API
 * refuses as the mask of a key it does not hold. So text typed after the mask
 * is taken on its own, deleting into the mask clears it, and a mask replaced
 * wholesale (the field selects it on focus) gives way to what was typed.
 */
export function editMaskedKey(previous: string, next: string): string {
  if (!previous.startsWith("*")) return next;
  if (next.startsWith(previous)) return next.slice(previous.length);
  if (previous.startsWith(next)) return "";
  return next;
}
