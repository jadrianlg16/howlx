"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  Play,
  Eye,
  RotateCcw,
  Clock,
} from "lucide-react";
import toast from "react-hot-toast";

/**
 * The scoring rubric, as versioned configuration.
 *
 * The rubric says how a call should be judged — what a 5 means, what counts as
 * a risk word, what this organisation cares about. It was a Python constant,
 * so a bank and a clinic scored calls identically unless someone forked the
 * image.
 *
 * The interesting constraint is that this is not a free text box over a
 * prompt. The report's response is validated against a schema, so a version
 * must be *proven* before it can take effect: Validate spends a real model
 * call, parses the response, and checks it actually says something. Activate
 * refuses anything that has not passed. The JSON contract itself is generated
 * from the schema and is not part of the editable text, which is why no
 * wording here can change what the response must look like.
 */

interface Version {
  id: number;
  body: string;
  note: string;
  created_at: string;
  validated_at: string | null;
  is_active: boolean;
  validation_sample: Record<string, unknown> | null;
}

interface RubricState {
  active_body: string;
  default_body: string;
  versions: Version[];
  max_chars: number;
}

/** Read `detail` whether the API sent a string or FastAPI sent a field array. */
async function readDetail(response: Response): Promise<string> {
  const detail = await response
    .json()
    .then((body: { detail?: unknown }) => body?.detail)
    .catch(() => null);
  if (typeof detail === "string") return detail;
  return detail ? JSON.stringify(detail) : `HTTP ${response.status}`;
}

export default function ScoringRubric() {
  const [state, setState] = useState<RubricState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Why each version last failed validation, by version id. */
  const [rejections, setRejections] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      const response = await fetch("/api/admin/rubric");
      if (!response.ok) throw new Error(await readDetail(response));
      const data = (await response.json()) as RubricState;
      setState(data);
      setDraft((current) => current || data.active_body);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Kept as well as announced: with nothing loaded yet there is no page
      // behind the toast, only "Cargando…" for as long as anyone waits.
      setLoadError(message);
      toast.error(`No se pudo cargar la rúbrica: ${message}`);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (path: string, payload?: unknown) => {
    const response = await fetch(`/api/admin${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(await readDetail(response));
    return response.json() as Promise<Record<string, unknown>>;
  };

  const saveDraft = async () => {
    setBusy("save");
    try {
      const version = (await post("/rubric", {
        body: draft,
        note,
      })) as unknown as Version;
      toast.success(
        `Versión ${version.id} guardada. Valídala antes de activarla.`,
      );
      setNote("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const validate = async (id: number) => {
    setBusy(`validate-${id}`);
    setRejections(({ [id]: _previous, ...others }) => others);
    try {
      const result = (await post(`/rubric/${id}/validate`, {})) as {
        ok: boolean;
        reason: string | null;
      };
      if (result.ok) {
        toast.success("La rúbrica produjo un reporte válido.");
      } else {
        // Not a toast alone: the reason is the whole point, and a toast
        // disappears before it can be read or acted on. It stays under the
        // version it is about.
        setRejections((current) => ({
          ...current,
          [id]: result.reason ?? "La API no indicó el motivo.",
        }));
        toast.error("La rúbrica no pasó la validación.");
      }
      await load();
    } catch (error) {
      toast.error(
        `No se pudo validar (el proveedor falló): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      setBusy(null);
    }
  };

  const activate = async (id: number) => {
    setBusy(`activate-${id}`);
    try {
      await post(`/rubric/${id}/activate`);
      toast.success(`Versión ${id} activada.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const useDefault = async () => {
    setBusy("default");
    try {
      await post("/rubric/deactivate");
      toast.success("Se volvió a la rúbrica incluida.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const showPreview = async () => {
    try {
      const response = await fetch(
        `/api/admin/rubric/preview?body=${encodeURIComponent(draft)}`,
      );
      const { system_prompt } = (await response.json()) as {
        system_prompt: string;
      };
      setPreview(system_prompt);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  if (!state && loadError) {
    return (
      <div
        role="alert"
        className="mx-auto mt-8 flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 md:p-6"
      >
        <span>No se pudo cargar la rúbrica: {loadError}</span>
        <button
          onClick={() => void load()}
          className="rounded-lg border border-red-300 px-3 py-2 font-medium hover:bg-red-100"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!state) {
    return <div className="p-6 text-gray-500">Cargando rúbrica…</div>;
  }

  const isDefault = state.active_body.trim() === state.default_body.trim();

  return (
    <div className="mx-auto mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-6">
      <h2 className="mb-1 text-2xl font-bold text-gray-800">
        Rúbrica de evaluación
      </h2>
      <p className="mb-6 text-sm text-gray-600">
        Define cómo se juzga una llamada. El formato de la respuesta se genera
        del esquema y no se puede editar aquí, así que ninguna redacción puede
        romper el contrato — pero sí puede empobrecer el reporte, y por eso una
        versión debe validarse antes de activarse.
      </p>

      <div className="mb-4 flex items-center gap-2 text-sm">
        <span className="text-gray-500">En uso:</span>
        {isDefault ? (
          <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-700">
            rúbrica incluida
          </span>
        ) : (
          <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-800">
            versión personalizada
          </span>
        )}
      </div>

      {/* ------------------------------------------------------------ Editor */}
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={12}
        maxLength={state.max_chars}
        spellCheck={false}
        className="w-full resize-y rounded-lg border border-gray-300 p-3 font-mono text-xs focus:border-transparent focus:ring-2 focus:ring-purple-500 md:text-sm"
      />

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="¿Por qué este cambio?"
          maxLength={500}
          className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          onClick={saveDraft}
          disabled={!draft.trim() || busy === "save"}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-purple-600 disabled:opacity-50"
        >
          {busy === "save" ? "Guardando…" : "Guardar versión"}
        </button>
        <button
          onClick={showPreview}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <Eye size={14} /> Ver prompt completo
        </button>
        <button
          onClick={useDefault}
          disabled={isDefault || busy === "default"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
        >
          <RotateCcw size={14} /> Usar la incluida
        </button>
      </div>

      {preview !== null && (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-gray-500">
              Prompt de sistema resultante
            </span>
            <button
              onClick={() => setPreview(null)}
              className="text-xs text-gray-500 hover:text-gray-700"
            >
              cerrar
            </button>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-gray-900 p-3 text-xs text-gray-100">
            {preview}
          </pre>
        </div>
      )}

      {/* ----------------------------------------------------------- History */}
      <h3 className="mb-3 mt-8 text-lg font-semibold text-gray-800">
        Versiones
      </h3>
      {state.versions.length === 0 ? (
        <p className="text-sm text-gray-500">
          Todavía no hay versiones guardadas; se está usando la rúbrica
          incluida.
        </p>
      ) : (
        <ul className="space-y-3">
          {state.versions.map((version) => (
            <li
              key={version.id}
              className={`rounded-lg border p-4 ${
                version.is_active
                  ? "border-green-300 bg-green-50/50"
                  : "border-gray-200"
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-gray-800">
                  #{version.id}
                </span>
                {version.is_active && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                    activa
                  </span>
                )}
                {version.validated_at ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                    <CheckCircle2 size={11} /> validada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                    <AlertTriangle size={11} /> sin validar
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-xs text-gray-400">
                  <Clock size={11} />
                  {new Date(version.created_at).toLocaleString("es-MX")}
                </span>
              </div>

              {version.note && (
                <p className="mb-2 text-sm italic text-gray-600">
                  {version.note}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => validate(version.id)}
                  disabled={busy === `validate-${version.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  <Play size={12} />
                  {busy === `validate-${version.id}` ? "Validando…" : "Validar"}
                </button>
                <button
                  onClick={() => activate(version.id)}
                  disabled={
                    version.is_active ||
                    !version.validated_at ||
                    busy === `activate-${version.id}`
                  }
                  title={
                    version.validated_at
                      ? "Poner esta versión en uso"
                      : "Hay que validarla primero"
                  }
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Activar
                </button>
                <button
                  onClick={() => setDraft(version.body)}
                  className="rounded-md px-3 py-1.5 text-xs font-medium text-purple-700 hover:bg-purple-50"
                >
                  Cargar en el editor
                </button>
              </div>

              {rejections[version.id] && (
                <p
                  role="alert"
                  className="mt-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800"
                >
                  <span className="font-medium">No pasó la validación:</span>{" "}
                  {rejections[version.id]}
                </p>
              )}

              {/* The report the validation run produced. A green tick nobody
                  can inspect is not evidence; this is. */}
              {version.validation_sample !== null && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-700">
                    Reporte de la validación
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-md border border-gray-200 bg-gray-50 p-2 text-xs">
                    {JSON.stringify(version.validation_sample, null, 2)}
                  </pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
