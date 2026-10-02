"use client";

import { useState } from "react";
import { KeyRound, Copy, Check, Trash2, Plug } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "@/trpc/react";

/**
 * Personal API tokens, and how to plug an assistant into them.
 *
 * A token acts as *you*: the bridge it authenticates against resolves it to
 * your user and serves every request through the same authorization rules the
 * screens use. It cannot see more than you can, and it cannot change settings,
 * rename anything or delete anything — the tool surface is reads plus writing
 * a note.
 *
 * The value is shown once. Only its SHA-256 is stored, so there is no "show
 * again": that is the property that makes a database dump harmless here, and
 * it is worth the small inconvenience.
 */
export default function ApiTokens() {
  const [name, setName] = useState("");
  const [justCreated, setJustCreated] = useState<{
    token: string;
    name: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const utils = api.useUtils();
  const tokens = api.apiTokens.list.useQuery();

  const create = api.apiTokens.create.useMutation({
    onSuccess: async (result) => {
      setJustCreated({ token: result.token, name: result.name });
      setName("");
      setCopied(false);
      await utils.apiTokens.list.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const revoke = api.apiTokens.revoke.useMutation({
    onSuccess: async () => {
      toast.success("Token revocado.");
      await utils.apiTokens.list.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const copy = async () => {
    if (!justCreated) return;
    await navigator.clipboard.writeText(justCreated.token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const origin =
    typeof window === "undefined"
      ? "http://localhost:5029"
      : window.location.origin;

  return (
    <section className="mt-8 rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-6">
      <div className="mb-1 flex items-center gap-2">
        <KeyRound size={18} className="text-primary" />
        <h2 className="text-xl font-bold text-gray-800">Tokens de API</h2>
      </div>
      <p className="mb-5 text-sm text-gray-600">
        Para conectar un asistente de IA a tus llamadas. Un token actúa como tú:
        ve exactamente lo que tú ves, y nada más. No puede cambiar la
        configuración ni borrar nada.
      </p>

      {/* ------------------------------------------------------------ Create */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="¿Para qué es? p. ej. Claude Desktop"
          maxLength={100}
          className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          onClick={() => create.mutate({ name })}
          disabled={create.isPending}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-purple-600 disabled:opacity-50"
        >
          {create.isPending ? "Creando…" : "Crear token"}
        </button>
      </div>

      {justCreated && (
        <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="mb-2 text-sm font-medium text-amber-900">
            Cópialo ahora. No se puede volver a ver.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto whitespace-nowrap rounded border border-amber-200 bg-white px-2 py-2 text-xs">
              {justCreated.token}
            </code>
            <button
              onClick={copy}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>

          <details className="mt-3">
            <summary className="inline-flex cursor-pointer items-center gap-1 text-xs text-amber-800">
              <Plug size={11} /> Cómo conectarlo
            </summary>
            <p className="mb-1 mt-2 text-xs text-amber-900">
              En la configuración de tu asistente (Claude Desktop o Claude
              Code):
            </p>
            <pre className="overflow-x-auto rounded border border-amber-200 bg-white p-2 text-[11px]">
              {`{
  "mcpServers": {
    "howlx": {
      "command": "node",
      "args": ["<ruta-al-repo>/mcp/src/server.js"],
      "env": {
        "HOWLX_URL": "${origin}",
        "HOWLX_TOKEN": "${justCreated.token}"
      }
    }
  }
}`}
            </pre>
          </details>
        </div>
      )}

      {/* -------------------------------------------------------------- List */}
      {tokens.isLoading ? (
        <p className="text-sm text-gray-500">Cargando…</p>
      ) : tokens.data?.length ? (
        <ul className="divide-y divide-gray-100">
          {tokens.data.map((token) => (
            <li
              key={token.id}
              className="flex flex-wrap items-center gap-3 py-3"
            >
              <div className="min-w-[180px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-gray-800">
                    {token.name || "Sin nombre"}
                  </span>
                  <code className="text-xs text-gray-500">{token.prefix}…</code>
                  {token.revokedAt && (
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
                      revocado
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-gray-400">
                  Creado {new Date(token.createdAt).toLocaleDateString("es-MX")}
                  {" · "}
                  {token.lastUsedAt
                    ? `usado ${new Date(token.lastUsedAt).toLocaleString("es-MX")}`
                    : "nunca usado"}
                </div>
              </div>

              {!token.revokedAt && (
                <button
                  onClick={() => revoke.mutate(token.id)}
                  disabled={revoke.isPending}
                  className="inline-flex items-center gap-1 rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={12} /> Revocar
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500">
          Todavía no has creado ningún token.
        </p>
      )}
    </section>
  );
}
