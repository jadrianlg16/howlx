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
  needsApiKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
  baseUrlNote?: string;
  supportsModelDiscovery: boolean;
  acceptsContextWindow: boolean;
}

export interface AppSettings {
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
  accepts_base_url: boolean;
  default_base_url?: string | null;
  base_url_note?: string;
  supports_model_discovery?: boolean;
  accepts_context_window?: boolean;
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
      needsBaseUrl: provider.accepts_base_url,
      defaultBaseUrl: provider.default_base_url ?? undefined,
      baseUrlNote: provider.base_url_note ?? undefined,
      supportsModelDiscovery: provider.supports_model_discovery ?? false,
      acceptsContextWindow: provider.accepts_context_window ?? false,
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
