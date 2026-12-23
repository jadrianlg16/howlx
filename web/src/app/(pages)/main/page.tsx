"use client";

import { useState, useEffect, useRef } from "react";
import { ResizablePanel } from "@/app/_components/main/panels/resizablePanel";
import { CallSideBar } from "@/app/_components/main/panels/callSidebar";
import { AiAssistant } from "@/app/_components/main/panels/aiAssistant";
import { EmptyState } from "@/app/_components/main/emptyState";
import { ReportDisplay } from "@/app/_components/main/panels/reportDisplay";
import { UploadModal } from "@/app/_components/main/uploadModal";
import type { FileData } from "@/app/utils/types/main";
import { addFile } from "@/app/utils/workspaceFiles";
import RestrictedAccess from "@/app/_components/auth/restrictedAccess";
import { useSession } from "next-auth/react";
import { RecordModal } from "@/app/_components/main/recordModal";
import NewCallModal from "@/app/_components/main/newCallModal";
import toast from "react-hot-toast";
import { AnalysisJobList } from "@/app/_components/main/analysisJobList";
import { useAnalysisJobs } from "@/app/_components/main/useAnalysisJobs";
import { api } from "@/trpc/react";

export default function MainPage() {
  const { data: session, status } = useSession();

  // A hard load starts here: denying access before the session has arrived
  // would flash the wrong screen at everyone.
  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center text-gray-500">
        Cargando…
      </div>
    );
  }
  if (!session?.user) return <RestrictedAccess />;
  return <Workspace />;
}

function Workspace() {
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
      try {
        sessionStorage.setItem("howlx-files", JSON.stringify(recentFiles));
      } catch {
        // Ten long transcripts can outgrow the browser's quota. They stay open
        // in this page; they just will not survive a reload.
      }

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

  // Read by callbacks that can run more than once between two renders.
  const filesRef = useRef(files);
  filesRef.current = files;
  const selectedIndexRef = useRef(selectedFileIndex);
  selectedIndexRef.current = selectedFileIndex;

  /** Open a call in the workspace; the selection only moves if *select*. */
  const place = (file: FileData, select: boolean) => {
    const current = selectedIndexRef.current;
    const wanted = select
      ? file.id
      : current === null
        ? undefined
        : filesRef.current[current]?.id;
    const next = addFile(filesRef.current, file, MAX_STORED_FILES);
    const index = next.findIndex((entry) => entry.id === wanted);

    filesRef.current = next;
    selectedIndexRef.current = index === -1 ? null : index;
    setFiles(next);
    setSelectedFileIndex(selectedIndexRef.current);
    if (select) setMobilePane("report");
  };

  /** The analysis the open dialog is showing. The rest are listed above the report. */
  const [dialogJobKey, setDialogJobKey] = useState<string | null>(null);
  const dialogJobKeyRef = useRef<string | null>(null);
  const showInDialog = (key: string | null) => {
    dialogJobKeyRef.current = key;
    setDialogJobKey(key);
  };

  const { jobs, analyze, retry, dismiss } = useAnalysisJobs({
    onCompleted: (result, key) => {
      // Shown at once if the person is waiting for it. Otherwise it only joins
      // the list: they may be halfway through a note on another call.
      const waiting =
        dialogJobKeyRef.current === key || selectedIndexRef.current === null;
      place(result, waiting);
      toast.success(
        waiting
          ? `«${result.name}» ya está analizada`
          : `«${result.name}» ya está analizada. La encuentras en el historial.`,
      );
    },
    onSettled: (key) => {
      // Only the dialog that started it: another one may be open by now.
      if (dialogJobKeyRef.current !== key) return;
      // On a phone the result, or the failure, is on this pane.
      setMobilePane("report");
      showInDialog(null);
      setShowUploadModal(false);
      setShowRecordModal(false);
    },
  });
  const dialogStage = jobs.find((job) => job.key === dialogJobKey)?.stage;
  const startFromDialog = (file: File) => showInDialog(analyze(file));

  const [leftPanelWidth, setLeftPanelWidth] = useState(253);
  const [rightPanelWidth, setRightPanelWidth] = useState(300);

  const handleUploadModalOpen = () => setShowUploadModal(true);
  const handleRecordModalOpen = () => setShowRecordModal(true);
  const handleNewCallModalOpen = () => setShowNewCallModal(true);
  // Closing the dialog does not stop the analysis; it moves to the list.
  const closeUploadModal = () => {
    showInDialog(null);
    setShowUploadModal(false);
  };
  const closeRecordingModal = () => {
    showInDialog(null);
    setShowRecordModal(false);
  };
  const closeNewCallModal = () => setShowNewCallModal(false);

  // Retrieve the currently displayed report or transcript
  const getDisplayedReport = () => {
    if (selectedFileIndex === null || !files.length) return null;
    return files[selectedFileIndex]?.report;
  };

  const getDisplayedTranscript = () => {
    if (selectedFileIndex === null || !files.length) return [];
    return files[selectedFileIndex]?.transcript ?? [];
  };

  /** Remember which row a call was filed as, so it is not filed twice. */
  const markSaved = (fileId: string, callId: number) => {
    setFiles((prev) =>
      prev.map((file) =>
        file.id === fileId ? { ...file, savedCallId: callId } : file,
      ),
    );
    void utils.calls.getRecentForWorkspace.invalidate();
  };

  const selectFile = (index: number) => {
    setSelectedFileIndex(index);
    setMobilePane("report");
  };

  // `/main?call=12` opens a saved call: how the logs link to one.
  const linkedCallOpened = useRef(false);
  useEffect(() => {
    if (linkedCallOpened.current) return;
    linkedCallOpened.current = true;
    const id = /^\d{1,9}$/.exec(
      new URLSearchParams(window.location.search).get("call") ?? "",
    )?.[0];
    if (!id) return;
    // Off the address bar, so a reload stays on whatever is open by then.
    window.history.replaceState(null, "", window.location.pathname);
    void handleOpenSavedCall(Number(id));
  });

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
    const existing = files.findIndex(
      (f) => f.id === `saved-${callId}` || f.savedCallId === callId,
    );
    if (existing !== -1) {
      selectFile(existing);
      return;
    }

    try {
      setLoadingSavedCallId(callId);
      const file = await utils.calls.getWorkspaceFile.fetch(callId);

      place(file as unknown as FileData, true);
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
    fileId: string,
    newMessages: { role: "user" | "assistant"; text: string }[],
  ) => {
    // By id, not position: the answer can arrive after the list has changed.
    setFiles((prev) =>
      prev.map((file) =>
        file.id === fileId ? { ...file, messages: newMessages } : file,
      ),
    );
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

      {/* Call history */}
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
          onSelectFile={selectFile}
          onAddNewFile={handleNewCallModalOpen}
          onOpenSavedCall={(id) => void handleOpenSavedCall(id)}
          openSavedCallId={
            selectedFileIndex !== null &&
            files[selectedFileIndex]?.id.startsWith("saved-")
              ? Number(files[selectedFileIndex].id.slice("saved-".length))
              : null
          }
          loadingSavedCallId={loadingSavedCallId}
        />
      </ResizablePanel>

      {/* Área principal */}
      <main
        className={`${mobilePane === "report" ? "flex-1" : "hidden"} min-h-0 overflow-y-auto md:block md:flex-1`}
      >
        <AnalysisJobList
          jobs={jobs.filter((job) => job.key !== dialogJobKey)}
          onRetry={retry}
          onDismiss={dismiss}
        />
        {selectedFileIndex !== null && files.length > 0 ? (
          <ReportDisplay
            // One instance per call: the client, the tab and the notes of one
            // call must never carry over to the next.
            key={files[selectedFileIndex]?.id}
            onSaved={(callId) =>
              markSaved(files[selectedFileIndex]!.id, callId)
            }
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
      {/* AI assistant */}
      <ResizablePanel
        width={rightPanelWidth}
        minWidth={200}
        maxWidth={400}
        side="right"
        onResize={setRightPanelWidth}
        className={`${mobilePane === "assistant" ? "flex-1" : "hidden"} md:block md:flex-none`}
      >
        <AiAssistant
          // One conversation per call, including an answer still on its way.
          key={selectedFileIndex === null ? "" : files[selectedFileIndex]?.id}
          selectedFileId={
            selectedFileIndex !== null
              ? (files[selectedFileIndex]?.id ?? null)
              : null
          }
          files={files}
          initialMessages={getMessagesForSelectedFile()}
          onUpdateMessages={updateMessagesForFile}
        />
      </ResizablePanel>

      {/* Upload modal */}
      {showUploadModal && (
        <UploadModal
          onClose={closeUploadModal}
          onUpload={startFromDialog}
          stage={dialogStage}
        />
      )}
      {showRecordModal && (
        <RecordModal
          onClose={closeRecordingModal}
          onUpload={startFromDialog}
          stage={dialogStage}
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
