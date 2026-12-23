import React, { useRef, useState, useEffect } from "react";
import { ChevronUp, User } from "lucide-react";
import { ChatMessage } from "../chatMessage";
import type { FileData } from "@/app/utils/types/main";
import { scrollToEnd } from "@/app/utils/scrollWithin";

interface Message {
  role: "user" | "assistant";
  text: string;
}

interface Props {
  selectedFileId: string | null;
  files: FileData[];
  initialMessages: Message[];
  onUpdateMessages: (fileId: string, messages: Message[]) => void;
}

/** A failure whose message is written for the person asking. */
class AssistantError extends Error {}

export const AiAssistant: React.FC<Props> = ({
  selectedFileId,
  files,
  initialMessages,
  onUpdateMessages,
}) => {
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const selectedFile = files.find((f) => f.id === selectedFileId);

  // Auto-resize textarea based on content
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "38px"; // Reset height
      textareaRef.current.style.height = `${Math.min(100, textareaRef.current.scrollHeight)}px`;
    }
  }, [input]);

  const handleSubmit = async () => {
    if (!input.trim() || loading || !selectedFile) return;
    const fileId = selectedFile.id;

    const newMessages: Message[] = [...messages, { role: "user", text: input }];
    setMessages(newMessages);
    onUpdateMessages(fileId, newMessages);
    setInput("");
    setLoading(true);

    try {
      const conversation = newMessages.map((m) => ({
        role: m.role,
        content: m.text,
      }));

      // Either way the answer is grounded server-side on this call's report
      // and transcript, through the configured provider. A fresh analysis is
      // looked up in the API's cache by its unguessable id. A call opened from
      // the database is read from there, by a route that first checks the
      // caller may see it.
      const savedId = /^saved-(\d+)$/.exec(selectedFile.id)?.[1];
      const response = await fetch(
        savedId ? `/api/calls/${savedId}/chat` : "/backend/chat",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            savedId
              ? { messages: conversation }
              : { transcript_id: selectedFile.id, messages: conversation },
          ),
        },
      );

      if (!response.ok) {
        // 403 carries a reason the person can act on: the account is not
        // activated, or the call belongs to somebody else's team.
        const { detail } = (await response.json().catch(() => ({}))) as {
          detail?: unknown;
        };
        throw new AssistantError(
          response.status === 403 && typeof detail === "string"
            ? detail
            : "El modelo no respondió. Inténtalo de nuevo; si sigue fallando, un administrador puede revisar la configuración de IA.",
        );
      }

      const { assistant_message: reply } = (await response.json()) as {
        assistant_message?: string;
      };

      if (!reply?.trim()) {
        throw new AssistantError(
          "El modelo respondió vacío. Inténtalo de nuevo.",
        );
      }

      const updatedMessages: Message[] = [
        ...newMessages,
        { role: "assistant", text: reply },
      ];
      setMessages(updatedMessages);
      onUpdateMessages(fileId, updatedMessages);
    } catch (err) {
      console.error("The assistant did not answer:", err);
      const fallback: Message[] = [
        ...newMessages,
        {
          role: "assistant",
          text:
            err instanceof AssistantError
              ? err.message
              : "No se pudo consultar al asistente. Revisa tu conexión e inténtalo de nuevo.",
        },
      ];
      setMessages(fallback);
      onUpdateMessages(fileId, fallback);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Within the message list only: scrollIntoView would also scroll a
    // page that embeds this one (the demo in a portfolio).
    scrollToEnd(bottomRef.current);
  }, [messages, loading]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="flex items-center justify-between border-b border-t border-gray-200 p-4">
        <h2 className="text-lg font-medium text-gray-800">Asistente Howl AI</h2>
        <div
          className="h-3 w-3 rounded-full bg-green-400"
          title="Disponible"
        ></div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {messages.length === 0 && !loading ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-gray-500">
            <div className="mb-4 rounded-full bg-purple-100 p-4">
              <User className="h-8 w-8 text-purple-500" />
            </div>
            <p className="mb-4 max-w-xs text-sm">
              Escribe una pregunta y nuestra IA resumirá al instante los puntos
              clave, recordará detalles, redactará contenido y descubrirá
              información a partir de la transcripción.
            </p>
          </div>
        ) : (
          <>
            {messages.map((msg, i) => (
              <ChatMessage key={i} role={msg.role} text={msg.text} />
            ))}
            {loading && <ChatMessage role="assistant" text="Pensando..." />}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      <div className="border-t border-gray-200 p-4">
        <div className="relative flex items-end">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={
              selectedFile ? "Pregúntame algo..." : "Abre una llamada primero"
            }
            aria-label="Pregunta sobre la llamada"
            disabled={!selectedFile}
            className="max-h-[100px] min-h-[38px] w-full resize-none overflow-y-auto rounded-md border border-gray-300 p-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            rows={1}
          />
          <button
            onClick={() => void handleSubmit()}
            aria-label="Enviar"
            disabled={!selectedFile || loading || !input.trim()}
            className="absolute bottom-2 right-2 flex items-center justify-center text-purple-500 disabled:text-gray-300"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
