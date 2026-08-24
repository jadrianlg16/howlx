/**
 * @jest-environment jsdom
 */
import { expect, describe, it, afterEach, jest } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import AIProviderSettings from "@/app/_components/settings/AIProviderSettings";

/**
 * The context ceiling on the real settings page, against a stubbed API.
 *
 * The page is behind an administrator session, so these drive it through the
 * two requests it makes on load (the provider catalogue and the saved
 * settings) rather than through a running app.
 */

const PRESETS = [
  { tokens: 0, label: "Sin techo", detail: "Nada se limita." },
  { tokens: 8192, label: "8 GB de VRAM", detail: "Clase de 8 GB." },
  { tokens: 16384, label: "12 GB de VRAM", detail: "Clase de 12 GB." },
  { tokens: 65536, label: "24 GB de VRAM", detail: "Clase de 24 GB." },
];

const PROVIDERS = {
  details: [
    {
      id: "ollama",
      label: "Ollama (local)",
      description: "Corre en tu máquina.",
      default_model: "",
      models: [],
      requires_api_key: false,
      uses_api_key: false,
      accepts_base_url: true,
      default_base_url: "http://ollama.example:11434",
      supports_model_discovery: true,
      accepts_context_window: true,
      context_presets: PRESETS,
      supports_audio: false,
      supports_diarization: false,
    },
    {
      id: "google",
      label: "Google Gemini",
      description: "Por defecto.",
      default_model: "gemini-2.5-flash",
      models: ["gemini-2.5-flash"],
      requires_api_key: true,
      uses_api_key: true,
      accepts_base_url: false,
      default_base_url: null,
      supports_model_discovery: true,
      accepts_context_window: false,
      context_presets: [],
      supports_audio: true,
      supports_diarization: true,
    },
  ],
};

function stubApi(settings: Record<string, unknown>) {
  const fetchMock = jest.fn(async (input: unknown) => {
    const url = String(input);
    const body = url.includes("/providers") ? PROVIDERS : settings;
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  global.fetch = fetchMock as unknown as typeof fetch;
}

const savedOllama = (contextWindow: number) => ({
  ai_provider: "ollama",
  api_key: "",
  base_url: "http://ollama.example:11434",
  llm_model: "llama3.1:8b",
  transcription_engine: "ai_provider",
  temperature: 0.1,
  max_tokens: 4000,
  context_window: contextWindow,
  transcription_provider: null,
  transcription_model: null,
  transcription_api_key: "",
  transcription_base_url: null,
  available_keys: [],
});

const picker = () =>
  screen.getByLabelText("Ventana de contexto máxima") as HTMLSelectElement;

describe("the context ceiling on the settings page", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("offers the tiers the API served, not a number field", async () => {
    stubApi(savedOllama(8192));
    render(<AIProviderSettings />);

    await waitFor(() => expect(picker().value).toBe("8192"));
    const labels = Array.from(picker().options).map((o) => o.textContent ?? "");
    expect(labels.some((l) => l.includes("24 GB de VRAM"))).toBe(true);
    expect(labels.some((l) => l.includes("Personalizado"))).toBe(true);
    expect(screen.getByText("Clase de 8 GB.")).toBeTruthy();
  });

  it("opens on Personalizado, number intact, for a value that is no tier", async () => {
    stubApi(savedOllama(12345));
    render(<AIProviderSettings />);

    await waitFor(() => expect(picker().value).toBe("custom"));
    const field = screen.getByPlaceholderText(
      "Tokens. 0 = sin techo.",
    ) as HTMLInputElement;
    expect(field.value).toBe("12345");
  });

  it("applies the tier when one is chosen", async () => {
    stubApi(savedOllama(8192));
    render(<AIProviderSettings />);

    await waitFor(() => expect(picker().value).toBe("8192"));
    fireEvent.change(picker(), { target: { value: "65536" } });

    await waitFor(() => expect(picker().value).toBe("65536"));
    expect(screen.getByText("Clase de 24 GB.")).toBeTruthy();
  });

  it("is absent for a provider whose window is fixed by the vendor", async () => {
    stubApi({
      ...savedOllama(8192),
      ai_provider: "google",
      llm_model: "gemini-2.5-flash",
    });
    render(<AIProviderSettings />);

    await waitFor(() =>
      expect(screen.getByText("Configuración del modelo")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(
        (screen.getAllByRole("combobox")[0] as HTMLSelectElement).value,
      ).toBe("google"),
    );
    expect(screen.queryByLabelText("Ventana de contexto máxima")).toBeNull();
  });
});
