import { expect, describe, it } from "@jest/globals";
import {
  advertisedContext,
  catalogueFromDetails,
  contextOverModel,
  editMaskedKey,
  errorDetail,
  keyFor,
  normaliseUrl,
  type AvailableKey,
  type DiscoveredModel,
  type ProviderDetails,
} from "@/app/_components/settings/aiProviderTypes";

const details: ProviderDetails[] = [
  {
    id: "google",
    label: "Google Gemini",
    description: "",
    default_model: "gemini-2.5-flash",
    models: ["gemini-2.5-flash"],
    requires_api_key: true,
    uses_api_key: true,
    accepts_base_url: false,
    supports_audio: true,
  },
  {
    id: "custom",
    label: "Custom endpoint",
    description: "",
    default_model: "",
    models: [],
    requires_api_key: false,
    uses_api_key: true,
    accepts_base_url: true,
    supports_audio: false,
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    description: "",
    default_model: "",
    models: [],
    requires_api_key: false,
    uses_api_key: false,
    accepts_base_url: true,
    default_base_url: "http://host.docker.internal:11434",
    supports_audio: false,
  },
];
const catalogue = catalogueFromDetails(details);

describe("normaliseUrl", () => {
  it("lower-cases the scheme and host and drops trailing slashes", () => {
    expect(normaliseUrl("HTTPS://Api.Example.com/v1/")).toBe(
      "https://api.example.com/v1",
    );
  });

  it("keeps the path's case and the query", () => {
    expect(normaliseUrl("http://host:8000/V1?x=1")).toBe(
      "http://host:8000/V1?x=1",
    );
  });

  it("leaves something that is not a URL as typed, minus trailing slashes", () => {
    expect(normaliseUrl(" not a url/ ")).toBe("not a url");
  });
});

describe("catalogueFromDetails", () => {
  it("lets Custom take an optional key, and Ollama none", () => {
    expect(catalogue.custom?.acceptsApiKey).toBe(true);
    expect(catalogue.custom?.needsApiKey).toBe(false);
    expect(catalogue.ollama?.acceptsApiKey).toBe(false);
    expect(catalogue.google?.acceptsApiKey).toBe(true);
  });

  it("carries the context tiers the API served, and none when it served none", () => {
    const tiers = [{ tokens: 8192, label: "8 GB de VRAM", detail: "x" }];
    const withTiers = catalogueFromDetails([
      { ...details[2]!, context_presets: tiers },
    ]);
    expect(withTiers.ollama?.contextPresets).toEqual(tiers);
    expect(catalogue.ollama?.contextPresets).toEqual([]);
  });
});

describe("keyFor", () => {
  const keys: AvailableKey[] = [
    { provider: "google", base_url: null, source: "saved" },
    {
      provider: "custom",
      base_url: "https://llm.example.com/v1",
      source: "saved",
    },
  ];

  it("finds the key for a provider that takes no address", () => {
    expect(keyFor(keys, "google", "", catalogue.google)?.source).toBe("saved");
  });

  it("never offers one provider's key to another", () => {
    expect(keyFor(keys, "custom", "", catalogue.custom)).toBeUndefined();
  });

  it("matches a custom endpoint however its address is spelled", () => {
    expect(
      keyFor(keys, "custom", "HTTPS://LLM.example.com/v1/", catalogue.custom),
    ).toBeDefined();
  });

  it("does not offer a custom endpoint's key to a different address", () => {
    expect(
      keyFor(keys, "custom", "https://other.example.com/v1", catalogue.custom),
    ).toBeUndefined();
  });

  it("reads a blank address as the provider's default", () => {
    const ollamaKeys: AvailableKey[] = [
      {
        provider: "ollama",
        base_url: "http://host.docker.internal:11434",
        source: "saved",
      },
    ];
    expect(keyFor(ollamaKeys, "ollama", "", catalogue.ollama)).toBeDefined();
  });
});

describe("errorDetail", () => {
  it("returns a string detail as it is", () => {
    expect(errorDetail({ detail: "No API key is saved for Custom" })).toBe(
      "No API key is saved for Custom",
    );
  });

  it("names the field for each validation error in a 422", () => {
    const body = {
      detail: [
        {
          loc: ["body", "max_tokens"],
          msg: "Input should be less than or equal to 32000",
        },
        { loc: ["body", "temperature"], msg: "Input should be a valid number" },
      ],
    };
    expect(errorDetail(body)).toBe(
      "max_tokens: Input should be less than or equal to 32000; temperature: Input should be a valid number",
    );
  });

  it("returns null when there is nothing to show", () => {
    expect(errorDetail(null)).toBeNull();
    expect(errorDetail({})).toBeNull();
  });
});

describe("editMaskedKey", () => {
  const mask = "********1234";

  it("passes ordinary typing through", () => {
    expect(editMaskedKey("abc", "abcd")).toBe("abcd");
  });

  it("replaces a selected mask with the first character typed", () => {
    expect(editMaskedKey(mask, "g")).toBe("g");
  });

  it("keeps only what was typed after the mask", () => {
    expect(editMaskedKey(mask, `${mask}new-key`)).toBe("new-key");
  });

  it("clears the field when part of the mask is deleted", () => {
    expect(editMaskedKey(mask, "********123")).toBe("");
    expect(editMaskedKey(mask, "")).toBe("");
  });
});

describe("advertisedContext", () => {
  const model = (
    id: string,
    context_length: number | null,
  ): DiscoveredModel => ({
    id,
    label: id,
    size_bytes: null,
    parameter_size: null,
    quantization: null,
    family: null,
    context_length,
    capabilities: [],
    embedding_only: false,
  });
  const options = [model("llama3.1:8b", 131072), model("tiny:1b", null)];

  it("reads the window the selected model advertises", () => {
    expect(advertisedContext(options, "llama3.1:8b")).toBe(131072);
  });

  it("ignores stray spaces around the typed name", () => {
    expect(advertisedContext(options, "  llama3.1:8b ")).toBe(131072);
  });

  it("is null for a model that does not say, or one that is not listed", () => {
    expect(advertisedContext(options, "tiny:1b")).toBeNull();
    expect(advertisedContext(options, "other:7b")).toBeNull();
  });
});

describe("contextOverModel", () => {
  it("returns the model's window when the ceiling is above it", () => {
    expect(contextOverModel(65536, 32768)).toBe(32768);
  });

  it("is null at or under the model's window", () => {
    expect(contextOverModel(32768, 32768)).toBeNull();
    expect(contextOverModel(8192, 32768)).toBeNull();
  });

  it("is null with no ceiling or no advertised window to compare with", () => {
    expect(contextOverModel(0, 32768)).toBeNull();
    expect(contextOverModel(65536, null)).toBeNull();
  });
});
