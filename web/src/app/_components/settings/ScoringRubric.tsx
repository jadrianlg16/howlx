'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Play, Eye, RotateCcw, Clock } from 'lucide-react';
import toast from 'react-hot-toast';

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

export default function ScoringRubric() {
  const [state, setState] = useState<RubricState | null>(null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/rubric');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as RubricState;
      setState(data);
      setDraft((current) => current || data.active_body);
    } catch (error) {
      toast.error(
        `No se pudo cargar la rúbrica: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Read `detail` whether the API sent a string or FastAPI sent a field array. */
  const readDetail = async (response: Response): Promise<string> => {
    const detail = await response
      .json()
      .then((body: { detail?: unknown }) => body?.detail)
      .catch(() => null);
    if (typeof detail === 'string') return detail;
    return detail ? JSON.stringify(detail) : `HTTP ${response.status}`;
  };

  const post = async (path: string, payload?: unknown) => {
    const response = await fetch(`/api/admin${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(await readDetail(response));
    return response.json() as Promise<Record<string, unknown>>;
  };

  const saveDraft = async () => {
    setBusy('save');
    try {
      const version = (await post('/rubric', { body: draft, note })) as unknown as Version;
      toast.success(`Versión ${version.id} guardada. Valídala antes de activarla.`);
      setNote('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const validate = async (id: number) => {
    setBusy(`validate-${id}`);
    try {
      const result = (await post(`/rubric/${id}/validate`, {})) as {
        ok: boolean;
        reason: string | null;
      };
      if (result.ok) {
        toast.success('La rúbrica produjo un reporte válido.');
      } else {
        // Not a toast alone: the reason is the whole point, and a toast
        // disappears before it can be read or acted on.
        toast.error('La rúbrica no pasó la validación.');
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
    setBusy('default');
    try {
      await post('/rubric/deactivate');
      toast.success('Se volvió a la rúbrica incluida.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const showPreview = async () => {
    try {
      const response = await fetch(`/api/admin/rubric/preview?body=${encodeURIComponent(draft)}`);
      const { system_prompt } = (await response.json()) as { system_prompt: string };
      setPreview(system_prompt);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  if (!state) {
    return <div className="p-6 text-gray-500">Cargando rúbrica…</div>;
  }

  const isDefault = state.active_body.trim() === state.default_body.trim();

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-6 bg-white rounded-xl shadow-sm border border-gray-200 mt-8">
      <h2 className="text-2xl font-bold text-gray-800 mb-1">Rúbrica de evaluación</h2>
      <p className="text-sm text-gray-600 mb-6">
        Define cómo se juzga una llamada. El formato de la respuesta se genera
        del esquema y no se puede editar aquí, así que ninguna redacción puede
        romper el contrato — pero sí puede empobrecer el reporte, y por eso una
        versión debe validarse antes de activarse.
      </p>

      <div className="mb-4 flex items-center gap-2 text-sm">
        <span className="text-gray-500">En uso:</span>
        {isDefault ? (
          <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-medium">
            rúbrica incluida
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-800 font-medium">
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
        className="w-full font-mono text-xs md:text-sm border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-y"
      />

      <div className="flex flex-wrap items-center gap-3 mt-3">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="¿Por qué este cambio?"
          maxLength={500}
          className="flex-1 min-w-[200px] text-sm border border-gray-300 rounded-lg px-3 py-2"
        />
        <button
          onClick={saveDraft}
          disabled={!draft.trim() || busy === 'save'}
          className="px-4 py-2 text-sm font-medium bg-primary text-white rounded-lg hover:bg-purple-600 disabled:opacity-50"
        >
          {busy === 'save' ? 'Guardando…' : 'Guardar versión'}
        </button>
        <button
          onClick={showPreview}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50"
        >
          <Eye size={14} /> Ver prompt completo
        </button>
        <button
          onClick={useDefault}
          disabled={isDefault || busy === 'default'}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"
        >
          <RotateCcw size={14} /> Usar la incluida
        </button>
      </div>

      {preview !== null && (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1">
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
          <pre className="bg-gray-900 text-gray-100 text-xs rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">
            {preview}
          </pre>
        </div>
      )}

      {/* ----------------------------------------------------------- History */}
      <h3 className="text-lg font-semibold text-gray-800 mt-8 mb-3">Versiones</h3>
      {state.versions.length === 0 ? (
        <p className="text-sm text-gray-500">
          Todavía no hay versiones guardadas; se está usando la rúbrica incluida.
        </p>
      ) : (
        <ul className="space-y-3">
          {state.versions.map((version) => (
            <li
              key={version.id}
              className={`border rounded-lg p-4 ${
                version.is_active ? 'border-green-300 bg-green-50/50' : 'border-gray-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-sm font-semibold text-gray-800">#{version.id}</span>
                {version.is_active && (
                  <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-xs font-medium">
                    activa
                  </span>
                )}
                {version.validated_at ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                    <CheckCircle2 size={11} /> validada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-xs font-medium">
                    <AlertTriangle size={11} /> sin validar
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-xs text-gray-400">
                  <Clock size={11} />
                  {new Date(version.created_at).toLocaleString('es-MX')}
                </span>
              </div>

              {version.note && (
                <p className="text-sm text-gray-600 mb-2 italic">{version.note}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => validate(version.id)}
                  disabled={busy === `validate-${version.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
                >
                  <Play size={12} />
                  {busy === `validate-${version.id}` ? 'Validando…' : 'Validar'}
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
                      ? 'Poner esta versión en uso'
                      : 'Hay que validarla primero'
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-primary text-white rounded-md hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Activar
                </button>
                <button
                  onClick={() => setDraft(version.body)}
                  className="px-3 py-1.5 text-xs font-medium text-purple-700 rounded-md hover:bg-purple-50"
                >
                  Cargar en el editor
                </button>
              </div>

              {/* The report the validation run produced. A green tick nobody
                  can inspect is not evidence; this is. */}
              {version.validation_sample !== null && (
                <details className="mt-3">
                  <summary className="text-xs text-gray-500 cursor-pointer hover:text-gray-700">
                    Reporte de la validación
                  </summary>
                  <pre className="mt-2 bg-gray-50 border border-gray-200 rounded-md p-2 text-xs overflow-x-auto">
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
