"use client";

import { useState, useEffect } from "react";
import { ResizablePanel } from "howl/app/_components/main/panels/resizablePanel";
import { CallSideBar } from "howl/app/_components/main/panels/callSidebar";
import { AiAssistant } from "howl/app/_components/main/panels/aiAssistant";
import { EmptyState } from "howl/app/_components/main/emptyState";
import { ReportDisplay } from "@/app/_components/main/panels/reportDisplay";
import { UploadModal } from "@/app/_components/main/uploadModal";
import type { FileData } from "@/app/utils/types/main";
import RestrictedAccess from "@/app/_components/auth/restrictedAccess";
import { useSession } from "next-auth/react";
import { RecordModal } from "@/app/_components/main/recordModal";
import NewCallModal from "@/app/_components/main/newCallModal";
import toast from "react-hot-toast";
import { ANALYSIS_STAGES } from "@/app/_components/main/analysisProgress";
import { api } from "@/trpc/react";

export default function MainPage() {
  const MAX_STORED_FILES = 10; // Set maximum number of files to store

  // Initialize state from sessionStorage if available
  const [files, setFiles] = useState<FileData[]>(() => {
    if (typeof window !== "undefined") {
      const savedFiles = sessionStorage.getItem("howlx-files");
      return savedFiles ? JSON.parse(savedFiles) : [];
    }
    return [];
  });

  const [selectedFileIndex, setSelectedFileIndex] = useState<number | null>(
    () => {
      if (typeof window !== "undefined") {
        const savedIndex = sessionStorage.getItem("howlx-selected-index");
        return savedIndex ? JSON.parse(savedIndex) : null;
      }
      return null;
    },
  );

  // Save to sessionStorage whenever files change, keeping only the most recent MAX_STORED_FILES
  useEffect(() => {
    if (typeof window !== "undefined" && files.length > 0) {
      // Only keep the most recent files
      const recentFiles = files.slice(-MAX_STORED_FILES);
      sessionStorage.setItem("howlx-files", JSON.stringify(recentFiles));

      // If selectedFileIndex is out of bounds after trimming, adjust it
      if (
        selectedFileIndex !== null &&
        selectedFileIndex >= recentFiles.length
      ) {
        setSelectedFileIndex(recentFiles.length - 1);
      }
    }
  }, [files, selectedFileIndex]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(
        "howlx-selected-index",
        JSON.stringify(selectedFileIndex),
      );
    }
  }, [selectedFileIndex]);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [showNewCallModal, setShowNewCallModal] = useState(false);

  // Declared with the other hooks, above the RestrictedAccess early return.
  // Sitting below it made them conditional, which React forbids: the hook
  // order would differ between a signed-out and a signed-in render.
  /**
   * Which pane the phone is showing.
   *
   * Below md the three panels stack instead of sitting side by side — 253px +
   * content + 200px does not fit a 375px screen, and the drag handles between
   * them have nothing to drag with on a touch screen. Only the container and
   * the visibility classes change: there is still ONE AiAssistant and one
   * report, so switching tabs never resets a conversation.
   */
  const [mobilePane, setMobilePane] = useState<
    "history" | "report" | "assistant"
  >("report");

  const utils = api.useUtils();
  const [loadingSavedCallId, setLoadingSavedCallId] = useState<number | null>(
    null,
  );
  /** Which step the running analysis reported last, for the modals. */
  const [analysisStage, setAnalysisStage] = useState<string | null>(null);

  const [leftPanelWidth, setLeftPanelWidth] = useState(253);
  const [rightPanelWidth, setRightPanelWidth] = useState(300);

  const handleUploadModalOpen = () => setShowUploadModal(true);
  const handleRecordModalOpen = () => setShowRecordModal(true);
  const handleNewCallModalOpen = () => setShowNewCallModal(true);
  const closeUploadModal = () => setShowUploadModal(false);
  const closeRecordingModal = () => setShowRecordModal(false);
  const closeNewCallModal = () => setShowNewCallModal(false);

  const { data: session } = useSession();
  if (!session?.user) {
    return <RestrictedAccess />;
  }

  /**
   * Actually performs the POST to the backend.
   */
  /** How long to keep polling before deciding the job is not coming back. */
  const ANALYSIS_TIMEOUT_MS = 15 * 60 * 1000;
  const POLL_INTERVAL_MS = 1500;

  const readDetail = async (response: Response) =>
    response
      .json()
      .then(
        (body: { detail?: string; error?: string }) =>
          body?.detail ?? body?.error,
      )
      .catch(() => null);

  const completeUpload = async (file: File) => {
    try {
      setAnalysisStage(ANALYSIS_STAGES[0]);

      const formData = new FormData();
      formData.append("file", file);

      // Start-and-poll rather than one long request. The analysis takes
      // minutes; holding a connection open for it meant the browser had
      // nothing to show but an indeterminate bar, and no way to distinguish a
      // slow model from a dead one.
      const started = await fetch("/api/analyze/start", {
        method: "POST",
        body: formData,
      });

      if (!started.ok) {
        const detail = await readDetail(started);
        throw new Error(
          detail ?? `Error ${started.status} ${started.statusText}`,
        );
      }

      const { request_id: requestId } = (await started.json()) as {
        request_id: string;
      };

      const deadline = Date.now() + ANALYSIS_TIMEOUT_MS;
      let data: FileData | null = null;

      while (data === null) {
        if (Date.now() > deadline) {
          throw new Error(
            "El análisis está tardando demasiado. Vuelve a intentarlo o revisa el estado del servicio.",
          );
        }

        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

        const poll = await fetch(`/api/analyze/status/${requestId}`, {
          cache: "no-store",
        });
        if (!poll.ok) {
          const detail = await readDetail(poll);
          throw new Error(
            detail ?? `Error ${poll.status} consultando el análisis`,
          );
        }

        const status = (await poll.json()) as {
          status: string;
          stage: string | null;
          result: FileData | null;
          error: string | null;
        };

        setAnalysisStage(status.stage);

        if (status.status === "failed") {
          throw new Error(status.error ?? "El análisis falló");
        }
        if (status.status === "completed" && status.result) {
          data = status.result;
        }
      }

      // Insert the newly returned FileData, keeping only the most recent MAX_STORED_FILES
      setFiles((prev) => {
        const updated = [...prev, data];
        const trimmed =
          updated.length > MAX_STORED_FILES
            ? updated.slice(-MAX_STORED_FILES)
            : updated;

        // Automatically select the newly added file
        setSelectedFileIndex(trimmed.length - 1);
        return trimmed;
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error("Error uploading file:", error);
      toast.error(`No se pudo analizar la llamada: ${detail}`, {
        duration: 8000,
      });
    } finally {
      setAnalysisStage(null);
      closeUploadModal(); // Hide the modal even if there's an error
      closeRecordingModal();
    }
  };

  // If you want a separate callback that you pass to <UploadModal onUpload={...}/>, do so:
  // const handleFileUpload = (file: File) => {
  //   completeUpload(file);
  // };

  // Retrieve the currently displayed report or transcript
  const getDisplayedReport = () => {
    if (selectedFileIndex === null || !files.length) return null;
    return files[selectedFileIndex]?.report;
  };

  const getDisplayedTranscript = () => {
    if (selectedFileIndex === null || !files.length) return [];
    return files[selectedFileIndex]?.transcript ?? [];
  };

  const updateFileName = (index: number, newName: string) => {
    setFiles((prevFiles) => {
      const fileToUpdate = prevFiles[index];
      if (!fileToUpdate) return prevFiles;

      const updatedFile: FileData = {
        ...fileToUpdate,
        name: newName,
      };

      const updatedFiles = [...prevFiles];
      updatedFiles[index] = updatedFile;
      return updatedFiles;
    });
  };

  /**
   * Open a call that is already saved in the database.
   *
   * The stored call is fetched in the workspace's own FileData shape and
   * appended to the same list a fresh upload lands in, so the report panel,
   * the transcript tab and the assistant all work on it unchanged — the
   * transcript tab in particular was previously unreachable for any saved
   * call, which meant the diarized transcripts the product exists to produce
   * could only ever be seen once, before the tab was closed.
   */
  const handleOpenSavedCall = async (callId: number) => {
    const existing = files.findIndex((f) => f.id === `saved-${callId}`);
    if (existing !== -1) {
      setSelectedFileIndex(existing);
      return;
    }

    try {
      setLoadingSavedCallId(callId);
      const file = await utils.calls.getWorkspaceFile.fetch(callId);

      setFiles((prev) => {
        const updated = [...prev, file as unknown as FileData];
        const trimmed =
          updated.length > MAX_STORED_FILES
            ? updated.slice(-MAX_STORED_FILES)
            : updated;
        setSelectedFileIndex(trimmed.length - 1);
        return trimmed;
      });
    } catch (error) {
      toast.error(
        `No se pudo abrir la llamada: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setLoadingSavedCallId(null);
    }
  };

  const getMessagesForSelectedFile = () => {
    if (selectedFileIndex === null) return [];
    return files[selectedFileIndex]?.messages ?? [];
  };

  const updateMessagesForFile = (
    fileIndex: number,
    newMessages: { role: "user" | "assistant"; text: string }[],
  ) => {
    setFiles((prev) => {
      const updated = [...prev];

      // Guard against a index pointing at nothing. This used to test
      // `typeof id !== "number"`, which bailed on every call: the id is the
      // uuid hex string POST /upload returns, and never was a number — so
      // assistant messages were silently discarded on every panel drag,
      // modal open and call switch.
      if (typeof updated[fileIndex]?.id !== "string") return prev;

      const file: FileData = {
        ...updated[fileIndex],
        messages: newMessages,
      };

      updated[fileIndex] = file;
      return updated;
    });
  };

  return (
    // h-screen under an in-flow navbar overflows the document by exactly
    // the navbar's height; --navbar-height is published by the navbar itself.
    <div className="flex h-[calc(100vh-var(--navbar-height,0px))] flex-col items-stretch overflow-hidden bg-gray-50 md:flex-row md:justify-center">
      {/* Pane switcher — phones only. */}
      <nav className="flex shrink-0 border-b border-gray-200 bg-white md:hidden">
        {(
          [
            ["history", "Llamadas"],
            ["report", "Reporte"],
            ["assistant", "Asistente"],
          ] as const
        ).map(([pane, label]) => (
          <button
            key={pane}
            onClick={() => setMobilePane(pane)}
            aria-current={mobilePane === pane}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              mobilePane === pane
                ? "border-b-2 border-[#B351FF] text-[#B351FF]"
                : "border-b-2 border-transparent text-gray-500"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Historial de llamadas */}
      <ResizablePanel
        width={leftPanelWidth}
        minWidth={253}
        maxWidth={300}
        side="left"
        onResize={setLeftPanelWidth}
        className={`${mobilePane === "history" ? "flex-1" : "hidden"} md:block md:flex-none`}
      >
        <CallSideBar
          files={files}
          selectedFileIndex={selectedFileIndex}
          onSelectFile={setSelectedFileIndex}
          onAddNewFile={handleNewCallModalOpen}
          onOpenSavedCall={(id) => void handleOpenSavedCall(id)}
          openSavedCallId={
            selectedFileIndex !== null &&
            files[selectedFileIndex]?.id.startsWith("saved-")
              ? Number(files[selectedFileIndex]!.id.slice("saved-".length))
              : null
          }
          loadingSavedCallId={loadingSavedCallId}
        />
      </ResizablePanel>

      {/* Área principal */}
      <main
        className={`${mobilePane === "report" ? "flex-1" : "hidden"} min-h-0 overflow-y-auto md:block md:flex-1`}
      >
        {selectedFileIndex !== null && files.length > 0 ? (
          <ReportDisplay
            report={getDisplayedReport()!}
            transcript={getDisplayedTranscript()}
            title={files[selectedFileIndex]?.name ?? ""}
            onTitleChange={(newTitle) =>
              updateFileName(selectedFileIndex, newTitle)
            }
            file={files[selectedFileIndex]!}
            type={files[selectedFileIndex]?.type ?? ""}
          />
        ) : (
          <EmptyState
            onUpload={handleUploadModalOpen}
            onRecord={handleRecordModalOpen}
          />
        )}
      </main>
      {/* Asistente de IA */}
      <ResizablePanel
        width={rightPanelWidth}
        minWidth={200}
        maxWidth={400}
        side="right"
        onResize={setRightPanelWidth}
        className={`${mobilePane === "assistant" ? "flex-1" : "hidden"} md:block md:flex-none`}
      >
        <AiAssistant
          selectedFileId={
            selectedFileIndex !== null
              ? (files[selectedFileIndex]?.id ?? null)
              : null
          }
          files={files}
          initialMessages={getMessagesForSelectedFile()}
          onUpdateMessages={(messages) =>
            updateMessagesForFile(selectedFileIndex!, messages)
          }
        />
      </ResizablePanel>

      {/* Modal de carga */}
      {showUploadModal && (
        <UploadModal
          onClose={closeUploadModal}
          onUpload={completeUpload}
          stage={analysisStage}
        />
      )}
      {showRecordModal && (
        <RecordModal
          onClose={closeRecordingModal}
          onUpload={completeUpload}
          stage={analysisStage}
        />
      )}
      {showNewCallModal && (
        <NewCallModal
          onClose={closeNewCallModal}
          onUpload={handleUploadModalOpen}
          onRecord={handleRecordModalOpen}
        />
      )}
    </div>
  );
}
