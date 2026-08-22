'use client';

import { useState } from 'react';
import { KeyRound, Copy, Check, Trash2, Plug } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/trpc/react';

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
  const [name, setName] = useState('');
  const [justCreated, setJustCreated] = useState<{ token: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const utils = api.useUtils();
  const tokens = api.apiTokens.list.useQuery();

  const create = api.apiTokens.create.useMutation({
    onSuccess: async (result) => {
      setJustCreated({ token: result.token, name: result.name });
      setName('');
      setCopied(false);
      await utils.apiTokens.list.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const revoke = api.apiTokens.revoke.useMutation({
    onSuccess: async () => {
      toast.success('Token revocado.');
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

  const origin = typeof window === 'undefined' ? 'http://localhost:5029' : window.location.origin;

  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6 mt-8">
      <div className="flex items-center gap-2 mb-1">
        <KeyRound size={18} className="text-primary" />
        <h2 className="text-xl font-bold text-gray-800">Tokens de API</h2>
      </div>
      <p className="text-sm text-gray-600 mb-5">
        Para conectar un asistente de IA a tus llamadas. Un token actúa como tú:
        ve exactamente lo que tú ves, y nada más. No puede cambiar la
        configuración ni borrar nada.
      </p>

      {/* ------------------------------------------------------------ Create */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="¿Para qué es? p. ej. Claude Desktop"
          maxLength={100}
          className="flex-1 min-w-[200px] text-sm border border-gray-300 rounded-lg px-3 py-2"
        />
        <button
          onClick={() => create.mutate({ name })}
          disabled={create.isPending}
          className="px-4 py-2 text-sm font-medium bg-primary text-white rounded-lg hover:bg-purple-600 disabled:opacity-50"
        >
          {create.isPending ? 'Creando…' : 'Crear token'}
        </button>
      </div>

      {justCreated && (
        <div className="mb-5 p-4 rounded-lg border border-amber-200 bg-amber-50">
          <p className="text-sm font-medium text-amber-900 mb-2">
            Cópialo ahora. No se puede volver a ver.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-white border border-amber-200 rounded px-2 py-2 overflow-x-auto whitespace-nowrap">
              {justCreated.token}
            </code>
            <button
              onClick={copy}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>

          <details className="mt-3">
            <summary className="text-xs text-amber-800 cursor-pointer inline-flex items-center gap-1">
              <Plug size={11} /> Cómo conectarlo
            </summary>
            <p className="text-xs text-amber-900 mt-2 mb-1">
              En la configuración de tu asistente (Claude Desktop o Claude Code):
            </p>
            <pre className="text-[11px] bg-white border border-amber-200 rounded p-2 overflow-x-auto">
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
            <li key={token.id} className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[180px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-gray-800">
                    {token.name || 'Sin nombre'}
                  </span>
                  <code className="text-xs text-gray-500">{token.prefix}…</code>
                  {token.revokedAt && (
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs">
                      revocado
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Creado {new Date(token.createdAt).toLocaleDateString('es-MX')}
                  {' · '}
                  {token.lastUsedAt
                    ? `usado ${new Date(token.lastUsedAt).toLocaleString('es-MX')}`
                    : 'nunca usado'}
                </div>
              </div>

              {!token.revokedAt && (
                <button
                  onClick={() => revoke.mutate(token.id)}
                  disabled={revoke.isPending}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={12} /> Revocar
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500">Todavía no has creado ningún token.</p>
      )}
    </section>
  );
}
