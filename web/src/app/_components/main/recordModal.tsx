import React, { useState } from "react";
import Recording from "./recording";
import { AnalysisProgress } from "./analysisProgress";
import { WorkspaceDialog } from "./workspaceDialog";

interface Props {
  onClose: () => void;
  onUpload: (file: File) => void; // The parent will handle the actual POST request
  /** Stage reported by the running analysis, or null when nothing is running. */
  stage?: string | null;
}

export const RecordModal: React.FC<Props> = ({
  onClose,
  onUpload,
  stage = null,
}) => {
  const [uploading, setUploading] = useState(false);
  /** There is audio here, recording or recorded, that nobody has sent yet. */
  const [unsent, setUnsent] = useState(false);

  const close = () => {
    if (
      unsent &&
      !window.confirm("La grabación se perderá. ¿Cerrar de todos modos?")
    ) {
      return;
    }
    onClose();
  };

  return (
    <WorkspaceDialog title="Nueva grabación" onClose={close}>
      {!uploading ? (
        <Recording
          onUpload={onUpload}
          setUploading={setUploading}
          onUnsentChange={setUnsent}
        />
      ) : (
        <AnalysisProgress stage={stage} />
      )}
    </WorkspaceDialog>
  );
};
