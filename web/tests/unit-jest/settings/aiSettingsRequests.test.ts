import { expect, describe, it } from "@jest/globals";
import {
  describeDiscovery,
  missingRequirement,
  settingsPayload,
  type DiscoveryResult,
} from "@/app/_components/settings/aiSettingsRequests";
import type {
  AppSettings,
  ProviderInfo,
} from "@/app/_components/settings/aiProviderTypes";

/**
 * The AI settings page's decisions that need no browser: what a save sends,
 * what stops a request before it is made, and what a model list means.
 */

const settings = (over: Partial<AppSettings> = {}): AppSettings => ({
  ai_provider: "ollama",
  api_key: "",
  base_url: " http://host.docker.internal:11434 ",
  llm_model: " llama3.1:8b ",
  transcription_engine: "ai_provider",
  temperature: 0.1,
  max_tokens: 4000,
  context_window: 8192,
  transcription_provider: "",
  transcription_model: "",
  transcription_api_key: "",
  transcription_base_url: "",
  ...over,
});

const info = (over: Partial<ProviderInfo> = {}): ProviderInfo => ({
  info: "",
  defaultModel: "",
  models: [],
  needsApiKey: false,
  acceptsApiKey: false,
  needsBaseUrl: true,
  supportsAudio: false,
  supportsDiarization: false,
  supportsModelDiscovery: true,
  acceptsContextWindow: true,
  contextPresets: [],
  ...over,
});

const model = (id: string, embedding_only = false) => ({
  id,
  label: id,
  size_bytes: null,
  parameter_size: null,
  quantization: null,
  family: null,
  context_length: null,
  capabilities: [],
  embedding_only,
});

describe("settingsPayload", () => {
  it("trims the address and model, and sends blanks as null", () => {
    const payload = settingsPayload(settings(), info());
    expect(payload).toMatchObject({
      base_url: "http://host.docker.internal:11434",
      llm_model: "llama3.1:8b",
      context_window: 8192,
      transcription_provider: null,
      transcription_model: null,
      transcription_base_url: null,
    });
  });

  it("sends a context window only to a provider that takes one", () => {
    const payload = settingsPayload(
      settings(),
      info({ acceptsContextWindow: false }),
    );
    expect(payload.context_window).toBe(0);
  });
});

describe("missingRequirement", () => {
  it("asks for a model, pointing at discovery when the backend has it", () => {
    expect(
      missingRequirement(settings({ llm_model: " " }), info(), false),
    ).toMatch(/Actualizar lista de modelos/);
    expect(
      missingRequirement(
        settings({ llm_model: "" }),
        info({ supportsModelDiscovery: false }),
        false,
      ),
    ).toBe("Escribe el nombre del modelo.");
  });

  it("asks for a key only when none is typed or saved", () => {
    const needsKey = info({ needsApiKey: true });
    expect(missingRequirement(settings(), needsKey, false)).toMatch(/API key/);
    expect(missingRequirement(settings(), needsKey, true)).toBeNull();
    expect(
      missingRequirement(settings({ api_key: "sk-typed" }), needsKey, false),
    ).toBeNull();
  });
});

describe("describeDiscovery", () => {
  const live = (models: ReturnType<typeof model>[]): DiscoveryResult => ({
    provider: "ollama",
    models,
    source: "live",
    error: null,
    base_url: "http://host.docker.internal:11434",
  });

  it("selects the first chat model when the typed one is not there", () => {
    const outcome = describeDiscovery(
      live([model("nomic-embed-text", true), model("gemma3:27b")]),
      "llama3.1",
    );
    expect(outcome).toMatchObject({ kind: "success", select: "gemma3:27b" });
    expect(outcome.message).toBe(
      "Se encontró 1 modelo en http://host.docker.internal:11434.",
    );
  });

  it("never overwrites a model the backend does have", () => {
    const outcome = describeDiscovery(
      live([model("gemma3:27b"), model("llama3.1:8b")]),
      "llama3.1:8b",
    );
    expect(outcome.select).toBeNull();
  });

  it("warns when only embedding models are loaded", () => {
    expect(
      describeDiscovery(live([model("nomic-embed-text", true)]), "").kind,
    ).toBe("warning");
  });

  it("reports a list that came from the catalogue as a failure", () => {
    const outcome = describeDiscovery(
      {
        provider: "ollama",
        models: [],
        source: "catalogue",
        error: "the provider could not be reached",
        base_url: null,
      },
      "",
    );
    expect(outcome.kind).toBe("error");
    expect(outcome.message).toContain("the provider could not be reached");
  });
});
