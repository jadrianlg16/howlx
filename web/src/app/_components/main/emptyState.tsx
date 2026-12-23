import React from "react";
import { Upload } from "lucide-react";
import LoadAction from "./loadAction";
import { FaMicrophone } from "react-icons/fa";
interface Props {
  onUpload: () => void;
  onRecord: () => void;
  close?: () => void;
}

export const EmptyState: React.FC<Props> = ({ onUpload, onRecord, close }) => {
  const handleUpload = () => {
    onUpload();
    if (close) close();
  };

  const handleRecord = () => {
    onRecord();
    if (close) close();
  };

  return (
    // min-h-full, not h-full: when the cards stack taller than the pane, the
    // pane scrolls instead of cutting off the top.
    <div className="flex min-h-full w-full flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-3xl text-center">
        <h2 className="mb-4 text-2xl font-semibold text-purple-600">
          ¡Bienvenido a HowlX!
        </h2>

        {/* Wraps on the pane's own width, not the viewport's: on a tablet
            the two sidebars leave the centre pane narrower than a phone. */}
        <div className="mb-6 flex flex-wrap items-stretch justify-center gap-4 sm:gap-6">
          <div className="min-w-0 flex-1 basis-56">
            <LoadAction
              onClick={handleRecord}
              title="Graba y analiza tu llamada"
              label="Empieza una nueva grabación"
              buttonLabel="Graba"
              icon={FaMicrophone}
            />
          </div>
          <div className="min-w-0 flex-1 basis-56">
            <LoadAction
              onClick={handleUpload}
              title="Analiza y transcribe tu archivo"
              label="Elige un archivo de audio o video"
              buttonLabel="Cargar archivo"
              icon={Upload}
            />
          </div>
        </div>
        <p className="text-sm text-gray-500">
          Aún no tienes ninguna llamada cargada
        </p>
      </div>
    </div>
  );
};
