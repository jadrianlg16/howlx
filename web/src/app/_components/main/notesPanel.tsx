'use client';

import { useState } from 'react';
import { Clock, Trash2, Pencil, Check, X, StickyNote } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/trpc/react';
import { formatDurationFromSeconds } from '@/app/utils/dates';

interface Props {
  /** The saved call these notes belong to, or null if it isn't saved yet. */
  callId: number | null;
  /** Seconds the composer is pinned to, or null for a call-level note. */
  draftAnchor: number | null;
  onDraftAnchorChange: (seconds: number | null) => void;
  /** Show this moment in the transcript. */
  onJumpTo: (seconds: number) => void;
}

/**
 * What a human thought about the call.
 *
 * The report is the model's read; this is the reviewer's, and until now it had
 * nowhere to live — everything a supervisor noticed while reading a report
 * ended up in a document outside the app, unlinked from the call it was about.
 *
 * Notes only exist for a call that is in the database. An analysis that has
 * not been saved yet has no id to hang them on, and minting a client-side one
 * would produce notes that vanish when the tab closes — which is the problem
 * this exists to solve, not a smaller version of it.
 */
export const NotesPanel: React.FC<Props> = ({
  callId,
  draftAnchor,
  onDraftAnchorChange,
  onJumpTo,
}) => {
  const [body, setBody] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingBody, setEditingBody] = useState('');

  const utils = api.useUtils();
  const notes = api.notes.listForCall.useQuery(callId ?? 0, {
    enabled: callId !== null,
  });

  const refresh = async () => {
    if (callId !== null) await utils.notes.listForCall.invalidate(callId);
  };

  const create = api.notes.create.useMutation({
    onSuccess: async () => {
      setBody('');
      onDraftAnchorChange(null);
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });

  const update = api.notes.update.useMutation({
    onSuccess: async () => {
      setEditingId(null);
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });

  const remove = api.notes.remove.useMutation({
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });

  if (callId === null) {
    return (
      <div className="bg-gray-50 rounded-lg p-8 text-center">
        <StickyNote className="w-8 h-8 text-gray-300 mx-auto mb-3" />
        <p className="text-gray-600 font-medium">Guarda la llamada para anotarla</p>
        <p className="text-gray-500 text-sm mt-1">
          Las notas se guardan junto a la llamada, así que primero hay que
          guardarla con un cliente y una empresa.
        </p>
      </div>
    );
  }

  const submit = () => {
    const text = body.trim();
    if (!text) return;
    create.mutate({ callId, body: text, anchorSeconds: draftAnchor });
  };

  return (
    <div className="space-y-4">
      {/* -------------------------------------------------------- Composer */}
      <div className="bg-white border border-gray-200 rounded-lg p-4">
        {draftAnchor !== null && (
          <button
            onClick={() => onDraftAnchorChange(null)}
            className="inline-flex items-center gap-1.5 mb-2 px-2 py-1 rounded-full bg-purple-50 text-purple-700 text-xs font-medium hover:bg-purple-100"
            title="Quitar la marca de tiempo"
          >
            <Clock size={12} />
            {formatDurationFromSeconds(draftAnchor)}
            <X size={12} />
          </button>
        )}

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            draftAnchor !== null
              ? `Nota en ${formatDurationFromSeconds(draftAnchor)}…`
              : 'Nota sobre la llamada…'
          }
          rows={3}
          maxLength={5000}
          className="w-full text-sm border border-gray-200 rounded-md p-3 focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-y"
        />

        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-gray-400">{body.length}/5000</span>
          <button
            onClick={submit}
            disabled={!body.trim() || create.isPending}
            className="px-4 py-1.5 text-sm font-medium bg-primary text-white rounded-md hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {create.isPending ? 'Guardando…' : 'Agregar nota'}
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------ List */}
      {notes.isLoading ? (
        <p className="text-sm text-gray-500 text-center py-6">Cargando notas…</p>
      ) : notes.data?.length ? (
        <ul className="space-y-3">
          {notes.data.map((note) => (
            <li key={note.id} className="bg-white border border-gray-200 rounded-lg p-4">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  {note.anchorSeconds !== null && (
                    <button
                      onClick={() => onJumpTo(note.anchorSeconds!)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 text-xs font-medium hover:bg-purple-100 shrink-0"
                      title="Ver este momento en la transcripción"
                    >
                      <Clock size={11} />
                      {formatDurationFromSeconds(note.anchorSeconds)}
                    </button>
                  )}
                  <span className="text-xs font-medium text-gray-700 truncate">
                    {note.author}
                  </span>
                  <span className="text-xs text-gray-400 shrink-0">
                    {new Date(note.createdAt).toLocaleString('es-MX')}
                  </span>
                </div>

                {/*
                  Only the author's own notes are editable. An administrator
                  can read every note, but rewriting someone else's would put
                  words in their mouth under their name — so the server checks
                  authorship, not role, and this only mirrors that.
                */}
                {note.isMine && editingId !== note.id && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setEditingId(note.id);
                        setEditingBody(note.body);
                      }}
                      className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                      title="Editar"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => remove.mutate(note.id)}
                      disabled={remove.isPending}
                      className="p-1 rounded hover:bg-red-50 text-gray-400 hover:text-red-600 disabled:opacity-50"
                      title="Eliminar"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              {editingId === note.id ? (
                <div>
                  <textarea
                    value={editingBody}
                    onChange={(e) => setEditingBody(e.target.value)}
                    rows={3}
                    maxLength={5000}
                    className="w-full text-sm border border-gray-200 rounded-md p-2 focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-y"
                  />
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => update.mutate({ id: note.id, body: editingBody.trim() })}
                      disabled={!editingBody.trim() || update.isPending}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium bg-primary text-white rounded-md hover:bg-purple-600 disabled:opacity-50"
                    >
                      <Check size={12} /> Guardar
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-gray-600 rounded-md hover:bg-gray-100"
                    >
                      <X size={12} /> Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">
                  {note.body}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500 text-center py-6">
          Todavía no hay notas en esta llamada.
        </p>
      )}
    </div>
  );
};
